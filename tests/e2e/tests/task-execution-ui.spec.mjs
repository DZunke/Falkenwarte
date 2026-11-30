import { randomUUID } from 'node:crypto';
import { authorizeT3InBrowser, createAgentSimulator, test, expect, recordEvidence } from '../support/fixtures.mjs';

test('the task execution tab guides setup and keeps the manual start unavailable without T3', async ({ ownerApi, ownerPage, qaMocks }) => {
  const projectSuffix = randomUUID().slice(0, 8);
  const project = await ownerApi.createProject({ name: `Ausführung ohne T3 ${projectSuffix}` });
  const board = await ownerApi.ensureDefaultBoard(project.id);
  const statuses = await ownerApi.get(`/projects/${project.id}/statuses`);
  expect(statuses.response.status(), JSON.stringify(statuses.data)).toBe(200);
  const backlog = statuses.data.items.find((status) => status.category === 'backlog');
  expect(backlog).toBeTruthy();

  const title = 'Ausführung ohne T3-Auftrag prüfen';
  const task = await ownerApi.createTask(project.id, { title, status_id: backlog.id });
  await ownerPage.goto(`/#/project/${project.id}/board`);
  await ownerPage.getByRole('button', { name: board.name, exact: true }).click();
  await ownerPage.getByText(title, { exact: true }).click();
  await expect(ownerPage.getByRole('heading', { name: title })).toBeVisible();
  await ownerPage.getByRole('tab', { name: 'Ausführung' }).click();

  const executionPanel = ownerPage.getByRole('tabpanel', { name: 'Ausführung' });
  await expect(executionPanel).toContainText('Verbinde dieses Projekt zuerst mit T3 unter Agents & T3.');
  await expect(executionPanel.getByRole('link', { name: 'Agents & T3' })).toHaveAttribute('href', '#/agents');
  await expect(executionPanel.getByRole('button', { name: 'Auftrag starten' })).toBeDisabled();
  await expect(executionPanel.getByRole('button', { name: 'Agent zuordnen' })).toHaveCount(0);
  await expect.poll(async () => (await ownerApi.get(`/tasks/${task.id}`)).data.status_category).toBe('backlog');
  const runs = await ownerApi.get(`/runs?task_id=${task.id}`);
  expect(runs.response.status(), JSON.stringify(runs.data)).toBe(200);
  expect(runs.data.items).toEqual([]);
  expect((await qaMocks.t3Journal()).accepted_launches).toEqual([]);

  recordEvidence(
    'Die Ausführungsansicht führt zur T3-Einrichtung und deaktiviert den Start, solange keine Projektverbindung besteht.',
    `Das Ticket ${task.id} blieb im Status backlog und hatte keine Runs. Der Browser verlinkte zu Agents & T3, zeigte keinen Agentenzuordnungsbutton ohne verfügbare Rolle und hielt Auftrag starten deaktiviert. Der T3-Mock sah keinen Threadstart.`,
  );
});

