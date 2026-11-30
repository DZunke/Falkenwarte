import { randomUUID } from 'node:crypto';
import { createAgentSimulator, expect, recordEvidence, test } from '../support/fixtures.mjs';

async function createCollection(agent, taskId, name, kind) {
  const current = await agent.call('tasks_links_list', { task_id: taskId });
  expect(current.isError, JSON.stringify(current.structuredContent)).toBe(false);

  const created = await agent.call('tasks_link_collection_create', {
    task_id: taskId,
    name,
    kind,
    client_request_id: `a28-collection-${randomUUID()}`,
    expected_version: current.structuredContent.task_version,
  });
  expect(created.isError, JSON.stringify(created.structuredContent)).toBe(false);

  return created.structuredContent;
}

async function registerLink(agent, taskId, collectionId, link) {
  const current = await agent.call('tasks_links_list', { task_id: taskId });
  expect(current.isError, JSON.stringify(current.structuredContent)).toBe(false);

  const result = await agent.call('tasks_link_register', {
    task_id: taskId,
    collection_id: collectionId,
    ...link,
    client_request_id: `a28-link-${randomUUID()}`,
    expected_version: current.structuredContent.task_version,
  });
  expect(result.isError, JSON.stringify(result.structuredContent)).toBe(false);

  return result.structuredContent;
}

function expectToolFailure(result) {
  expect(result.data?.error || result.data?.result?.isError, JSON.stringify(result.data)).toBeTruthy();
}

