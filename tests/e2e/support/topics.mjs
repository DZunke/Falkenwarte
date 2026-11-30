import { randomUUID } from 'node:crypto';
import { authorizeT3InBrowser, expect } from './fixtures.mjs';

export function unwrapTopic(data) {
  return data?.topic ?? data;
}

export function expectMcpFailure(result) {
  expect(result.response.status()).toBe(200);
  expect(result.data?.error || result.data?.result?.isError, JSON.stringify(result.data)).toBeTruthy();
}

export function expectTopicEtag(response, version) {
  const etag = response.headers()['etag'] ?? '';
  const match = /^"([1-9][0-9]*)(?:-(?:gzip|zstd))?"$/.exec(etag);
  expect(match?.[1], `Unexpected strong entity tag: ${etag}`).toBe(String(version));
}

export async function createTopic(ownerApi, values = {}) {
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

export async function getTopic(ownerApi, topicId) {
  const result = await ownerApi.get(`/topics/${topicId}`);
  expect(result.response.status(), JSON.stringify(result.data)).toBe(200);
  return unwrapTopic(result.data);
}

export async function addNodeAsAgent(ownerApi, agent, topicId, values) {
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

export async function addNodeAsOwner(ownerApi, topicId, values) {
  const topic = await getTopic(ownerApi, topicId);
  const result = await ownerApi.post(`/topics/${topicId}/plan/nodes`, values, { version: topic.version });
  expect(result.response.status(), JSON.stringify(result.data)).toBe(201);
  return unwrapTopic(result.data);
}

export async function updateNodeAsOwner(ownerApi, topicId, node, values) {
  const topic = await getTopic(ownerApi, topicId);
  const result = await ownerApi.patch(`/topics/${topicId}/plan/nodes/${node.id}`, {
    ...values,
    expected_content_version: node.content_version,
  }, { version: topic.version });
  expect(result.response.status(), JSON.stringify(result.data)).toBe(200);
  return unwrapTopic(result.data);
}

export async function approveNode(ownerApi, topicId, nodeId) {
  const topic = await getTopic(ownerApi, topicId);
  const result = await ownerApi.post(`/topics/${topicId}/plan/approve`, { node_id: nodeId }, { version: topic.version });
  expect(result.response.status(), JSON.stringify(result.data)).toBe(200);
  return unwrapTopic(result.data);
}

export async function configureTopicT3(ownerApi, ownerPage, baseURL, qaMocks, suffix) {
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

export async function readUntil(ownerApi, route, matches, description, timeout = 45_000) {
  let current;
  await expect.poll(async () => {
    const result = await ownerApi.get(route);
    if (result.response.status() !== 200) return false;
    current = result.data;
    return matches(current);
  }, { timeout, message: description }).toBe(true);
  return current;
}