test('A34 the owner assigns and starts one agent after creating and moving a ticket', async ({ ownerApi, ownerPage, baseURL, qaMocks }) => {
  test.setTimeout(180_000);
  test.info().annotations.push({ type: 'acceptance', description: 'A34' });
  test.info().annotations.push({ type: 'scenario', description: 'E26' });

  const project = await ownerApi.createProject({ name: 'A34 Manueller Agentenstart' });
  const board = await ownerApi.ensureDefaultBoard(project.id);
  const connectionResult = await ownerApi.post('/connections', {
    name: 'A34 T3-Verbindung',
    bridge_id: 't3.mcp.v0_1_10',
    canonical_url: qaMocks.t3URL,
  });
  expect(connectionResult.response.status(), JSON.stringify(connectionResult.data)).toBe(201);
  const connection = connectionResult.data;

  const callback = new URL('/auth/t3/callback', baseURL).toString();
  const oauth = await ownerApi.post(`/connections/${connection.id}/oauth/start`, {
    redirect_uri: callback,
  }, { version: connection.version });
  expect(oauth.response.status(), JSON.stringify(oauth.data)).toBe(200);
  await ownerPage.goto(oauth.data.authorization_url);
  let readyConnection = await readUntil(ownerApi, `/connections/${connection.id}`, (item) => item.auth_status === 'valid');
  const check = await ownerApi.post(`/connections/${connection.id}/check`, {}, { version: readyConnection.version });
  expect(check.response.status(), JSON.stringify(check.data)).toBe(202);
  readyConnection = await readUntil(ownerApi, `/connections/${connection.id}`, (item) => item.health === 'ready' && item.auth_status === 'valid');

  const currentProject = await ownerApi.get(`/projects/${project.id}`);
  const binding = await ownerApi.put(`/projects/${project.id}/binding`, {
    connection_id: connection.id,
    external_project_id: 'qa-t3-project-1',
    max_active_runs: 1,
  }, { version: currentProject.data.version });
  expect(binding.response.status(), JSON.stringify(binding.data)).toBe(200);

  const profile = await ownerApi.post('/agent-profiles', {
    name: 'A34 Waldemar',
    icon_key: 'bot',
    role: 'Implementierung',
    connection_id: connection.id,
    allowed_project_ids: [project.id],
    max_parallel_runs: 1,
    prompt_template: 'Arbeite den Ticketauftrag aus und berichte Ergebnis, Prüfschritte und offene Fragen über Falkenwarte.',
    enabled: true,
    execution_target: { mode: 't3_project_default' },
  });
  expect(profile.response.status(), JSON.stringify(profile.data)).toBe(201);

  const taskResult = await ownerApi.createTask(project.id, {
    title: 'Expliziten Agentenstart prüfen',
    criteria: [{ text: 'Der Agentenbericht ist am Auftrag sichtbar.', is_required: true }],
  });
  const createdTask = await readUntil(ownerApi, `/tasks/${taskResult.id}`, (item) => item.title === 'Expliziten Agentenstart prüfen');
  expect(createdTask.status_category).toBe('backlog');
  expect((await ownerApi.get(`/runs?task_id=${createdTask.id}`)).data.items).toEqual([]);
  expect((await qaMocks.t3Journal()).accepted_launches).toEqual([]);

  const statuses = await ownerApi.get(`/projects/${project.id}/statuses`);
  const readyStatus = statuses.data.items.find((item) => item.category === 'ready');
  expect(readyStatus).toBeTruthy();
  const moved = await ownerApi.post(`/tasks/${createdTask.id}/move`, {
    status_id: readyStatus.id,
    board_id: board.id,
  }, { version: createdTask.version });
  expect(moved.response.status(), JSON.stringify(moved.data)).toBe(200);
  const task = await readUntil(ownerApi, `/tasks/${createdTask.id}`, (item) => item.status_id === readyStatus.id);
  expect((await ownerApi.get(`/runs?task_id=${task.id}`)).data.items).toEqual([]);
  expect((await qaMocks.t3Journal()).accepted_launches).toEqual([]);

  await ownerPage.goto(`/#/project/${project.id}/board`);
  await ownerPage.getByRole('button', { name: board.name, exact: true }).click();
  await ownerPage.getByText(task.title, { exact: true }).click();
  await expect(ownerPage.getByRole('heading', { name: task.title })).toBeVisible();
  await ownerPage.getByRole('tab', { name: 'Ausführung' }).click();
  const executionPanel = ownerPage.getByRole('tabpanel', { name: 'Ausführung' });
  const rolePicker = executionPanel.getByRole('combobox', { name: 'Agentrolle' });
  await rolePicker.click();
  await ownerPage.getByRole('option', { name: `${profile.data.name} · Startbereit`, exact: true }).click();
  await executionPanel.getByRole('button', { name: 'Agent zuordnen', exact: true }).click();
  const assignedTask = await readUntil(ownerApi, `/tasks/${task.id}`, (item) => item.agent_profile_id === profile.data.id);
  expect(assignedTask.requested_role).toBeNull();
  expect((await ownerApi.get(`/runs?task_id=${task.id}`)).data.items).toEqual([]);
  expect((await qaMocks.t3Journal()).accepted_launches).toEqual([]);

  const startResponsePromise = ownerPage.waitForResponse((response) => response.request().method() === 'POST'
    && new URL(response.url()).pathname === `${ownerApi.apiPrefix}/tasks/${task.id}/runs`);
  await executionPanel.getByRole('button', { name: 'Auftrag starten', exact: true }).click();
  const startResponse = await startResponsePromise;
  expect(startResponse.status()).toBe(202);
  const startBody = await startResponse.json();
  const runId = startBody.run_id ?? startBody.resource?.id;
  expect(runId).toBeTruthy();
  const run = await readUntil(ownerApi, `/runs/${runId}`, (item) => item.state === 'verifying');

  const token = await ownerApi.createTechnicalToken({
    label: 'A34 Waldemar Bericht',
    projectIds: [project.id],
    capabilities: ['tasks.read', 'runs.read', 'runs.report'],
  });
  const agent = await createAgentSimulator(baseURL, token.token);
  const reportId = randomUUID();
  const summary = 'Der Auftrag wurde bearbeitet und das Erfolgskriterium anhand des sichtbaren Browserablaufs geprüft.';

  try {
    const taskContext = await agent.agent.call('tasks_get', { task_id: task.id });
    expect(taskContext.structuredContent.id).toBe(task.id);
    expect(taskContext.structuredContent.criteria).toEqual([
      expect.objectContaining({ text: 'Der Agentenbericht ist am Auftrag sichtbar.' }),
    ]);
    const reportedRun = await agent.agent.call('runs_get', { run_id: runId });
    expect(reportedRun.structuredContent.id).toBe(runId);

    const report = await agent.agent.call('runs_report_result', {
      run_id: runId,
      report_id: reportId,
      attempt_no: run.attempt_no,
      task_revision: run.snapshot.task_revision,
      outcome: 'reported_success',
      summary,
      artifacts: [{
        kind: 'note',
        label: 'Prüfergebnis',
        text: 'Das manuelle Starten und Anzeigen des Agentenberichts wurden im E2E-Browserlauf beobachtet.',
        criterion_ids: [task.criteria[0].id],
      }],
      client_request_id: randomUUID(),
      expected_version: run.version,
    });
    expect(report.isError, JSON.stringify(report.structuredContent)).toBe(false);
    await readUntil(ownerApi, `/runs/${runId}`, (item) => item.report_ids?.includes(reportId));
    const storedReport = await ownerApi.get(`/runs/${runId}/result-reports/${reportId}`);
    expect(storedReport.response.status(), JSON.stringify(storedReport.data)).toBe(200);
    expect(storedReport.data.summary).toBe(summary);
  } finally {
    await agent.close();
  }

  await expect(executionPanel.getByText(summary, { exact: true })).toBeVisible();
  const completedRun = await readUntil(ownerApi, `/runs/${runId}`, (item) => item.state === 'succeeded', 'Der akzeptierte MCP-Erfolg muss den T3-Lauf abschließen.');
  expect(completedRun.report_ids).toEqual([reportId]);
  const resultCard = executionPanel.locator('article').filter({ hasText: 'Auftragsergebnis' });
  await expect(resultCard.getByText('Erfolg gemeldet', { exact: true })).toBeVisible();
  await expect(resultCard.getByText('Abgeschlossen', { exact: true })).toBeVisible();
  await ownerPage.getByRole('tab', { name: 'Details' }).click();
  const detailsPanel = ownerPage.getByRole('tabpanel', { name: 'Details' });
  await expect(detailsPanel.getByText('Agentenmeldung liegt vor', { exact: true })).toBeVisible();
  await detailsPanel.getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await ownerPage.getByLabel('Begründung', { exact: true }).fill('Der Agentenbericht nennt den geprüften Ablauf und ist am Auftrag sichtbar.');
  await ownerPage.getByRole('button', { name: 'Fachlich bestätigen', exact: true }).click();
  await expect(detailsPanel.getByText('Menschlich bestätigt', { exact: true })).toBeVisible();
  await ownerPage.getByRole('tab', { name: 'Ausführung' }).click();
  await expect(resultCard.getByText('Erfolg gemeldet', { exact: true })).toBeVisible();
  await expect(resultCard.getByText('Abgeschlossen', { exact: true })).toBeVisible();
  await ownerPage.screenshot({ path: test.info().outputPath('manual-agent-report.png'), fullPage: true });
  const finalRuns = await ownerApi.get(`/runs?task_id=${task.id}`);
  expect(finalRuns.response.status(), JSON.stringify(finalRuns.data)).toBe(200);
  expect(finalRuns.data.items).toHaveLength(1);
  expect(finalRuns.data.items[0]).toMatchObject({ id: runId, state: 'succeeded' });
  expect((await qaMocks.t3Journal()).accepted_launches).toHaveLength(1);
  recordEvidence(
    'Ticketanlage und Statuswechsel starten keinen Auftrag. Eine zugeordnete Agentrolle beginnt erst nach dem ausdrücklichen Klick auf Auftrag starten.',
    `T3 meldete genau einen neuen Thread nach dem Klick auf Auftrag starten. Der Agent las Ticket und Auftrag und meldete sein Ergebnis über runs_report_result. Der Browser zeigte den Bericht und den abgeschlossenen Auftrag bereits vor der fachlichen Bestätigung. Der Eigentümer bestätigte anschließend das zugeordnete Kriterium. Es entstand kein Folgeauftrag.`,
  );
});

async function readUntil(ownerApi, path, matches, description = 'Der erwartete Zustand wurde nicht erreicht.') {
  let current;
  await expect.poll(async () => {
    const result = await ownerApi.get(path);
    if (result.response.status() !== 200) return false;
    current = result.data;
    return matches(current);
  }, { timeout: 45_000, message: description }).toBe(true);
  return current;
}
