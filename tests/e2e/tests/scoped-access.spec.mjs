import { randomUUID } from 'node:crypto';
import { request as playwrightRequest } from '@playwright/test';
import { test, expect, createAgentSimulator, recordEvidence } from '../support/fixtures.mjs';

const apiPrefix = process.env.FALKENWARTE_API_PREFIX ?? '/api/v1';

async function createAgent(ownerApi, baseURL, projectId) {
  const issued = await ownerApi.createTechnicalToken({
    label: `A02 ${randomUUID().slice(0, 8)}`,
    projectIds: [projectId],
    capabilities: ['projects.read', 'topics.read', 'topics.write', 'tasks.links.write', 'history.read', 'live.read', 'metrics.read'],
  });
  const simulator = await createAgentSimulator(baseURL, issued.token);
  const context = await playwrightRequest.newContext({
    baseURL,
    extraHTTPHeaders: { Authorization: `Bearer ${issued.token}`, Accept: 'application/json' },
  });
  return { ...simulator, context, issued };
}

test('A02 scoped principals cannot read or mutate foreign tasks, links, history, or live events', async ({ ownerApi, ownerPage, baseURL }) => {
  test.info().annotations.push({ type: 'expected', description: 'A principal scoped to project A cannot read or change project B over JSON or MCP. List, history, and live recovery expose only A; the owner retains browser and API access to B and can revoke technical credentials.' });

  const projectA = await ownerApi.createProject({ name: 'A02 Principal Projekt A', color: '#B8914C' });
  const projectB = await ownerApi.createProject({ name: 'A02 Principal Projekt B', color: '#7C97B6' });
  const taskA = await ownerApi.createTask(projectA.id, { title: 'A02 erlaubte Aufgabe A' });
  const cursorState = await ownerApi.get('/live/config');
  expect(cursorState.response.status(), JSON.stringify(cursorState.data)).toBe(200);
  const taskB = await ownerApi.createTask(projectB.id, {
    title: 'A02 fremde Aufgabe B',
    description: 'Eine manuell angelegte Aufgabe im nicht freigegebenen Projekt.',
  });
  const agentA = await createAgent(ownerApi, baseURL, projectA.id);

  try {
    const ownerTaskBefore = await ownerApi.get(`/topics/${taskB.id}`);
    expect(ownerTaskBefore.response.status()).toBe(200);
    const collectionCreate = await ownerApi.post(`/tasks/${taskB.id}/link-collections`, {
      name: 'B Eigentümerreferenzen',
      kind: 'reference',
    }, { version: ownerTaskBefore.data.topic.version });
    expect(collectionCreate.response.status(), JSON.stringify(collectionCreate.data)).toBe(201);
    const collectionId = collectionCreate.data.id;
    const ownerTaskAfterCollection = await ownerApi.get(`/topics/${taskB.id}`);
    expect(ownerTaskAfterCollection.response.status()).toBe(200);

    const httpTaskRead = await agentA.context.get(`${apiPrefix}/topics/${taskB.id}`);
    expect([403, 404]).toContain(httpTaskRead.status());
    const httpTaskWrite = await agentA.context.patch(`${apiPrefix}/topics/${taskB.id}`, {
      data: { title: 'A02 unberechtigter Titelwechsel' },
      headers: {
        'Idempotency-Key': `a02-write-${randomUUID()}`,
        'If-Match': `"${ownerTaskAfterCollection.data.topic.version}"`,
      },
    });
    expect([403, 404]).toContain(httpTaskWrite.status());
    const mcpTaskRead = await agentA.agent.callRaw('topics_get', { topic_id: taskB.id });
    expect(mcpTaskRead.data?.result?.isError).toBe(true);
    const mcpTaskWrite = await agentA.agent.callRaw('topics_update', {
      topic_id: taskB.id,
      title: 'A02 unberechtigter MCP-Titelwechsel',
      client_request_id: `a02-mcp-write-${randomUUID()}`,
      expected_version: ownerTaskAfterCollection.data.topic.version,
    });
    expect(mcpTaskWrite.data?.result?.isError).toBe(true);

    const httpLinksRead = await agentA.context.get(`${apiPrefix}/tasks/${taskB.id}/link-collections`);
    expect([403, 404]).toContain(httpLinksRead.status());
    const httpLinksWrite = await agentA.context.post(`${apiPrefix}/tasks/${taskB.id}/link-collections`, {
      data: { name: 'Nicht autorisierte Collection', kind: 'delivery' },
      headers: {
        'Idempotency-Key': `a02-link-${randomUUID()}`,
        'If-Match': `"${ownerTaskAfterCollection.data.topic.version}"`,
      },
    });
    expect([403, 404]).toContain(httpLinksWrite.status());
    const httpLinksRemove = await agentA.context.delete(`${apiPrefix}/tasks/${taskB.id}/link-collections/${collectionId}`, {
      headers: {
        'Idempotency-Key': `a02-unlink-${randomUUID()}`,
        'If-Match': `"${ownerTaskAfterCollection.data.topic.version}"`,
      },
    });
    expect([403, 404]).toContain(httpLinksRemove.status());
    const mcpLinksRead = await agentA.agent.callRaw('tasks_links_list', { task_id: taskB.id });
    expect(mcpLinksRead.data?.result?.isError).toBe(true);
    const mcpLinksWrite = await agentA.agent.callRaw('tasks_link_collection_update', {
      task_id: taskB.id,
      collection_id: collectionId,
      name: 'Nicht autorisierte Änderung',
      kind: 'reference',
      client_request_id: `a02-mcp-link-${randomUUID()}`,
      expected_version: ownerTaskAfterCollection.data.topic.version,
    });
    expect(mcpLinksWrite.data?.result?.isError).toBe(true);

    await ownerApi.post('/topics', { title: 'Privater Gedanke im Eingang' });
    const scopedDashboard = await agentA.agent.call('dashboard_get', {});
    expect(scopedDashboard.structuredContent.open_tasks).toBe(1);
    const listA = await agentA.context.get(`${apiPrefix}/topics`);
    expect(listA.status()).toBe(200);
    const listAData = await listA.json();
    expect(listAData.items.map((task) => task.id)).toContain(taskA.id);
    expect(listAData.items.map((task) => task.id)).not.toContain(taskB.id);
    const listB = await agentA.context.get(`${apiPrefix}/topics?project_id=${encodeURIComponent(projectB.id)}`);
    expect([403, 404]).toContain(listB.status());
    const mcpListA = await agentA.agent.call('topics_list', {});
    expect(mcpListA.structuredContent.items.map((task) => task.id)).toContain(taskA.id);
    expect(mcpListA.structuredContent.items.map((task) => task.id)).not.toContain(taskB.id);
    const mcpListB = await agentA.agent.callRaw('topics_list', { project_id: projectB.id });
    expect(mcpListB.data?.result?.isError).toBe(true);

    const httpHistoryAll = await agentA.context.get(`${apiPrefix}/history?limit=100`);
    expect(httpHistoryAll.status()).toBe(200);
    const historyAllData = await httpHistoryAll.json();
    expect(historyAllData.items.every((revision) => revision.project_id !== projectB.id)).toBe(true);
    expect(historyAllData.items.some((revision) => revision.resource?.id === taskB.id)).toBe(false);
    const httpHistoryB = await agentA.context.get(`${apiPrefix}/history?project_id=${encodeURIComponent(projectB.id)}&limit=100`);
    expect([403, 404]).toContain(httpHistoryB.status());
    const mcpHistoryAll = await agentA.agent.call('history_get', { limit: 100 });
    expect(mcpHistoryAll.structuredContent.items.every((revision) => revision.project_id !== projectB.id)).toBe(true);
    expect(mcpHistoryAll.structuredContent.items.some((revision) => revision.resource?.id === taskB.id)).toBe(false);
    const mcpHistoryB = await agentA.agent.callRaw('history_get', { project_id: projectB.id });
    expect(mcpHistoryB.data?.result?.isError).toBe(true);

    const httpLiveConfig = await agentA.context.get(`${apiPrefix}/live/config`);
    expect(httpLiveConfig.status()).toBe(200);
    const liveConfig = await httpLiveConfig.json();
    expect(liveConfig.topics).toContain(`urn:falkenwarte:project:${projectA.id}`);
    expect(liveConfig.topics).not.toContain(`urn:falkenwarte:project:${projectB.id}`);
    const cursor = encodeURIComponent(cursorState.data.cursor);
    const httpEvents = await agentA.context.get(`${apiPrefix}/events?cursor=${cursor}&limit=100`);
    expect(httpEvents.status()).toBe(200);
    const eventPage = await httpEvents.json();
    expect(JSON.stringify(eventPage)).not.toContain(projectB.id);
    expect(JSON.stringify(eventPage)).not.toContain(taskB.id);
    const httpEventsB = await agentA.context.get(`${apiPrefix}/events?cursor=${cursor}&project_id=${encodeURIComponent(projectB.id)}&limit=100`);
    expect([403, 404]).toContain(httpEventsB.status());

    const ownerTask = await ownerApi.get(`/topics/${taskB.id}`);
    expect(ownerTask.response.status()).toBe(200);
    expect(ownerTask.data.topic.title).toBe('A02 fremde Aufgabe B');
    expect(ownerTask.data.topic.version).toBe(ownerTaskAfterCollection.data.topic.version);
    const ownerLinks = await ownerApi.get(`/tasks/${taskB.id}/link-collections`);
    expect(ownerLinks.response.status()).toBe(200);
    const ownerCollections = ownerLinks.data.collections ?? ownerLinks.data.items ?? [];
    expect(ownerCollections.map((collection) => collection.id)).toContain(collectionId);
    expect(ownerCollections).toHaveLength(1);
    const ownerHistory = await ownerApi.get(`/history?resource_type=topic&resource_id=${encodeURIComponent(taskB.id)}&limit=100`);
    expect(ownerHistory.response.status()).toBe(200);
    expect(ownerHistory.data.items.some((revision) => revision.project_id === projectB.id)).toBe(true);
    const ownerLiveConfig = await ownerApi.get('/live/config');
    expect(ownerLiveConfig.response.status()).toBe(200);
    expect(ownerLiveConfig.data.topics).toContain('urn:falkenwarte:owner');
    const ownerEventsB = await ownerApi.get(`/events?cursor=${cursor}&project_id=${encodeURIComponent(projectB.id)}&limit=100`);
    expect(ownerEventsB.response.status(), JSON.stringify(ownerEventsB.data)).toBe(200);
    expect(ownerEventsB.data.items.length).toBeGreaterThan(0);
    expect(JSON.stringify(ownerEventsB.data)).toContain(taskB.id);

    const forbiddenRevoke = await agentA.context.delete(`${apiPrefix}/tokens/${agentA.issued.metadata.id}`, {
      headers: {
        'Idempotency-Key': `a02-token-deny-${randomUUID()}`,
        'If-Match': `"${agentA.issued.metadata.version}"`,
      },
    });
    expect(forbiddenRevoke.status()).toBe(403);
    const revoked = await ownerApi.send('DELETE', `/tokens/${agentA.issued.metadata.id}`, undefined, {
      mutation: true,
      version: agentA.issued.metadata.version,
    });
    expect(revoked.response.status(), JSON.stringify(revoked.data)).toBe(200);
    const revokedHttp = await agentA.context.get(`${apiPrefix}/topics/${taskA.id}`);
    expect(revokedHttp.status()).toBe(401);
    const revokedMcp = await agentA.agent.callRaw('topics_get', { topic_id: taskA.id });
    expect(revokedMcp.response.status()).toBe(401);

    await ownerPage.goto(`/#/topics?project=${projectB.id}`);
    await expect(ownerPage.getByRole('heading', { name: 'Aufgaben', exact: true })).toBeVisible();
    await expect(ownerPage.getByRole('combobox', { name: 'Projekt filtern' })).toHaveText(projectB.name);
    await expect(ownerPage.getByText('A02 fremde Aufgabe B', { exact: true })).toBeVisible();

    recordEvidence(
      'Ein auf Projekt A beschränktes Agententoken kann Aufgaben, Links, History und Live-Ereignisse aus Projekt B weder über JSON noch MCP lesen oder verändern. Der Eigentümer behält den projektübergreifenden Zugriff und kann das Token widerrufen.',
      `Agent A konnte Aufgabe ${taskB.id} und ihre Link-Collections weder über JSON noch MCP lesen oder ändern. Task-, History- und Live-Listen gaben Projekt B nicht aus; direkte Abfragen zu B wurden abgewiesen. Der Eigentümer las Aufgabe, Links und History, sah B in der gefilterten Aufgabenliste und las die Live-Ereignisse. Nach Widerruf des Tokens ${agentA.issued.metadata.id} lieferten JSON und MCP HTTP 401.`,
    );
  } finally {
    await agentA.close();
    await agentA.context.dispose();
  }
});
