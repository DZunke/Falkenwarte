import { randomUUID } from 'node:crypto';
import { authorizeT3InBrowser, createAgentSimulator, expect, recordEvidence, test } from '../support/fixtures.mjs';

function unwrapTopic(data) {
  return data?.topic ?? data;
}

function expectMcpFailure(result) {
  expect(result.response.status()).toBe(200);
  expect(result.data?.error || result.data?.result?.isError, JSON.stringify(result.data)).toBeTruthy();
}

function expectTopicEtag(response, version) {
  const etag = response.headers()['etag'] ?? '';
  const match = /^"([1-9][0-9]*)(?:-(?:gzip|zstd))?"$/.exec(etag);
  expect(match?.[1], `Unexpected strong entity tag: ${etag}`).toBe(String(version));
}

async function createTopic(ownerApi, values = {}) {
  const response = await ownerApi.post('/topics', {
    title: values.title ?? `QA Thema ${randomUUID().slice(0, 8)}`,
    description: values.description ?? 'Ein klar begrenzter Arbeitsauftrag für die Themenabnahme.',
    ...(values.project_id ? { project_id: values.project_id } : {}),
    ...(values.topic_type_id ? { topic_type_id: values.topic_type_id } : {}),
  });
  expect(response.response.status(), JSON.stringify(response.data)).toBe(201);
  const topic = unwrapTopic(response.data);
  expect(topic.id).toBeTruthy();
  expect(topic.state).toBe('open');
  return topic;
}

async function getTopic(ownerApi, topicId) {
  const result = await ownerApi.get(`/topics/${topicId}`);
  expect(result.response.status(), JSON.stringify(result.data)).toBe(200);
  return unwrapTopic(result.data);
}

async function addNodeAsAgent(ownerApi, agent, topicId, values) {
  const topic = await getTopic(ownerApi, topicId);
  const result = await agent.call('topic_plan_add', {
    topic_id: topicId,
    ...values,
    client_request_id: `qa-topic-node-${randomUUID()}`,
    expected_version: topic.version,
  });
  expect(result.isError, JSON.stringify(result.structuredContent)).toBe(false);
  return unwrapTopic(result.structuredContent);
}

async function addNodeAsOwner(ownerApi, topicId, values) {
  const topic = await getTopic(ownerApi, topicId);
  const result = await ownerApi.post(`/topics/${topicId}/plan/nodes`, values, { version: topic.version });
  expect(result.response.status(), JSON.stringify(result.data)).toBe(201);
  return unwrapTopic(result.data);
}

async function updateNodeAsOwner(ownerApi, topicId, node, values) {
  const topic = await getTopic(ownerApi, topicId);
  const result = await ownerApi.patch(`/topics/${topicId}/plan/nodes/${node.id}`, {
    ...values,
    expected_content_version: node.content_version,
  }, { version: topic.version });
  expect(result.response.status(), JSON.stringify(result.data)).toBe(200);
  return unwrapTopic(result.data);
}

async function approveNode(ownerApi, topicId, nodeId) {
  const topic = await getTopic(ownerApi, topicId);
  const result = await ownerApi.post(`/topics/${topicId}/plan/approve`, { node_id: nodeId }, { version: topic.version });
  expect(result.response.status(), JSON.stringify(result.data)).toBe(200);
  return unwrapTopic(result.data);
}

async function configureTopicT3(ownerApi, ownerPage, baseURL, qaMocks, suffix) {
  const uniqueName = `${suffix} ${randomUUID().slice(0, 6)}`;
  const project = await ownerApi.createProject({ name: `${uniqueName} Projekt` });
  const created = await ownerApi.post('/connections', {
    name: uniqueName,
    bridge_id: 't3.mcp.v0_1_10',
    canonical_url: qaMocks.t3URL,
  });
  expect(created.response.status(), JSON.stringify(created.data)).toBe(201);
  const connection = created.data;

  await ownerPage.goto('/#/agents');
  await expect(ownerPage.getByRole('heading', { name: 'T3-Verbindung' })).toBeVisible();
  await ownerPage.locator('main').getByRole('button', { name: new RegExp(uniqueName) }).click();
  await authorizeT3InBrowser(ownerPage, baseURL, qaMocks.t3URL);
  await expect.poll(async () => {
    const result = await ownerApi.get(`/connections/${connection.id}`);
    return result.response.status() === 200 ? result.data.auth_status : null;
  }, { timeout: 30_000, message: 'Die T3-Verbindung muss per Browser-OAuth autorisiert sein.' }).toBe('valid');
  await ownerPage.locator('main').getByRole('button', { name: new RegExp(uniqueName) }).click();
  await ownerPage.getByRole('button', { name: 'Verbindung testen' }).click();
  await expect.poll(async () => {
    const result = await ownerApi.get(`/connections/${connection.id}/check`);
    return result.response.status() === 200
      ? [result.data.network, result.data.authentication, result.data.mcp_handshake, result.data.capabilities].join(':')
      : null;
  }, { timeout: 45_000, message: 'Der isolierte T3-Mock muss den MCP-Handshake bestätigen.' }).toBe('ok:ok:ok:ok');
  const ready = await ownerApi.get(`/connections/${connection.id}`);
  expect(ready.data.health).toBe('ready');

  await ownerPage.getByRole('button', { name: 'Projekte laden' }).click();
  await expect(ownerPage.getByText('QA T3 Project', { exact: true })).toBeVisible();

  const binding = await ownerApi.put(`/projects/${project.id}/binding`, {
    connection_id: connection.id,
    external_project_id: 'qa-t3-project-1',
    max_active_runs: 1,
  }, { version: project.version });
  expect(binding.response.status(), JSON.stringify(binding.data)).toBe(200);
  const profile = await ownerApi.post('/agent-profiles', {
    name: `${uniqueName} Rolle`,
    icon_key: 'bot',
    role: 'Themenausarbeitung',
    connection_id: connection.id,
    allowed_project_ids: [project.id],
    max_parallel_runs: 1,
    prompt_template: 'Nutze den Falkenwarte MCP-Zugang und melde nur tatsächlich geleistete Arbeit.',
    enabled: true,
    execution_target: { mode: 't3_project_default' },
  });
  expect(profile.response.status(), JSON.stringify(profile.data)).toBe(201);

  return { project, connection: ready.data, profile: profile.data };
}

async function readUntil(ownerApi, route, matches, description, timeout = 45_000) {
  let current;
  await expect.poll(async () => {
    const result = await ownerApi.get(route);
    if (result.response.status() !== 200) return false;
    current = result.data;
    return matches(current);
  }, { timeout, message: description }).toBe(true);
  return current;
}

