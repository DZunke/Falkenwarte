import { randomUUID } from 'node:crypto';
import { createAgentSimulator, expect, recordEvidence, test } from '../support/fixtures.mjs';

test('E26/A34 an agent works approved leaves but only the owner approves or dispatches', async ({
  baseURL,
  ownerApi,
  qaMocks,
}) => {
  const project = await ownerApi.createProject({ name: 'Manuelle Übergabe' });
  const grant = await ownerApi.createTechnicalToken({
    label: 'Aufgabenbearbeitung',
    projectIds: [project.id],
    capabilities: ['topics.capture', 'topics.read', 'topics.write', 'runs.read', 'runs.report'],
  });
  const client = await createAgentSimulator(baseURL, grant.token);
  try {
    const tools = (await client.agent.listTools()).map((tool) => tool.name);
    expect(tools).toEqual(
      expect.arrayContaining(['topics_capture', 'topics_get', 'topic_plan_update', 'runs_report_result']),
    );
    expect(tools).not.toContain('topic_plan_approve');
    expect(tools).not.toContain('topic_runs_request');
    const capture = await client.agent.call('topics_capture', {
      project_id: project.id,
      title: 'Nachrichtenquellen prüfen',
      client_request_id: randomUUID(),
    });
    expect(capture.isError).toBe(false);
    const task = capture.structuredContent.topic;
    function complete(current) {
      return client.agent.call('topic_plan_update', {
        topic_id: current.id,
        node_id: current.id,
        progress: 'done',
        expected_content_version: current.plan.self.content_version,
        expected_version: current.version,
        client_request_id: randomUUID(),
      });
    }
    const early = await complete(task);
    expect(early.isError).toBe(true);
    expect(early.structuredContent.code).toBe('topic_node_unapproved');
    const denied = await client.agent.context.post('/api/v1/topics/' + task.id + '/plan/approve', {
      data: { node_id: task.id },
      headers: {
        'If-Match': '"' + task.version + '"',
        'Idempotency-Key': randomUUID(),
        Authorization: 'Bearer ' + grant.token,
      },
    });
    expect(denied.status()).toBe(403);
    const approved = await ownerApi.approveTask(task);
    expect((await complete(approved)).isError).toBe(false);
    expect((await ownerApi.getTask(task.id)).plan.self.progress).toBe('done');
    expect((await ownerApi.get('/runs')).data.items).toEqual([]);
    expect((await qaMocks.t3Journal()).accepted_launches).toEqual([]);
    recordEvidence(
      'Nur der Eigentümer gibt Aufgaben frei und startet T3.',
      'MCP wies den Abschluss vor Freigabe ab, akzeptierte ihn danach und löste dabei keinen T3-Start aus.',
    );
  } finally {
    await client.close();
  }
});
