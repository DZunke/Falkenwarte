import { randomUUID } from 'node:crypto';
import { createAgentSimulator, expect, recordEvidence, test } from '../support/fixtures.mjs';

test('a project-scoped agent cannot complete a ticket or start T3 work', async ({ baseURL, ownerApi, qaMocks }) => {
  test.info().annotations.push({ type: 'acceptance', description: 'A34' });
  test.info().annotations.push({ type: 'scenario', description: 'E26' });
  const project = await ownerApi.createProject({ name: 'Manueller Arbeitsauftrag' });
  await ownerApi.ensureDefaultBoard(project.id);
  const statuses = await ownerApi.get(`/projects/${project.id}/statuses`);
  expect(statuses.response.status(), JSON.stringify(statuses.data)).toBe(200);
  const doneStatus = statuses.data.items.find((status) => status.category === 'done');
  expect(doneStatus).toBeTruthy();
  const token = await ownerApi.createTechnicalToken({
    label: 'Manueller Arbeitsauftrag Agent',
    projectIds: [project.id],
    capabilities: ['tasks.read', 'tasks.write', 'runs.read', 'runs.report'],
  });
  const simulator = await createAgentSimulator(baseURL, token.token);
  let taskId;

  try {
    const tools = await simulator.agent.listTools();
    const names = tools.map((tool) => tool.name);
    expect(names).toContain('tasks_create');
    expect(names).toContain('tasks_get');
    expect(names).toContain('runs_report_result');
    expect(names).not.toContain('runs_request');

    const created = await simulator.agent.call('tasks_create', {
      client_request_id: randomUUID(),
      project_id: project.id,
      title: 'Nur nach Owner-Start bearbeiten',
    });
    taskId = created.structuredContent.task_id;
    expect(taskId).toBeTruthy();
    const task = await ownerApi.get(`/tasks/${taskId}`);
    expect(task.response.status(), JSON.stringify(task.data)).toBe(200);

    const read = await simulator.agent.call('tasks_get', { task_id: taskId });
    expect(read.structuredContent.id).toBe(taskId);
    const visibleRuns = await simulator.agent.context.get(`${simulator.agent.apiPrefix}/runs?task_id=${taskId}`, {
      headers: { Authorization: `Bearer ${token.token}`, Accept: 'application/json' },
    });
    expect(visibleRuns.status()).toBe(200);
    expect((await visibleRuns.json()).items).toEqual([]);

    const directDoneCreate = await simulator.agent.callRaw('tasks_create', {
      client_request_id: randomUUID(),
      project_id: project.id,
      title: 'Agent darf nicht direkt abschließen',
      status_id: doneStatus.id,
    });
    expect(directDoneCreate.response.status()).toBe(200);
    expect(directDoneCreate.data.result?.isError).toBe(true);
    expect(directDoneCreate.data.result.content[0].text).toContain('Eigentümer');
    const directDoneHttpCreate = await simulator.agent.context.post(`${simulator.agent.apiPrefix}/projects/${project.id}/tasks`, {
      headers: {
        Authorization: `Bearer ${token.token}`,
        'Idempotency-Key': randomUUID(),
      },
      data: { title: 'Agent darf nicht direkt abschließen', status_id: doneStatus.id },
    });
    expect(directDoneHttpCreate.status()).toBe(403);
    const tasksAfterDirectDoneAttempt = await ownerApi.get(`/tasks?project_id=${project.id}&limit=100`);
    expect(tasksAfterDirectDoneAttempt.response.status(), JSON.stringify(tasksAfterDirectDoneAttempt.data)).toBe(200);
    expect(tasksAfterDirectDoneAttempt.data.items.some((item) => item.title === 'Agent darf nicht direkt abschließen')).toBe(false);

    const moveToDone = await simulator.agent.callRaw('tasks_move', {
      task_id: taskId,
      status_id: doneStatus.id,
      client_request_id: randomUUID(),
      expected_version: task.data.version,
    });
    expect(moveToDone.response.status()).toBe(200);
    expect(moveToDone.data.result?.isError).toBe(true);
    expect(moveToDone.data.result.content[0].text).toContain('Eigentümer');
    const directHttpMoveToDone = await simulator.agent.context.post(`${simulator.agent.apiPrefix}/tasks/${taskId}/move`, {
      headers: {
        Authorization: `Bearer ${token.token}`,
        'Idempotency-Key': randomUUID(),
        'If-Match': `"${task.data.version}"`,
      },
      data: { status_id: doneStatus.id },
    });
    expect(directHttpMoveToDone.status()).toBe(403);
    const unchangedTask = await ownerApi.get(`/tasks/${taskId}`);
    expect(unchangedTask.response.status(), JSON.stringify(unchangedTask.data)).toBe(200);
    expect(unchangedTask.data.status_category).not.toBe('done');

    const unauthorisedStart = await simulator.agent.callRaw('runs_request', {
      task_id: taskId,
      agent_profile_id: '00000000-0000-4000-8000-000000000001',
    });
    expect(unauthorisedStart.response.status()).toBe(200);
    expect(unauthorisedStart.data.result?.isError || unauthorisedStart.data.error).toBeTruthy();

    const runs = await ownerApi.get(`/runs?task_id=${taskId}`);
    expect(runs.response.status(), JSON.stringify(runs.data)).toBe(200);
    expect(runs.data.items).toEqual([]);
    expect((await qaMocks.t3Journal()).accepted_launches).toEqual([]);
  } finally {
    await simulator.close();
  }

  recordEvidence(
    'Agenten erhalten Ticketkontext, können Tickets aber weder abschließen noch selbst T3-Aufträge starten.',
    `Der Agent erstellte das Ticket ${taskId} mit tasks_create und las es über tasks_get. MCP und JSON-API wiesen sowohl das direkte Anlegen in Erledigt als auch das Verschieben nach Erledigt mit 403 ab. Der MCP-Katalog enthielt Lesen und Berichten ohne runs_request. Der Aufruf des entfernten Startwerkzeugs wurde zurückgewiesen. Das Ticket hatte keine Runs und T3 keinen gestarteten Thread.`,
  );
});