test('E29/A36 topics capture, empty-grant blind inbox, scoped listing, and dashboard overview', async ({ ownerApi, ownerPage, baseURL }) => {
  test.info().annotations.push({ type: 'acceptance', description: 'A36' });
  test.info().annotations.push({ type: 'scenario', description: 'E29' });

  const projectA = await ownerApi.createProject({ name: 'A36 Abnahmeprojekt A' });
  const projectB = await ownerApi.createProject({ name: 'A36 Abnahmeprojekt B' });
  const typeResult = await ownerApi.post('/topic-types', {
    slug: `a36-recherche-${randomUUID().slice(0, 6)}`,
    name: 'A36 Nachrichtenrecherche',
    description: 'Recherche mit sichtbarer Quellenlage.',
    default_instructions: 'Prüfe die Quellen und notiere den Recherchezeitpunkt.',
    is_active: true,
    sections: [{ key: 'sources', label: 'Quellenlage', required: true, instructions: 'Nenne Fundstellen und Stand.', artifact_kinds: [], position: 0 }],
  });
  expect(typeResult.response.status(), JSON.stringify(typeResult.data)).toBe(201);
  const topicType = typeResult.data;
  const inboxTopic = await createTopic(ownerApi, { title: 'A36 Eigentümer-Gedanke ohne Projekt' });
  expect(inboxTopic.project_id).toBeNull();
  const projectTopic = await createTopic(ownerApi, {
    title: 'A36 Projektbezogene Recherche',
    project_id: projectA.id,
    topic_type_id: topicType.id,
  });
  const completed = await getTopic(ownerApi, inboxTopic.id);
  const markedDone = await ownerApi.patch(`/topics/${inboxTopic.id}`, { state: 'done' }, { version: completed.version });
  expect(markedDone.response.status(), JSON.stringify(markedDone.data)).toBe(200);

  const blindToken = await ownerApi.createTechnicalToken({
    label: `A36 Blindablage ${randomUUID().slice(0, 8)}`,
    projectIds: [],
    capabilities: ['topics.capture'],
  });
  const blindClient = await createAgentSimulator(baseURL, blindToken.token);
  try {
    const blindTools = await blindClient.agent.listTools();
    expect(blindTools.map((tool) => tool.name)).toContain('topics_capture');
    expect(blindTools.map((tool) => tool.name)).not.toContain('topics_list');
    expect(blindTools.map((tool) => tool.name)).not.toContain('topics_get');

    const captured = await blindClient.agent.call('topics_capture', {
      title: 'A36 Agentengedanke ohne lesbare Ablage',
      description: 'Nur blind erfassen; keinerlei Projektfreigabe vorhanden.',
      client_request_id: randomUUID(),
    });
    expect(captured.isError, JSON.stringify(captured.structuredContent)).toBe(false);
    const capturedTopic = unwrapTopic(captured.structuredContent);
    expect(capturedTopic.relations).toEqual([]);
    expect(capturedTopic.project_id).toBeNull();
    expect(capturedTopic.state).toBe('open');

    expectMcpFailure(await blindClient.agent.callRaw('topics_get', { topic_id: capturedTopic.id }));
    expectMcpFailure(await blindClient.agent.callRaw('topics_get', { topic_id: inboxTopic.id }));
    expectMcpFailure(await blindClient.agent.callRaw('topics_list', {}));
    expectMcpFailure(await blindClient.agent.callRaw('topics_capture', {
      title: 'A36 Unzulässige Projektzuordnung',
      project_id: projectA.id,
      client_request_id: randomUUID(),
    }));
    expectMcpFailure(await blindClient.agent.callRaw('topic_plan_add', {
      topic_id: projectTopic.id,

      title: 'A36 Unzulässiger Projektinhalt',
      client_request_id: randomUUID(),
      expected_version: projectTopic.version,
    }));

    const scopedToken = await ownerApi.createTechnicalToken({
      label: `A36 Projektleser ${randomUUID().slice(0, 8)}`,
      projectIds: [projectA.id],
      capabilities: ['topics.capture', 'topics.read', 'topics.write'],
    });
    const scopedClient = await createAgentSimulator(baseURL, scopedToken.token);
    try {
      const scopedCreated = await scopedClient.agent.call('topics_capture', {
        title: 'A36 Nur in freigegebenem Projekt',
        project_id: projectA.id,
        client_request_id: randomUUID(),
      });
      expect(scopedCreated.isError, JSON.stringify(scopedCreated.structuredContent)).toBe(false);
      const scopedTopic = unwrapTopic(scopedCreated.structuredContent);
      expect(scopedTopic.project_id).toBe(projectA.id);
      expectMcpFailure(await scopedClient.agent.callRaw('topics_capture', {
        title: 'A36 Fremdes Projekt',
        project_id: projectB.id,
        client_request_id: randomUUID(),
      }));
      expectMcpFailure(await scopedClient.agent.callRaw('topics_get', { topic_id: capturedTopic.id }));
      expectMcpFailure(await scopedClient.agent.callRaw('topics_get', { topic_id: inboxTopic.id }));

      const defaultPage = await scopedClient.agent.call('topics_list', {});
      expect(defaultPage.isError).toBe(false);
      expect(defaultPage.structuredContent.items.map((item) => item.project_id)).toEqual([projectA.id, projectA.id]);
      expect(defaultPage.structuredContent.items.some((item) => item.id === inboxTopic.id || item.id === capturedTopic.id)).toBe(false);
      const filtered = await scopedClient.agent.call('topics_list', { project_id: projectA.id, q: 'Projektbezogene Recherche' });
      expect(filtered.isError).toBe(false);
      expect(filtered.structuredContent.items.map((item) => item.id)).toEqual([projectTopic.id]);
      const doneForProject = await scopedClient.agent.call('topics_list', { project_id: projectA.id, state: 'done' });
      expect(doneForProject.isError).toBe(false);
      expect(doneForProject.structuredContent.items).toEqual([]);
    } finally {
      await scopedClient.close();
    }

    const ownerOpen = await ownerApi.get('/topics');
    expect(ownerOpen.response.status(), JSON.stringify(ownerOpen.data)).toBe(200);
    expect(ownerOpen.data.items.map((topic) => topic.state)).not.toContain('done');
    const ownerAll = await ownerApi.get('/topics?state=all');
    expect(ownerAll.response.status(), JSON.stringify(ownerAll.data)).toBe(200);
    expect(ownerAll.data.items.some((topic) => topic.id === inboxTopic.id && topic.state === 'done')).toBe(true);
    expect(ownerAll.data.items.some((topic) => topic.id === capturedTopic.id && topic.project_id === null)).toBe(true);

    await ownerPage.goto('/#/dashboard');
    await expect(ownerPage.getByRole('heading', { name: 'Übersicht' })).toBeVisible();
    const quickTitle = 'A36 Schnell erfasster Gedanke aus Chromium';
    await ownerPage.getByRole('textbox', { name: 'Neue Aufgabe' }).fill(quickTitle);
    await ownerPage.getByRole('button', { name: 'Erfassen', exact: true }).click();
    await expect(ownerPage.getByText('Aufgabe erfasst', { exact: true })).toBeVisible();
    const capturedFromDashboard = await ownerApi.get(`/topics?q=${encodeURIComponent(quickTitle)}`);
    expect(capturedFromDashboard.response.status(), JSON.stringify(capturedFromDashboard.data)).toBe(200);
    expect(capturedFromDashboard.data.items).toHaveLength(1);
    expect(capturedFromDashboard.data.items[0]).toMatchObject({ title: quickTitle, project_id: null, state: 'open' });

    await ownerPage.goto('/#/topics');
    await expect(ownerPage.getByRole('heading', { name: 'Aufgaben' })).toBeVisible();
    await expect(ownerPage.getByText('A36 Projektbezogene Recherche', { exact: true })).toBeVisible();
    await expect(ownerPage.getByText('A36 Eigentümer-Gedanke ohne Projekt', { exact: true })).toHaveCount(0);
    await expect(ownerPage.getByText(quickTitle, { exact: true })).toBeVisible();
    const searchFilter = ownerPage.getByRole('textbox', { name: 'Aufgaben suchen' });
    await searchFilter.fill('Projektbezogene Recherche');
    await expect(ownerPage.getByText('A36 Projektbezogene Recherche', { exact: true })).toBeVisible();
    await expect(ownerPage.getByText(quickTitle, { exact: true })).toHaveCount(0);
    await searchFilter.fill('');
    const typeFilter = ownerPage.getByRole('combobox', { name: 'Aufgabentyp filtern' });
    await typeFilter.click();
    await ownerPage.getByRole('option', { name: topicType.name, exact: true }).click();
    await expect(ownerPage.getByText('A36 Projektbezogene Recherche', { exact: true })).toBeVisible();
    await expect(ownerPage.getByText(quickTitle, { exact: true })).toHaveCount(0);
    await typeFilter.click();
    await ownerPage.getByRole('option', { name: 'Alle Aufgabentypen', exact: true }).click();
    const projectFilter = ownerPage.getByRole('combobox', { name: 'Projekt filtern' });
    await projectFilter.click();
    await ownerPage.getByRole('option', { name: 'A36 Abnahmeprojekt A', exact: true }).click();
    await expect(ownerPage.getByText('A36 Projektbezogene Recherche', { exact: true })).toBeVisible();
    await expect(ownerPage.getByText(quickTitle, { exact: true })).toHaveCount(0);
    await projectFilter.click();
    await ownerPage.getByRole('option', { name: 'Alle Projekte', exact: true }).click();
    const stateFilter = ownerPage.getByRole('combobox', { name: 'Aufgabenstatus filtern' });
    await stateFilter.click();
    await ownerPage.getByRole('option', { name: 'Alle Aufgaben', exact: true }).click();
    await expect(ownerPage.getByText('A36 Eigentümer-Gedanke ohne Projekt', { exact: true })).toBeVisible();

    recordEvidence(
      'A36: Eigentümer-Schnellerfassung und offene Themenübersicht, projektübergreifende Owner-Sicht sowie streng projektgebundene technische MCP-Rechte. Ein Token mit ausschließlich topics.capture und leerer Projektfreigabe darf nur unzugeordnete Gedanken blind erfassen.',
      `Owner-API erfasste projektloses Thema ${inboxTopic.id} und Projektthema ${projectTopic.id}; state=done verschwand aus der Standardliste und blieb über state=all sichtbar. Das reine Capture-Token mit project_ids=[] legte ${capturedTopic.id} im Inbox-Kontext ab, konnte weder Inbox noch Projektinhalte lesen oder verändern und wurde bei Projektzuweisung abgewiesen. Ein Projekt-A-Agent las und filterte nur ${projectA.id}; direkte Lese- und Schreibversuche auf Inbox oder ${projectB.id} wurden als MCP-Fehler zurückgewiesen. Chromium erfasste ${quickTitle}, filterte nach Freitext, Themenart, Projekt und Status und zeigte den projektlosen Gedanken erst nach Wechsel auf „Alle Themen“.`,
    );
  } finally {
    await blindClient.close();
  }
});