test('A28 scoped MCP agents register source and result links without fetching or importing external state', async ({ ownerApi, ownerPage, baseURL, qaMocks }) => {
  test.info().annotations.push({ type: 'acceptance', description: 'A28' });
  test.info().annotations.push({ type: 'scenario', description: 'E22' });

  const project = await ownerApi.createProject({ name: 'A28 Ticketlink-Abnahme' });
  await ownerApi.ensureDefaultBoard(project.id);
  const taskTitle = 'A28 Quelle und Ergebnis verknüpfen';
  const task = await ownerApi.createTask(project.id, {
    title: taskTitle,
    description: 'Ein gewöhnliches Ticket ohne externen Ausführungsauftrag.',
  });
  const agentLabel = `A28 Quellen-Agent ${randomUUID().slice(0, 8)}`;
  const token = await ownerApi.createTechnicalToken({
    label: agentLabel,
    projectIds: [project.id],
    capabilities: ['tasks.read', 'tasks.links.write'],
  });
  const simulator = await createAgentSimulator(baseURL, token.token);

  try {
    const tools = await simulator.agent.listTools();
    expect(tools.map((tool) => tool.name)).toContain('tasks_links_list');
    expect(tools.map((tool) => tool.name)).toContain('tasks_link_collection_create');
    expect(tools.map((tool) => tool.name)).toContain('tasks_link_register');

    const source = await createCollection(simulator.agent, task.id, 'Ausgangsquellen', 'source');
    const delivery = await createCollection(simulator.agent, task.id, 'Ergebnisse', 'delivery');
    const sourceUrl = 'https://code.example.invalid/morgenwacht/issues/17';
    const fetchCanaryUrl = new URL('/__qa/a28-link-fetch-canary/pulls/42', qaMocks.t3URL).toString();
    await registerLink(simulator.agent, task.id, source.id, {
      title: 'Ausgangsissue',
      url: sourceUrl,
      kind: 'source_issue',
      relation: 'source',
    });
    await registerLink(simulator.agent, task.id, delivery.id, {
      title: 'Änderungsentwurf',
      url: fetchCanaryUrl,
      kind: 'pull_request',
      relation: 'delivers',
    });

    const agentRead = await simulator.agent.call('tasks_links_list', { task_id: task.id });
    expect(agentRead.isError, JSON.stringify(agentRead.structuredContent)).toBe(false);
    expect(agentRead.structuredContent.items).toHaveLength(2);

    const ownerRead = await ownerApi.get(`/tasks/${task.id}/link-collections`);
    expect(ownerRead.response.status(), JSON.stringify(ownerRead.data)).toBe(200);
    expect(ownerRead.data.task_id).toBe(task.id);
    expect(ownerRead.data.items).toHaveLength(2);
    const sourceLink = ownerRead.data.items.find((item) => item.kind === 'source').links[0];
    const resultLink = ownerRead.data.items.find((item) => item.kind === 'delivery').links[0];
    expect(sourceLink).toMatchObject({
      title: 'Ausgangsissue',
      url: sourceUrl,
      kind: 'source_issue',
      relation: 'source',
      provenance: 'registered_reference',
      registered_by: { kind: 'agent', display_name: agentLabel, id: expect.any(String) },
    });
    expect(resultLink).toMatchObject({
      title: 'Änderungsentwurf',
      url: fetchCanaryUrl,
      kind: 'pull_request',
      relation: 'delivers',
      provenance: 'registered_reference',
      registered_by: { kind: 'agent', display_name: agentLabel, id: expect.any(String) },
    });
    for (const link of [sourceLink, resultLink]) {
      expect(Number.isNaN(Date.parse(link.registered_at))).toBe(false);
      expect(Number.isNaN(Date.parse(link.updated_at))).toBe(false);
      expect(link).not.toHaveProperty('status');
      expect(link).not.toHaveProperty('merge_status');
      expect(link).not.toHaveProperty('merged_at');
    }

    const beforeInvalidLinks = await ownerApi.get(`/tasks/${task.id}/link-collections`);
    const beforeInvalidTask = await ownerApi.get(`/tasks/${task.id}`);
    expect(beforeInvalidLinks.response.status()).toBe(200);
    expect(beforeInvalidTask.response.status()).toBe(200);
    const invalidSchema = await simulator.agent.callRaw('tasks_link_register', {
      task_id: task.id,
      collection_id: delivery.id,
      title: 'Unsicheres Schema',
      url: 'javascript:alert(1)',
      kind: 'other',
      relation: 'references',
      client_request_id: `a28-invalid-scheme-${randomUUID()}`,
      expected_version: beforeInvalidLinks.data.task_version,
    });
    expectToolFailure(invalidSchema);
    const embeddedCredentials = await simulator.agent.callRaw('tasks_link_register', {
      task_id: task.id,
      collection_id: delivery.id,
      title: 'URL mit Anmeldedaten',
      url: 'https://qa-user:qa-secret@private.example.invalid/issue/19',
      kind: 'source_issue',
      relation: 'references',
      client_request_id: `a28-invalid-credentials-${randomUUID()}`,
      expected_version: beforeInvalidLinks.data.task_version,
    });
    expectToolFailure(embeddedCredentials);

    const afterInvalidLinks = await ownerApi.get(`/tasks/${task.id}/link-collections`);
    const afterInvalidTask = await ownerApi.get(`/tasks/${task.id}`);
    expect(afterInvalidLinks.response.status()).toBe(200);
    expect(afterInvalidTask.response.status()).toBe(200);
    expect(afterInvalidLinks.data).toEqual(beforeInvalidLinks.data);
    expect(afterInvalidTask.data.version).toBe(beforeInvalidTask.data.version);

    const browserRequestsToCanary = [];
    ownerPage.on('request', (request) => {
      if (request.url() === fetchCanaryUrl) browserRequestsToCanary.push(request.url());
    });
    await ownerPage.goto(`/#/project/${project.id}/board?task=${task.id}`);
    await expect(ownerPage.getByRole('heading', { name: taskTitle, exact: true })).toBeVisible();
    const linksSection = ownerPage.getByRole('heading', { name: 'Link-Sammlungen' }).locator('xpath=ancestor::section[1]');
    await expect(linksSection.getByText('Ausgangsquellen', { exact: true })).toBeVisible();
    await expect(linksSection.getByText('Ergebnisse', { exact: true })).toBeVisible();
    await expect(linksSection.locator(`a[href="${sourceUrl}"]`)).toContainText('Ausgangsissue');
    await expect(linksSection.locator(`a[href="${fetchCanaryUrl}"]`)).toContainText('Änderungsentwurf');
    await expect(linksSection.getByText(sourceUrl, { exact: true })).toBeVisible();
    await expect(linksSection.getByText(fetchCanaryUrl, { exact: true })).toBeVisible();
    expect(browserRequestsToCanary).toEqual([]);

    const t3 = await qaMocks.t3Journal();
    expect(t3.unexpected).toEqual([]);
    expect(t3.journal.some((entry) => entry.path === '/__qa/a28-link-fetch-canary/pulls/42')).toBe(false);
    expect(t3.accepted_launches).toEqual([]);

    recordEvidence(
      'A28: Ein projektgebundener MCP-Agent kann Quellen und Ergebnisse als Referenzen registrieren. Titel, URL, Linkart, Beziehung, Agent und Zeitpunkt bleiben lesbar; unsichere URLs werden ohne Teiländerung abgewiesen. Falkenwarte ruft die Referenz nicht ab und übernimmt keinen PR-Status.',
      `Der auf ${project.id} beschränkte Agent registrierte Source- und Delivery-Links über MCP. JSON-GET zeigte beide Titel, URLs, Arten, Beziehungen, provenance, den Agentenakteur ${agentLabel} und gültige Erfassungs-/Änderungszeitpunkte. Chromium zeigte beide gespeicherten Links, löste keinen Browserrequest zur kontrollierten T3-Mock-Canary aus und zeigte keine importierten Statusfelder. JavaScript-URL und URL mit eingebetteten Zugangsdaten wurden abgewiesen; Collections und Ticketversion blieben unverändert. Der T3-Mock verzeichnete weder den Canary-Abruf noch einen Runstart.`,
      { t3 },
    );
  } finally {
    await simulator.close();
  }
});