test('E30/A37 agents author plans, the owner adds work, and approval cascades invalidate precisely', async ({ ownerApi, ownerPage, baseURL }) => {
  test.info().annotations.push({ type: 'acceptance', description: 'A37' });
  test.info().annotations.push({ type: 'scenario', description: 'E30' });

  const project = await ownerApi.createProject({ name: 'A37 Gemeinsame Planarbeit' });
  const initial = await createTopic(ownerApi, { title: 'A37 Mensch und Agent planen gemeinsam', project_id: project.id });
  const token = await ownerApi.createTechnicalToken({
    label: `A37 Plan-Agent ${randomUUID().slice(0, 8)}`,
    projectIds: [project.id],
    capabilities: ['topics.capture', 'topics.read', 'topics.write'],
  });
  const client = await createAgentSimulator(baseURL, token.token);

  try {
    const tools = await client.agent.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(['topics_get', 'topic_plan_add', 'topic_plan_update', 'topic_feedback_add']));

    let topic = await addNodeAsAgent(ownerApi, client.agent, initial.id, {

      title: 'A37 Redaktionelle Quellenbasis',
      description: 'Sammle dokumentierte Themenquellen und Zuständigkeiten.',
    });
    const milestone = topic.plan.nodes.find((node) => node.title === 'A37 Redaktionelle Quellenbasis');
    expect(milestone).toBeTruthy();
    topic = await addNodeAsAgent(ownerApi, client.agent, initial.id, {

      parent_id: milestone.id,
      title: 'A37 Nachrichtenquellen erfassen',
      description: 'Liste die bereits dokumentierten Nachrichtenquellen.',
    });
    const agentTask = topic.plan.nodes.find((node) => node.title === 'A37 Nachrichtenquellen erfassen');
    expect(agentTask).toMatchObject({ kind: 'task', parent_id: milestone.id, approved_version: null });

    const agentPlanVersion = topic.version;
    topic = await addNodeAsOwner(ownerApi, initial.id, {

      parent_id: milestone.id,
      title: 'A37 Veröffentlichungsgrenzen prüfen',
      description: 'Ergänzung des Eigentümers für die anschließende Abnahme.',
    });
    const ownerTask = topic.plan.nodes.find((node) => node.title === 'A37 Veröffentlichungsgrenzen prüfen');
    expect(ownerTask).toBeTruthy();
    const staleAgentEdit = await client.agent.callRaw('topic_plan_update', {
      topic_id: initial.id,
      node_id: agentTask.id,
      title: 'A37 Veralteter Agentenstand darf nicht gewinnen',
      expected_content_version: agentTask.content_version,
      client_request_id: randomUUID(),
      expected_version: agentPlanVersion,
    });
    expectMcpFailure(staleAgentEdit);
    const staleOwnerEdit = await ownerApi.patch(`/topics/${initial.id}/plan/nodes/${agentTask.id}`, {
      title: 'A37 Veralteter Owner-Stand darf nicht gewinnen',
      expected_content_version: agentTask.content_version,
    }, { version: agentPlanVersion });
    expect(staleOwnerEdit.response.status(), JSON.stringify(staleOwnerEdit.data)).toBe(412);
    const afterStaleEdits = await getTopic(ownerApi, initial.id);
    expect(afterStaleEdits.plan.nodes.find((node) => node.id === agentTask.id).title).toBe(agentTask.title);
    expect(afterStaleEdits.plan.nodes.some((node) => node.id === ownerTask.id)).toBe(true);

    const afterSingleApproval = await approveNode(ownerApi, initial.id, agentTask.id);
    expect(afterSingleApproval.plan.nodes.find((node) => node.id === agentTask.id).approved_version).toBe(agentTask.content_version);
    expect(afterSingleApproval.plan.nodes.find((node) => node.id === ownerTask.id).approved_version).toBeNull();
    expect(afterSingleApproval.plan.nodes.find((node) => node.id === milestone.id).approved_version).toBeNull();

    const afterCascade = await approveNode(ownerApi, initial.id, milestone.id);
    expect(afterCascade.plan.nodes.find((node) => node.id === agentTask.id).approved_version).toBe(agentTask.content_version);
    expect(afterCascade.plan.nodes.find((node) => node.id === ownerTask.id).approved_version).toBe(ownerTask.content_version);
    expect(afterCascade.plan.nodes.find((node) => node.id === milestone.id).approved_version).toBe(milestone.content_version);

    const currentOwnerTask = afterCascade.plan.nodes.find((node) => node.id === ownerTask.id);
    const afterEdit = await updateNodeAsOwner(ownerApi, initial.id, currentOwnerTask, {
      title: 'A37 Veröffentlichungsgrenzen und Quellenrechte prüfen',
      description: 'Bei der Prüfung auch Nutzungsbedingungen und Zitierhinweise dokumentieren.',
    });
    const editedTask = afterEdit.plan.nodes.find((node) => node.id === ownerTask.id);
    expect(editedTask.content_version).toBeGreaterThan(ownerTask.content_version);
    expect(editedTask.approved_version).toBeNull();
    expect(afterEdit.plan.nodes.find((node) => node.id === agentTask.id).approved_version).toBe(agentTask.content_version);
    expect(afterEdit.plan.nodes.find((node) => node.id === milestone.id).approved_version).toBeNull();

    const refreshed = await getTopic(ownerApi, initial.id);
    const feedback = await client.agent.call('topic_feedback_add', {
      topic_id: initial.id,
      node_id: ownerTask.id,
      body: 'Die Rechteprüfung ist nach der neuen Formulierung noch zu präzisieren.',
      client_request_id: randomUUID(),
      expected_version: refreshed.version,
    });
    expect(feedback.isError, JSON.stringify(feedback.structuredContent)).toBe(false);
    const feedbackTopic = unwrapTopic(feedback.structuredContent);
    expect(feedbackTopic.feedback).toEqual(expect.arrayContaining([
      expect.objectContaining({ node_id: ownerTask.id, body: 'Die Rechteprüfung ist nach der neuen Formulierung noch zu präzisieren.' }),
    ]));

    const afterReapproval = await approveNode(ownerApi, initial.id, ownerTask.id);
    expect(afterReapproval.plan.nodes.find((node) => node.id === milestone.id).is_approved).toBe(true);
    expect(afterReapproval.plan.nodes.filter((node) => node.parent_id === milestone.id).every((node) => node.approved_version === node.content_version)).toBe(true);

    await ownerPage.goto(`/#/topics/${initial.id}`);
    await expect(ownerPage.getByRole('heading', { name: initial.title })).toBeVisible();
    await expect(ownerPage.getByText('A37 Redaktionelle Quellenbasis', { exact: true })).toBeVisible();
    await expect(ownerPage.getByText('A37 Veröffentlichungsgrenzen und Quellenrechte prüfen', { exact: true })).toBeVisible();
    await ownerPage.getByRole('button', { name: 'Feedback', exact: true }).click();
    await expect(ownerPage.getByText('Die Rechteprüfung ist nach der neuen Formulierung noch zu präzisieren.', { exact: true })).toBeVisible();

    recordEvidence(
      'A37: Agenten und Eigentümer pflegen einen gemeinsamen Meilensteinplan. Einzel- und Meilensteinfreigaben wirken auf die richtige Ebene; Inhaltsänderungen entziehen die betroffene Freigabe und leiten den Meilensteinstatus aus aktuellen Kinderfreigaben ab.',
      `Der MCP-Agent ${token.label} legte Meilenstein ${milestone.id} und Task ${agentTask.id} an. Nach der Owner-Ergänzung ${ownerTask.id} wurden eine alte MCP- und eine alte HTTP-Planänderung jeweils mit 412 abgewiesen; beide aktuellen Knoten blieben unverändert erhalten. Der Owner genehmigte zuerst nur den Agenten-Task und anschließend den gesamten Meilenstein. Die Änderung am Eigentümer-Task erhöhte dessen content_version, entwertete nur dessen Freigabe und setzte die Meilensteinfreigabe zurück; die Freigabe des Agenten-Tasks blieb bestehen. Nach der erneuten Freigabe des bearbeiteten Tasks war der Meilenstein wieder aktuell freigegeben. MCP-Feedback am Task blieb in JSON und Chromium sichtbar.`,
    );
  } finally {
    await client.close();
  }
});

test('E31/A38 only the owner starts research and approved task work with an exact T3 payload', async ({ ownerApi, ownerPage, baseURL, qaMocks }) => {
  test.setTimeout(180_000);
  test.info().annotations.push({ type: 'acceptance', description: 'A38' });
  test.info().annotations.push({ type: 'scenario', description: 'E31' });

  const { project, connection, profile } = await configureTopicT3(ownerApi, ownerPage, baseURL, qaMocks, 'A38 Themenauftrag');
  const alternativeRolePrompt = 'A38 Alternativrolle B: prüfe Quellenherkunft, Datenzeitpunkt und Lesertransparenz.';
  const alternativeRoleResult = await ownerApi.post('/agent-profiles', {
    name: 'A38 Rolle B Recherche',
    icon_key: 'book',
    role: 'Quellenrecherche',
    connection_id: connection.id,
    allowed_project_ids: [project.id],
    max_parallel_runs: 1,
    prompt_template: alternativeRolePrompt,
    enabled: true,
    execution_target: { mode: 't3_project_default' },
  });
  expect(alternativeRoleResult.response.status(), JSON.stringify(alternativeRoleResult.data)).toBe(201);
  const alternativeRole = alternativeRoleResult.data;
  const topic = await createTopic(ownerApi, {
    title: 'A38 Morgenwacht-Ausgabe redaktionell planen',
    description: 'Prüfe die vorhandene Dokumentation und schlage einen umsetzbaren Weg vor, die Quellenlage einer Ausgabe sichtbar zu machen.',
    project_id: project.id,
  });
  const assigned = await ownerApi.patch(`/topics/${topic.id}`, { agent_profile_id: profile.id }, { version: topic.version });
  expect(assigned.response.status(), JSON.stringify(assigned.data)).toBe(200);
  const assignedTopic = unwrapTopic(assigned.data);
  const feedbackBody = 'Untersuche besonders, wie ein Leser Quellen und den Zeitpunkt der Recherche nachvollziehen kann.';
  const feedback = await ownerApi.post(`/topics/${topic.id}/feedback`, { node_id: null, body: feedbackBody }, { version: assignedTopic.version });
  expect(feedback.response.status(), JSON.stringify(feedback.data)).toBe(201);
  const feedbackTopic = unwrapTopic(feedback.data);
  const selectedFeedback = feedbackTopic.feedback.find((entry) => entry.body === feedbackBody);
  expect(selectedFeedback).toBeTruthy();
  expect((await qaMocks.t3Journal()).accepted_launches).toEqual([]);

  const agentToken = await ownerApi.createTechnicalToken({
    label: `A38 Projektagent ${randomUUID().slice(0, 8)}`,
    projectIds: [project.id],
    capabilities: ['topics.read', 'topics.write', 'runs.report'],
  });
  const agentClient = await createAgentSimulator(baseURL, agentToken.token);
  try {
    const agentTools = await agentClient.agent.listTools();
    expect(agentTools.map((tool) => tool.name)).toContain('topics_get');
    expect(agentTools.map((tool) => tool.name)).toContain('topic_plan_add');
    expect(agentTools.map((tool) => tool.name)).not.toContain('topic_runs_request');
    expectMcpFailure(await agentClient.agent.callRaw('topic_runs_request', {
      topic_id: topic.id,
      agent_profile_id: profile.id,
      topic_revision: feedbackTopic.version,
      scope: { kind: 'topic' },
      instruction: 'A38 Unzulässiger Agentenstart',
    }));

    await ownerPage.goto(`/#/topics/${topic.id}`);
    await expect(ownerPage.getByRole('heading', { name: topic.title })).toBeVisible();
    await ownerPage.getByRole('button', { name: 'Aufträge', exact: true }).click();
    await ownerPage.getByRole('button', { name: 'Ausarbeitung starten', exact: true }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Agentenauftrag vorbereiten' })).toBeVisible();
    const instruction = 'Recherchiere die Dokumentation und den Projektcode. Formuliere einen schlanken Vorschlag mit Belegen und offenen Fragen. Ändere keine Dateien.';
    await ownerPage.getByRole('textbox', { name: 'Auftrag für diesen Durchgang' }).fill(instruction);
    const researchRoleSelector = ownerPage.getByText('Agentrolle', { exact: true }).locator('..').getByRole('combobox');
    await researchRoleSelector.click();
    await ownerPage.getByRole('option', { name: `${alternativeRole.name} · ${alternativeRole.role}`, exact: true }).click();
    const feedbackSelector = ownerPage.getByText('Rückmeldung für diese Runde (optional)', { exact: true }).locator('..').getByRole('combobox');
    await feedbackSelector.click();
    await ownerPage.getByRole('option', { name: /Runde 1 · Untersuche besonders, wie ein Leser Quellen/ }).click();
    await qaMocks.setT3Scenario('lost_reply_then_hold_retry');
    const researchResponsePromise = ownerPage.waitForResponse((response) => response.request().method() === 'POST'
      && new URL(response.url()).pathname === `${ownerApi.apiPrefix}/topics/${topic.id}/runs`);
    await ownerPage.getByRole('button', { name: 'Auftrag starten', exact: true }).click();
    const researchResponse = await researchResponsePromise;
    expect(researchResponse.status()).toBe(202);
    const researchRequest = researchResponse.request().postDataJSON();
    expect(researchRequest).toMatchObject({
      agent_profile_id: alternativeRole.id,
      scope: { kind: 'topic' },
      instruction,
      feedback_id: selectedFeedback.id,
    });
    const researchResult = await researchResponse.json();
    const researchRunId = researchResult.run_id ?? researchResult.resource?.id;
    expect(researchRunId).toBeTruthy();
    let heldRetryJournal;
    await expect.poll(async () => {
      heldRetryJournal = await qaMocks.t3Journal();
      return heldRetryJournal.scenario === 'hold_retry'
        && heldRetryJournal.accepted_launches.length === 1
        && heldRetryJournal.journal.some((entry) => entry.tool === 't3_thread_launch' && entry.scenario === 'hold_retry');
    }, { timeout: 45_000, message: 'Nach dem verlorenen ersten Reply muss genau ein angenommener Launch vor dem Retry warten.' }).toBe(true);
    const topicBeforeRetryMutation = await getTopic(ownerApi, topic.id);
    const concurrentFeedback = await agentClient.agent.call('topic_feedback_add', {
      topic_id: topic.id,
      node_id: null,
      body: 'A38 Rückmeldung während die bestätigte T3-Annahme noch auf ihren Retry wartet.',
      client_request_id: randomUUID(),
      expected_version: topicBeforeRetryMutation.version,
    });
    expect(concurrentFeedback.isError, JSON.stringify(concurrentFeedback.structuredContent)).toBe(false);
    const topicAfterRetryMutation = unwrapTopic(concurrentFeedback.structuredContent);
    expect(topicAfterRetryMutation.version).toBeGreaterThan(feedbackTopic.version);
    await qaMocks.releaseT3();
    const researchRun = await readUntil(ownerApi, `/runs/${researchRunId}`, (run) => run.state === 'verifying', 'Der gespeicherte Launch muss trotz einer während des Retries geänderten Themenrevision abgeglichen werden.');
    expect(researchRun).toMatchObject({
      topic_id: topic.id,

      topic_scope: { kind: 'topic' },
      subject_revision: feedbackTopic.version,

      snapshot: { agent_profile_id: alternativeRole.id, suggested_agent_profile_id: profile.id },
    });
    expect(researchRun.topic_scope.node_id ?? null).toBeNull();
    const researchJournal = await qaMocks.t3Journal();
    expect(researchJournal.unexpected).toEqual([]);
    expect(researchJournal.accepted_launches).toHaveLength(1);
    const researchLaunch = researchJournal.accepted_launches[0];
    expect(researchLaunch.replays).toBeGreaterThanOrEqual(1);
    const retryLaunches = researchJournal.journal.filter((entry) => entry.tool === 't3_thread_launch');
    expect(retryLaunches.length).toBeGreaterThanOrEqual(2);
    expect(new Set(retryLaunches.map((entry) => entry.launch_payload_hash)).size).toBe(1);
    expect(researchRun.attempts[0].external_thread_id).toBe(researchLaunch.response.threadId);
    expect(researchLaunch.payload).toMatchObject({ projectId: 'qa-t3-project-1' });
    expect(researchLaunch.payload.message).toContain(`Thema-ID: ${topic.id}`);
    expect(researchLaunch.payload.message).toContain(instruction);
    expect(researchLaunch.payload.message).toContain(feedbackBody);
    expect(researchLaunch.payload.message).toContain('Thema / Analyse');
    expect(researchLaunch.payload.message).toContain(alternativeRolePrompt);
    expect(researchLaunch.payload.message).not.toContain(profile.prompt_template);

    const observedTopic = await agentClient.agent.call('topics_get', { topic_id: topic.id });
    expect(observedTopic.isError, JSON.stringify(observedTopic.structuredContent)).toBe(false);
    expect(unwrapTopic(observedTopic.structuredContent)).toMatchObject({
      title: topic.title,
      version: topicAfterRetryMutation.version,
      feedback: expect.arrayContaining([expect.objectContaining({ body: 'A38 Rückmeldung während die bestätigte T3-Annahme noch auf ihren Retry wartet.' })]),
    });
    let authoredPlan = await addNodeAsAgent(ownerApi, agentClient.agent, topic.id, {

      title: 'A38 Quellenkontext in Morgenwacht sichtbar machen',
      description: 'Die Ausgabe erhält einen klaren Quellenkontext und einen nachvollziehbaren Abrufzeitpunkt.',
    });
    const milestone = authoredPlan.plan.nodes.find((node) => node.title === 'A38 Quellenkontext in Morgenwacht sichtbar machen');
    authoredPlan = await addNodeAsAgent(ownerApi, agentClient.agent, topic.id, {

      parent_id: milestone.id,
      title: 'A38 Recherchezeitpunkt im Ausgabemodell abbilden',
      description: 'Ein freigegebener Einzelauftrag für die Modelländerung.',
    });
    const task = authoredPlan.plan.nodes.find((node) => node.title === 'A38 Recherchezeitpunkt im Ausgabemodell abbilden');
    const approved = await approveNode(ownerApi, topic.id, milestone.id);
    expect(approved.plan.nodes.find((node) => node.id === task.id).approved_version).toBe(task.content_version);

    const currentRun = await ownerApi.get(`/runs/${researchRunId}`);
    expect(currentRun.response.status(), JSON.stringify(currentRun.data)).toBe(200);
    const reportId = randomUUID();
    const report = await agentClient.agent.call('runs_report_result', {
      run_id: researchRunId,
      report_id: reportId,
      attempt_no: currentRun.data.attempt_no,
      subject_revision: currentRun.data.subject_revision,
      outcome: 'reported_success',
      summary: 'Die Analyse ist in den Plan übertragen und die offenen Punkte sind benannt.',
      artifacts: [],
      client_request_id: randomUUID(),
      expected_version: currentRun.data.version,
    });
    expect(report.isError, JSON.stringify(report.structuredContent)).toBe(false);
    const storedReport = await ownerApi.get(`/runs/${researchRunId}/result-reports/${reportId}`);
    expect(storedReport.response.status(), JSON.stringify(storedReport.data)).toBe(200);
    expect(storedReport.data).toMatchObject({
      subject_revision: feedbackTopic.version,

      accepted_for_reconciliation: true,
    });
    expect(storedReport.data).not.toHaveProperty('task_revision');
    await readUntil(ownerApi, `/runs/${researchRunId}`, (run) => run.state === 'succeeded', 'Der Analysebericht muss den T3-Lauf abschließen.');

    await ownerPage.goto(`/#/topics/${topic.id}`);
    await ownerPage.getByRole('button', { name: 'Plan', exact: true }).click();
    await expect(ownerPage.getByText(task.title, { exact: true })).toBeVisible();
    await ownerPage.getByRole('button', { name: 'Aufträge', exact: true }).click();
    await ownerPage.getByRole('button', { name: 'Umsetzung starten', exact: true }).click();
    await ownerPage.getByRole('combobox', { name: 'Aufgabe wählen' }).click();
    await ownerPage.getByRole('option', { name: task.title, exact: true }).click();
    const implementationInstruction = 'Setze ausschließlich diesen freigegebenen Task um, prüfe die betroffenen Tests und melde Änderungen sowie echte Prüfergebnisse.';
    await ownerPage.getByRole('textbox', { name: 'Auftrag für diesen Durchgang' }).fill(implementationInstruction);
    const taskRoleSelector = ownerPage.getByText('Agentrolle', { exact: true }).locator('..').getByRole('combobox');
    await taskRoleSelector.click();
    await ownerPage.getByRole('option', { name: `${profile.name} · ${profile.role}`, exact: true }).click();
    await qaMocks.setT3Scenario('default');
    const taskResponsePromise = ownerPage.waitForResponse((response) => response.request().method() === 'POST'
      && new URL(response.url()).pathname === `${ownerApi.apiPrefix}/topics/${topic.id}/runs`);
    await ownerPage.getByRole('button', { name: 'Auftrag starten', exact: true }).click();
    const taskResponse = await taskResponsePromise;
    expect(taskResponse.status()).toBe(202);
    const taskRequest = taskResponse.request().postDataJSON();
    expect(taskRequest).toMatchObject({
      agent_profile_id: profile.id,
      scope: { kind: 'task', node_id: task.id },
      instruction: implementationInstruction,
    });
    const taskStarted = await taskResponse.json();
    const taskRunId = taskStarted.run_id ?? taskStarted.resource?.id;
    expect(taskRunId).toBeTruthy();
    const taskRun = await readUntil(ownerApi, `/runs/${taskRunId}`, (run) => !['queued', 'dispatching'].includes(run.state), 'Der freigegebene Einzel-Task muss ausdrücklich an T3 gestartet werden.');
    expect(taskRun).toMatchObject({
      topic_id: topic.id,

      topic_scope: { kind: 'task', node_id: task.id },
      subject_revision: taskRequest.topic_revision,

      snapshot: { agent_profile_id: profile.id, suggested_agent_profile_id: profile.id },
    });
    const finalJournal = await qaMocks.t3Journal();
    expect(finalJournal.unexpected).toEqual([]);
    expect(finalJournal.accepted_launches).toHaveLength(2);
    const taskLaunch = finalJournal.accepted_launches.find((launch) => launch.payload.message.includes(`Knoten-ID: ${task.id}`));
    expect(taskLaunch).toBeTruthy();
    expect(taskLaunch.payload.message).toContain(`Knotentitel: ${task.title}`);
    expect(taskLaunch.payload.message).toContain(implementationInstruction);
    expect(taskLaunch.payload.message).toContain('Bearbeite ausschließlich die freigegebenen Aufgaben im eingefrorenen Umfang');
    expect(taskLaunch.payload.message).toContain(profile.prompt_template);
    expect(taskLaunch.payload.message).not.toContain(alternativeRolePrompt);
    await expect(ownerPage.getByText(implementationInstruction, { exact: true })).toBeVisible();

    recordEvidence(
      'A38: Recherche und Umsetzung starten nur auf Owneraktion. Der Eigentümer übergibt eine freie Analyseanweisung samt ausgewähltem Feedback oder einen einzeln freigegebenen Task an die ausgewählte Rolle. Agenten können Thema und Plan lesen und bearbeiten, jedoch keinen Lauf starten.',
      `Ohne Owner-Klick blieb das T3-Journal leer. Ein projektgebundener MCP-Agent sah keinen topic_runs_request-Eintrag und ein direkter Startversuch wurde als MCP-Fehler abgewiesen. Das Thema schlug Rolle A ${profile.id} vor; Chromium wählte für Recherche ${researchRunId} ausdrücklich Rolle B ${alternativeRole.id}. Request und Run snapshot verwendeten B für T3, bewahrten aber A als Vorschlag; der T3-Prompt enthielt B's Rollenhinweise. Der Auftrag enthielt topic scope, Zusatzanweisung und Feedback-ID ${selectedFeedback.id}. Nach dem ersten von T3 angenommenen, aber verlorenen Reply ergänzte der Agent Rückmeldung ${topicAfterRetryMutation.feedback.at(-1).id}, während der Retry im Mock wartete. Danach wurde derselbe Launch mit identischem Payloadhash und Client-Request-Schlüssel abgeglichen; das Thema hatte Revision ${topicAfterRetryMutation.version}, der Run behielt seinen eingefrorenen subject_revision und Thread ${researchLaunch.response.threadId}. Der Agent ergänzte Meilenstein ${milestone.id} und Task ${task.id}, meldete den Analysebericht mit subject_revision und der Owner gab den Meilenstein frei. Der zweite Owner-Klick wählte Rolle A und startete nur Task ${task.id}; HTTP-Request, gespeicherter Run und T3-Launch enthielten denselben Scope, Knotentitel und Ausführungsauftrag. Zwei explizite Ownerstarts ergaben genau zwei angenommene T3-Launches.`,
      { t3: finalJournal },
    );
  } finally {
    await qaMocks.releaseT3();
    await agentClient.close();
  }
});

test('E32/A39 MCP images round-trip through owner review, immutable history, and size/MIME safeguards', async ({ ownerApi, ownerPage, baseURL }) => {
  test.info().annotations.push({ type: 'acceptance', description: 'A39' });
  test.info().annotations.push({ type: 'scenario', description: 'E32' });

  const project = await ownerApi.createProject({ name: 'A39 Bilder und Mockups' });
  const topic = await createTopic(ownerApi, { title: 'A39 Ausgabemockup gemeinsam prüfen', project_id: project.id });
  const initial = await addNodeAsOwner(ownerApi, topic.id, {

    title: 'A39 Ausgabe-Layout',
    description: 'Ein Mockup für die Darstellung im Browser.',
  });
  const node = initial.plan.nodes.find((item) => item.title === 'A39 Ausgabe-Layout');
  const etagRead = await ownerApi.get(`/topics/${topic.id}`);
  expect(etagRead.response.status(), JSON.stringify(etagRead.data)).toBe(200);
  const etagTopic = unwrapTopic(etagRead.data);
  const originalEtag = etagRead.response.headers()['etag'];
  expectTopicEtag(etagRead.response, etagTopic.version);
  const etagMutation = await ownerApi.patch(`/topics/${topic.id}`, {
    description: 'Ein Mockup für die Darstellung im Browser; der Owner-Update sendet den GET-ETag unverändert zurück.',
  }, { headers: { 'If-Match': originalEtag } });
  expect(etagMutation.response.status(), JSON.stringify(etagMutation.data)).toBe(200);
  const etagUpdatedTopic = unwrapTopic(etagMutation.data);
  expect(etagUpdatedTopic.version).toBeGreaterThan(etagTopic.version);
  expect(etagUpdatedTopic.description).toContain('GET-ETag unverändert');
  expectTopicEtag(etagMutation.response, etagUpdatedTopic.version);
  const token = await ownerApi.createTechnicalToken({
    label: `A39 Mockup-Agent ${randomUUID().slice(0, 8)}`,
    projectIds: [project.id],
    capabilities: ['topics.read', 'topics.write'],
  });
  const client = await createAgentSimulator(baseURL, token.token);
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/0XcAAAAASUVORK5CYII=';
  const firstCaption = 'A39 Erstes Mockup der Morgenausgabe';

  try {
    const tools = await client.agent.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(['topic_artifact_upload', 'topic_artifact_get']));
    expect(tools.map((tool) => tool.name)).not.toContain('topic_artifact_review');

    const beforeInvalidUpload = await getTopic(ownerApi, topic.id);
    const svgUpload = await client.agent.callRaw('topic_artifact_upload', {
      topic_id: topic.id,
      node_id: node.id,
      kind: 'image',
      caption: 'Nicht zugelassenes SVG',
      mime_type: 'image/svg+xml',
      data_base64: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64'),
      client_request_id: randomUUID(),
      expected_version: beforeInvalidUpload.version,
    });
    expectMcpFailure(svgUpload);
    const mismatch = await client.agent.callRaw('topic_artifact_upload', {
      topic_id: topic.id,
      node_id: node.id,
      kind: 'image',
      caption: 'MIME-Mismatch',
      mime_type: 'image/jpeg',
      data_base64: png,
      client_request_id: randomUUID(),
      expected_version: beforeInvalidUpload.version,
    });
    expectMcpFailure(mismatch);
    const oversized = await client.agent.callRaw('topic_artifact_upload', {
      topic_id: topic.id,
      node_id: node.id,
      kind: 'image',
      caption: 'Zu großes Bild',
      mime_type: 'image/png',
      data_base64: Buffer.alloc(4 * 1024 * 1024 + 1).toString('base64'),
      client_request_id: randomUUID(),
      expected_version: beforeInvalidUpload.version,
    });
    expect(oversized.response.status(), JSON.stringify(oversized.data)).toBe(413);
    expect(await getTopic(ownerApi, topic.id)).toMatchObject({ version: beforeInvalidUpload.version, artifacts: [] });

    const firstUpload = await client.agent.call('topic_artifact_upload', {
      topic_id: topic.id,
      node_id: node.id,
      kind: 'image',
      caption: firstCaption,
      mime_type: 'image/png',
      data_base64: png,
      client_request_id: randomUUID(),
      expected_version: beforeInvalidUpload.version,
    });
    expect(firstUpload.isError, JSON.stringify(firstUpload.structuredContent)).toBe(false);
    const firstArtifact = firstUpload.structuredContent.artifact ?? firstUpload.structuredContent;
    expect(firstArtifact).toMatchObject({
      topic_id: topic.id,
      node_id: node.id,
      kind: 'image',
      caption: firstCaption,
      mime_type: 'image/png',
      sha256: expect.any(String),
      review: { state: 'pending', content_version: 1 },
    });
    expect(firstArtifact).not.toHaveProperty('data_base64');
    const afterFirstUpload = await getTopic(ownerApi, topic.id);
    expect(afterFirstUpload.version).toBeGreaterThan(beforeInvalidUpload.version);
    expect(afterFirstUpload.artifacts.map((artifact) => artifact.id)).toContain(firstArtifact.id);

    const firstRead = await client.agent.call('topic_artifact_get', { topic_id: topic.id, artifact_id: firstArtifact.id });
    expect(firstRead.isError, JSON.stringify(firstRead.structuredContent)).toBe(false);
    expect(firstRead.structuredContent).toMatchObject({ id: firstArtifact.id, mime_type: 'image/png', sha256: firstArtifact.sha256 });
    const mcpImage = firstRead.content.find((item) => item.type === 'image');
    expect(mcpImage).toMatchObject({ type: 'image', mimeType: 'image/png', data: png });
    const httpRead = await ownerApi.get(`/topics/${topic.id}/artifacts/${firstArtifact.id}`);
    expect(httpRead.response.status(), JSON.stringify(httpRead.data)).toBe(200);
    expect(httpRead.data).toMatchObject({ artifact: { id: firstArtifact.id, sha256: firstArtifact.sha256 }, data_base64: png });

    await ownerPage.goto(`/#/topics/${topic.id}`);
    await expect(ownerPage.getByRole('heading', { name: topic.title })).toBeVisible();
    await ownerPage.getByRole('button', { name: 'Bilder', exact: true }).click();
    await expect(ownerPage.getByRole('img', { name: firstCaption })).toBeVisible();
    await ownerPage.getByRole('button', { name: 'Bild prüfen', exact: true }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Bild prüfen' })).toBeVisible();
    await ownerPage.getByRole('button', { name: 'Entscheidung speichern', exact: true }).click();
    await expect(ownerPage.getByText('Bild freigegeben', { exact: true })).toBeVisible();

    const afterReview = await getTopic(ownerApi, topic.id);
    const reviewedFirst = afterReview.artifacts.find((artifact) => artifact.id === firstArtifact.id);
    expect(reviewedFirst.review).toMatchObject({ state: 'approved', content_version: 1, reviewed_by: { kind: 'owner' } });
    const sameVersion = afterReview.version;
    const secondBytes = Buffer.concat([Buffer.from(png, 'base64'), Buffer.from('A39-new-revision')]);
    const secondBase64 = secondBytes.toString('base64');
    const secondUpload = await ownerApi.post(`/topics/${topic.id}/artifacts`, {
      node_id: node.id,
      kind: 'image',
      caption: 'A39 Überarbeitetes Mockup',
      mime_type: 'image/png',
      data_base64: secondBase64,
    }, { version: sameVersion });
    expect(secondUpload.response.status(), JSON.stringify(secondUpload.data)).toBe(201);
    const secondArtifact = secondUpload.data.artifact;
    const secondEtag = secondUpload.response.headers()['etag'];
    const secondEtagVersion = /^"(\d+)(?:-(?:gzip|zstd))?"$/.exec(secondEtag)?.[1];
    expect(secondEtagVersion).toBeTruthy();
    const afterSecondUpload = await getTopic(ownerApi, topic.id);
    expect(afterSecondUpload.version).toBeGreaterThan(sameVersion);
    expect(secondEtagVersion).toBe(String(afterSecondUpload.version));
    expect(secondArtifact.id).not.toBe(firstArtifact.id);
    expect(secondArtifact.sha256).not.toBe(firstArtifact.sha256);
    expect(secondArtifact.review.state).toBe('pending');
    expect(secondArtifact.review.content_version).toBe(1);

    const staleReview = await ownerApi.post(`/topics/${topic.id}/artifacts/${secondArtifact.id}/review`, {
      decision: 'approved',
      content_version: 1,
      reason: 'Dieser Stand wurde mit einer veralteten Themenversion geprüft.',
    }, { version: sameVersion });
    expect(staleReview.response.status(), JSON.stringify(staleReview.data)).toBe(412);
    const afterConflict = await getTopic(ownerApi, topic.id);
    expect(afterConflict.artifacts.find((artifact) => artifact.id === secondArtifact.id).review.state).toBe('pending');
    expect(afterConflict.artifacts.find((artifact) => artifact.id === firstArtifact.id).review.state).toBe('approved');

    const rejected = await ownerApi.post(`/topics/${topic.id}/artifacts/${secondArtifact.id}/review`, {
      decision: 'rejected',
      content_version: 1,
      reason: 'Die Bildunterschrift muss den Quellenzeitpunkt benennen.',
    }, { version: afterConflict.version });
    expect(rejected.response.status(), JSON.stringify(rejected.data)).toBe(200);
    expect(rejected.data.artifact.review).toMatchObject({
      state: 'rejected',
      content_version: 1,
      reason: 'Die Bildunterschrift muss den Quellenzeitpunkt benennen.',
    });
    const afterReject = await getTopic(ownerApi, topic.id);
    expectTopicEtag(rejected.response, afterReject.version);

    const oldImage = await client.agent.call('topic_artifact_get', { topic_id: topic.id, artifact_id: firstArtifact.id });
    expect(oldImage.isError).toBe(false);
    expect(oldImage.content.find((item) => item.type === 'image').data).toBe(png);
    const history = await ownerApi.get(`/history?resource_type=topic_artifact&resource_id=${firstArtifact.id}&limit=100`);
    expect(history.response.status(), JSON.stringify(history.data)).toBe(200);
    const artifactRevisions = history.data.items.filter((revision) => revision.resource.id === firstArtifact.id);
    expect(artifactRevisions.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(artifactRevisions)).not.toContain('data_base64');
    expect(JSON.stringify(artifactRevisions)).not.toContain(png);
    const afterSecondDecision = await getTopic(ownerApi, topic.id);
    expect(afterSecondDecision.artifacts.map((artifact) => artifact.id)).toEqual(expect.arrayContaining([firstArtifact.id, secondArtifact.id]));

    const closedTopic = await updateNodeAsOwner(ownerApi, topic.id, afterSecondDecision.plan.nodes[0], { progress: 'done' });
    expect(closedTopic.state).toBe('done');
    const closedUpload = await client.agent.callRaw('topic_artifact_upload', {
      topic_id: topic.id,
      kind: 'image',
      caption: 'Abgeschlossene Themen können nicht geändert werden',
      mime_type: 'image/png',
      data_base64: png,
      client_request_id: randomUUID(),
      expected_version: closedTopic.version,
    });
    expectMcpFailure(closedUpload);
    expect(await getTopic(ownerApi, topic.id)).toMatchObject({ version: closedTopic.version, state: 'done' });

    recordEvidence(
      'A39: Agentenbilder sind signaturgeprüft, größenbegrenzt, im MCP und HTTP abrufbar und bleiben in redigierter Versionsgeschichte referenziert. Owner-Entscheidungen gelten pro unveränderlicher Bildfassung; geschlossene Themen bleiben schreibgeschützt.',
      `Der MCP-Agent lud Bild ${firstArtifact.id} an Meilenstein ${node.id}; MCP lieferte native ImageContent mit PNG-Daten und HTTP lieferte dieselben Bytes. Chromium zeigte Vorschau und Owner-Freigabe. SVG, falsche MIME-Angabe und 4-MiB-Überschreitung wurden abgewiesen ohne Topic-Version oder Artefaktliste zu ändern. Eine zweite Bildfassung ${secondArtifact.id} erhielt eigenen Hash und ausstehende Prüfung. Ein Review mit der alten If-Match-Version erhielt 412 und änderte keine Entscheidung; danach wurde die neue Fassung abgelehnt, während der alte Stand freigegeben blieb und abrufbar blieb. Artefakt-Historie zeigte mindestens Upload und Review, enthielt aber keine Bildbytes. Ein Upload auf das abgeschlossene Thema wurde abgewiesen und die Topic-Version blieb ${closedTopic.version}.`,
    );
  } finally {
    await client.close();
  }
});

test('E33/A40 switching a topic type cannot discard an authored analysis section', async ({ ownerApi, ownerPage, baseURL }) => {
  test.info().annotations.push({ type: 'acceptance', description: 'A40' });
  test.info().annotations.push({ type: 'scenario', description: 'E33' });

  const project = await ownerApi.createProject({ name: 'A40 Ausarbeitung erhalten' });
  const typeAResult = await ownerApi.post('/topic-types', {
    slug: `a40-quellen-${randomUUID().slice(0, 6)}`,
    name: 'A40 Quellenanalyse',
    description: 'Ausarbeitung mit überprüfbarem Quellenkontext.',
    default_instructions: 'Nutze genaue Referenzen.',
    is_active: true,
    sections: [{ key: 'sources', label: 'Quellenlage', required: true, instructions: 'Nenne Fundstellen und Stand.', artifact_kinds: [], position: 0 }],
  });
  expect(typeAResult.response.status(), JSON.stringify(typeAResult.data)).toBe(201);
  const typeBResult = await ownerApi.post('/topic-types', {
    slug: `a40-layout-${randomUUID().slice(0, 6)}`,
    name: 'A40 Layoutentwurf',
    description: 'Ausarbeitung mit einem Bildentwurf.',
    default_instructions: 'Beschreibe den Entwurf.',
    is_active: true,
    sections: [{ key: 'layout', label: 'Layout', required: true, instructions: 'Beschreibe das Layout.', artifact_kinds: ['image'], position: 0 }],
  });
  expect(typeBResult.response.status(), JSON.stringify(typeBResult.data)).toBe(201);
  const typeA = typeAResult.data;
  const typeB = typeBResult.data;
  const topic = await createTopic(ownerApi, {
    title: 'A40 Quellenstand nicht verlieren',
    project_id: project.id,
    topic_type_id: typeA.id,
  });
  const token = await ownerApi.createTechnicalToken({
    label: `A40 Recherche-Agent ${randomUUID().slice(0, 8)}`,
    projectIds: [project.id],
    capabilities: ['topics.read', 'topics.write'],
  });
  const client = await createAgentSimulator(baseURL, token.token);

  try {
    const analysisText = 'Die Ausgabe wird aus docs/editorial-sources.md gespeist; zuletzt geprüft am 2026-11-30.';
    const analyzed = await client.agent.call('topics_update', {
      topic_id: topic.id,
      analysis: { sources: analysisText },
      client_request_id: randomUUID(),
      expected_version: topic.version,
    });
    expect(analyzed.isError, JSON.stringify(analyzed.structuredContent)).toBe(false);
    const analyzedTopic = unwrapTopic(analyzed.structuredContent);
    expect(analyzedTopic.analysis.sources).toBe(analysisText);

    const switched = await ownerApi.patch(`/topics/${topic.id}`, { topic_type_id: typeB.id }, { version: analyzedTopic.version });
    expect(switched.response.status(), JSON.stringify(switched.data)).toBe(409);
    expect(switched.data.problem_code ?? switched.data.code).toBe('topic_type_change_would_lose_analysis');
    expect(switched.data.analysis_sections_at_risk).toContain('sources');

    const unchanged = await getTopic(ownerApi, topic.id);
    expect(unchanged).toMatchObject({
      topic_type_id: typeA.id,
      analysis: { sources: analysisText },
    });
    await ownerPage.goto(`/#/topics/${topic.id}`);
    await ownerPage.getByRole('button', { name: 'Ausarbeitung', exact: true }).click();
    await expect(ownerPage.getByRole('heading', { name: 'Quellenlage' })).toBeVisible();
    await expect(ownerPage.getByText(analysisText, { exact: true })).toBeVisible();
    await expect(ownerPage.getByText('Layoutentwurf', { exact: true })).toHaveCount(0);

    recordEvidence(
      'A40: Ein Themenartwechsel darf bereits ausgearbeitete Analyse nicht verwerfen. Wenn ein gefüllter Abschnitt in der Zielart fehlt, lehnt Falkenwarte den Wechsel mit 409 ab und nennt die gefährdeten Schlüssel.',
      `Der Agent schrieb „${analysisText}“ über topics_update in den Abschnitt sources. Der Owner-Wechsel zu Themenart ${typeB.id} erhielt 409 topic_type_change_would_lose_analysis mit analysis_sections_at_risk=[sources]. Danach lieferten GET /topics und Chromium weiter Themenart ${typeA.id} und exakt denselben Analyseabschnitt; die Layoutkonfiguration wurde nicht übernommen.`,
    );
  } finally {
    await client.close();
  }
});

test('E31/A38 a manually dispatched branch includes all depths and allows ready work in dependency order', async ({
  ownerApi, ownerPage, baseURL, qaMocks,
}) => {
  test.setTimeout(90_000);
  const { project, profile } = await configureTopicT3(ownerApi, ownerPage, baseURL, qaMocks, 'Zweigübergabe');
  const root = await createTopic(ownerApi, { project_id: project.id, title: 'Rubrik veröffentlichen' });
  const outside = await createTopic(ownerApi, { project_id: project.id, title: 'Quellenfreigabe' });
  let detail = await addNodeAsOwner(ownerApi, root.id, { title: 'Illustration wählen' });
  const first = detail.plan.nodes[0];
  detail = await addNodeAsOwner(ownerApi, root.id, { title: 'Seite ausgeben' });
  const page = detail.plan.nodes.find((node) => node.title === 'Seite ausgeben');
  detail = await addNodeAsOwner(ownerApi, root.id, {
    parent_id: page.id, title: 'Druck prüfen', depends_on: [first.id, outside.id],
  });
  const last = detail.plan.nodes.find((node) => node.title === 'Druck prüfen');

  const approved = await ownerApi.approveTask(detail);
  const denied = await ownerApi.startTask(approved, profile.id);
  expect(denied.response.status()).toBe(409);
  expect(denied.data).toMatchObject({ code: 'task_blocked', blocked_by: [outside.id] });
  expect((await qaMocks.t3Journal()).accepted_launches).toEqual([]);

  await updateNodeAsOwner(ownerApi, outside.id, outside.plan.self, { progress: 'done' });
  await qaMocks.setT3Scenario('run_pending');
  const started = await ownerApi.startTask(await ownerApi.getTask(root.id), profile.id);
  expect(started.response.status(), JSON.stringify(started.data)).toBe(202);
  const run = await readUntil(ownerApi, '/runs/' + started.data.run_id,
    (current) => current.state === 'running', 'T3 übernimmt den freigegebenen Zweig.');
  expect(run.snapshot.scope_nodes.map((node) => node.id)).toEqual([root.id, first.id, page.id, last.id]);
  expect(run.snapshot.scope_nodes.at(-1)).toMatchObject({
    depends_on: [first.id, outside.id], blocked_by: [first.id],
  });
  const journal = await qaMocks.t3Journal();
  expect(journal.accepted_launches).toHaveLength(1);
  expect(journal.accepted_launches[0].payload.message).toContain(last.title);
  expect(journal.accepted_launches[0].payload.message).toContain(first.id);
  recordEvidence(
    'Eine offene externe Voraussetzung sperrt den ganzen Auftrag. Die interne Reihenfolge bleibt Teil der Übergabe.',
    'Erst nach Abschluss der externen Vorbereitung nahm T3 genau einen Auftrag an. Der Snapshot hielt Wurzel, beide Kinder und Enkel samt deren konkreten Voraussetzungen fest.',
    { t3: journal },
  );
});
