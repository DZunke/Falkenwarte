import { randomUUID } from 'node:crypto';
import { authorizeT3InBrowser, createAgentSimulator, expect, recordEvidence, test } from '../support/fixtures.mjs';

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

async function configureT3(ownerApi, ownerPage, baseURL, qaMocks, name = 'T3 E2E') {
  const uniqueName = `${name} ${randomUUID().slice(0, 6)}`;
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
  await readUntil(ownerApi, `/connections/${connection.id}`, (item) => item.auth_status === 'valid', 'Browser-OAuth muss T3 autorisieren.');
  await ownerPage.locator('main').getByRole('button', { name: new RegExp(uniqueName) }).click();
  await ownerPage.getByRole('button', { name: 'Verbindung testen' }).click();
  await expect.poll(async () => {
    const check = await ownerApi.get(`/connections/${connection.id}/check`);
    return check.response.status() === 200
      ? [check.data.network, check.data.authentication, check.data.mcp_handshake, check.data.capabilities].join(':')
      : null;
  }, { timeout: 45_000, message: 'MCP-Handshake und T3-Fähigkeiten müssen erfolgreich sein.' }).toBe('ok:ok:ok:ok');
  const readyConnection = await readUntil(ownerApi, `/connections/${connection.id}`, (item) => item.health === 'ready' && item.auth_status === 'valid', 'Die T3-Verbindung muss als bereit erscheinen.');

  await ownerPage.getByRole('button', { name: 'Projekte laden' }).click();
  await expect(ownerPage.getByText('QA T3 Project', { exact: true })).toBeVisible();

  const binding = await ownerApi.put(`/projects/${project.id}/binding`, {
    connection_id: connection.id,
    external_project_id: 'qa-t3-project-1',
    max_active_runs: 1,
  }, { version: project.version });
  expect(binding.response.status(), JSON.stringify(binding.data)).toBe(200);

  return { project, connection: readyConnection, binding: binding.data };
}

async function authorizeAndCheckT3Connection(ownerApi, ownerPage, baseURL, qaMocks, { name, canonicalUrl, token }) {
  const created = await ownerApi.post('/connections', {
    name,
    bridge_id: 't3.mcp.v0_1_10',
    canonical_url: canonicalUrl,
  });
  expect(created.response.status(), JSON.stringify(created.data)).toBe(201);

  await qaMocks.setT3OAuthToken(token);
  await ownerPage.goto('/#/agents');
  await ownerPage.locator('main').getByRole('button', { name: new RegExp(name) }).click();
  await authorizeT3InBrowser(ownerPage, baseURL, canonicalUrl);
  const authorized = await readUntil(ownerApi, `/connections/${created.data.id}`, (item) => item.auth_status === 'valid', 'Die zusätzliche T3-Verbindung muss separat autorisiert sein.');

  await ownerPage.locator('main').getByRole('button', { name: new RegExp(name) }).click();
  await ownerPage.getByRole('button', { name: 'Verbindung testen' }).click();
  await expect.poll(async () => {
    const check = await ownerApi.get(`/connections/${created.data.id}/check`);
    return check.response.status() === 200
      ? [check.data.network, check.data.authentication, check.data.mcp_handshake, check.data.capabilities].join(':')
      : null;
  }, { timeout: 45_000, message: 'Die zusätzliche T3-Verbindung muss ihren eigenen MCP-Endpunkt erreichen.' }).toBe('ok:ok:ok:ok');

  return { ...authorized, id: created.data.id };
}

async function createProfile(ownerApi, ownerPage, baseURL, project, connection, suffix = 'QA', executionTarget = { mode: 't3_project_default' }) {
  const name = `T3 Rolle ${suffix}`;
  const result = await ownerApi.post('/agent-profiles', {
    name,
    icon_key: 'bot',
    role: 'Implementierung',
    connection_id: connection.id,
    allowed_project_ids: [project.id],
    max_parallel_runs: 1,
    prompt_template: 'Berichte Beobachtungen über den Falkenwarte-MCP-Server.',
    enabled: true,
    execution_target: executionTarget,
  });
  expect(result.response.status(), JSON.stringify(result.data)).toBe(201);
  const profile = result.data;
  await ownerPage.goto('/#/roles');
  await expect(ownerPage.getByRole('heading', { name: 'Agentrollen' })).toBeVisible();
  await expect(ownerPage.getByText(name, { exact: true })).toBeVisible();
  const profileCard = ownerPage.getByRole('article').filter({ hasText: name });
  await expect(profileCard.getByText(executionTarget.mode === 't3_project_default' ? 'T3-Projektstandard' : `Referenzthread ${executionTarget.reference_thread_id}`, { exact: true })).toBeVisible();
  return profile;
}

async function createProfileRecord(ownerApi, project, connection, name, executionTarget) {
  const result = await ownerApi.post('/agent-profiles', {
    name,
    icon_key: 'bot',
    role: 'Implementierung',
    connection_id: connection.id,
    allowed_project_ids: [project.id],
    max_parallel_runs: 1,
    prompt_template: 'Berichte Beobachtungen über den Falkenwarte-MCP-Server.',
    enabled: true,
    execution_target: executionTarget,
  });
  expect(result.response.status(), JSON.stringify(result.data)).toBe(201);
  return result.data;
}

async function createReportingAgent(ownerApi, project, baseURL) {
  const token = await ownerApi.createTechnicalToken({
    label: `T3 Report ${randomUUID().slice(0, 8)}`,
    projectIds: [project.id],
    capabilities: ['runs.report'],
  });
  const simulator = await createAgentSimulator(baseURL, token.token);
  return { token, ...simulator };
}

async function createReadyTask(ownerApi, projectId, title) {
  await ownerApi.ensureDefaultBoard(projectId);
  const statuses = await ownerApi.get(`/projects/${projectId}/statuses`);
  expect(statuses.response.status(), JSON.stringify(statuses.data)).toBe(200);
  const ready = statuses.data.items.find((status) => status.category === 'ready');
  expect(ready, 'A task intended for T3 must start in a runnable ready status.').toBeTruthy();
  return ownerApi.createTask(projectId, { title, status_id: ready.id });
}

function reportArguments(run, task, reportId = randomUUID()) {
  return {
    run_id: run.id,
    report_id: reportId,
    attempt_no: run.attempt_no,
    task_revision: task.version,
    outcome: 'reported_success',
    summary: 'Der T3-Agent meldet den eingefrorenen Auftrag abgeschlossen.',
    artifacts: [{ kind: 'note', label: 'Agentmeldung', text: 'Vom Agenten gemeldeter Ergebnisstand; keine unabhängige Codeprüfung.' }],
    client_request_id: randomUUID(),
    expected_version: run.version,
  };
}

async function reportThroughMcp(agent, run, task, ownerApi = null) {
  const args = reportArguments(run, task);
  let result;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (ownerApi) {
      const latest = await ownerApi.get(`/runs/${run.id}`);
      expect(latest.response.status(), JSON.stringify(latest.data)).toBe(200);
      args.expected_version = latest.data.version;
    }
    result = await agent.call('runs_report_result', args);
    if (!result.isError || result.structuredContent?.status !== 412 || !ownerApi) break;
  }
  expect(result.isError, JSON.stringify(result.structuredContent)).toBe(false);
  return result.structuredContent;
}

async function requestRun(ownerApi, task, profile) {
  const result = await ownerApi.post(`/tasks/${task.id}/runs`, {
    agent_profile_id: profile.id,
    task_revision: task.version,
  }, { version: task.version });
  expect(result.response.status(), JSON.stringify(result.data)).toBe(202);
  return result.data.run_id ?? result.data.resource?.id;
}

async function prepareOwnerStartedTask(ownerApi, ownerPage, baseURL, qaMocks, suffix) {
  const { project, connection } = await configureT3(ownerApi, ownerPage, baseURL, qaMocks, suffix);
  const profile = await createProfile(ownerApi, ownerPage, baseURL, project, connection, `${suffix} Rolle`);
  const board = await ownerApi.ensureDefaultBoard(project.id);
  const taskResult = await createReadyTask(ownerApi, project.id, `${suffix} Auftrag`);
  const currentTask = await ownerApi.get(`/tasks/${taskResult.id}`);
  expect(currentTask.response.status(), JSON.stringify(currentTask.data)).toBe(200);
  const assigned = await ownerApi.post(`/tasks/${taskResult.id}/assignment`, {
    agent_profile_id: profile.id,
    requested_role: null,
  }, { version: currentTask.data.version });
  expect(assigned.response.status(), JSON.stringify(assigned.data)).toBe(200);
  const task = await readUntil(ownerApi, `/tasks/${taskResult.id}`, (item) => item.agent_profile_id === profile.id);
  const runsBeforeStart = await ownerApi.get(`/runs?task_id=${task.id}`);
  expect(runsBeforeStart.response.status(), JSON.stringify(runsBeforeStart.data)).toBe(200);
  expect(runsBeforeStart.data.items).toEqual([]);
  expect((await qaMocks.t3Journal()).accepted_launches).toEqual([]);

  await ownerPage.goto(`/#/project/${project.id}/board`);
  await ownerPage.getByRole('button', { name: board.name, exact: true }).click();
  await ownerPage.getByText(task.title, { exact: true }).click();
  await expect(ownerPage.getByRole('heading', { name: task.title })).toBeVisible();
  await ownerPage.getByRole('tab', { name: 'Ausführung' }).click();
  const executionPanel = ownerPage.getByRole('tabpanel', { name: 'Ausführung' });
  await expect(executionPanel.getByRole('combobox', { name: 'Agentrolle' })).toContainText(profile.name);
  const startResponsePromise = ownerPage.waitForResponse((response) => response.request().method() === 'POST'
    && new URL(response.url()).pathname === `${ownerApi.apiPrefix}/tasks/${task.id}/runs`);
  await executionPanel.getByRole('button', { name: 'Auftrag starten', exact: true }).click();
  const startResponse = await startResponsePromise;
  expect(startResponse.status()).toBe(202);
  const startBody = await startResponse.json();
  const runId = startBody.run_id ?? startBody.resource?.id;
  expect(runId).toBeTruthy();

  return { project, connection, profile, task, runId, executionPanel };
}

test('A09/A10 T3 OAuth and MCP launch replay preserve one immutable dispatch', async ({ ownerApi, ownerPage, baseURL, qaMocks }) => {
  test.setTimeout(150_000);
  const { project, connection } = await configureT3(ownerApi, ownerPage, baseURL, qaMocks, 'T3 Replay');
  const profile = await createProfile(ownerApi, ownerPage, baseURL, project, connection, 'Replay');
  const taskResult = await createReadyTask(ownerApi, project.id, 'T3 Replay Auftrag');
  const task = (await ownerApi.get(`/tasks/${taskResult.id}`)).data;
  const reporter = await createReportingAgent(ownerApi, project, baseURL);

  try {
    await qaMocks.setT3Scenario('lost_reply_after_accept');
    const runId = await requestRun(ownerApi, task, profile);
    const dispatched = await readUntil(ownerApi, `/runs/${runId}`, (run) => run.state === 'verifying', 'Der verlorene Launch-Reply muss mit dem gespeicherten Key abgeglichen werden.');
    const t3 = await qaMocks.t3Journal();
    expect(t3.unexpected).toEqual([]);
    expect(t3.accepted_launches).toHaveLength(1);
    expect(t3.accepted_launches[0].namespace).toBe('oauth-client-A');
    expect(t3.accepted_launches[0].replays).toBeGreaterThanOrEqual(1);
    expect(new Set(t3.journal.filter((entry) => entry.tool === 't3_thread_launch').map((entry) => entry.launch_payload_hash)).size).toBe(1);
    expect(t3.journal.some((entry) => entry.method === 'initialize' && entry.protocol_version === '2025-06-18')).toBe(true);
    expect(dispatched.attempts[0].external_thread_id).toBe(t3.accepted_launches[0].response.threadId);

    await reportThroughMcp(reporter.agent, dispatched, task, ownerApi);
    const completed = await readUntil(ownerApi, `/runs/${runId}`, (run) => run.state === 'succeeded', 'T3-Endzustand und Agentmeldung müssen den Auftrag abschließen.');
    expect(completed.report_ids).toHaveLength(1);
    expect(completed.attempts[0].external_thread_id).toBe(dispatched.attempts[0].external_thread_id);
    recordEvidence(
      'A09/A10: Browser-OAuth, MCP-Protokoll, T3-Projektauflösung und ein Launch mit verlorener Antwort.',
      `OAuth-Epoch ${connection.auth_epoch}; der echte MCP-Adapter handelte 2025-06-18 aus, T3 lieferte denselben gespeicherten Thread für den Key-Replay, Payloadhash blieb stabil, Agentmeldung und externer Endzustand führten Run ${runId} zu succeeded.`,
      { t3 },
    );
  } finally {
    await reporter.close();
  }
});

test('A11/A30 early agent report and new OAuth namespace do not create a second launch', async ({ ownerApi, ownerPage, baseURL, qaMocks }) => {
  test.setTimeout(150_000);
  const { project, connection } = await configureT3(ownerApi, ownerPage, baseURL, qaMocks, 'T3 Übergabe');
  const alternateConnection = await authorizeAndCheckT3Connection(ownerApi, ownerPage, baseURL, qaMocks, {
    name: `T3 Zweitziel ${randomUUID().slice(0, 6)}`,
    canonicalUrl: qaMocks.t3AlternateURL,
    token: 'qa-t3-token-B',
  });
  const connectionJournal = await qaMocks.t3Journal();
  expect(connectionJournal.journal.some((entry) => entry.mock_origin === new URL(qaMocks.t3URL).origin && entry.path === '/mcp' && entry.method === 'initialize' && entry.auth_namespace === 'oauth-client-A')).toBe(true);
  expect(connectionJournal.journal.some((entry) => entry.mock_origin === new URL(qaMocks.t3AlternateURL).origin && entry.path === '/mcp' && entry.method === 'initialize' && entry.auth_namespace === 'oauth-client-B')).toBe(true);
  expect(connectionJournal.journal.some((entry) => entry.mock_origin === new URL(qaMocks.t3AlternateURL).origin && entry.path === '/mcp' && entry.method === 'tools/list' && entry.auth_namespace === 'oauth-client-B')).toBe(true);
  const profile = await createProfile(ownerApi, ownerPage, baseURL, project, connection, 'Übergabe');
  const taskResult = await createReadyTask(ownerApi, project.id, 'Frühe Agentmeldung');
  const task = (await ownerApi.get(`/tasks/${taskResult.id}`)).data;
  const reporter = await createReportingAgent(ownerApi, project, baseURL);
  let runId;

  try {
    await qaMocks.setT3Scenario('delayed_launch_reply');
    runId = await requestRun(ownerApi, task, profile);
    await expect.poll(async () => {
      const journal = await qaMocks.t3Journal();
      return journal.journal.some((entry) => entry.tool === 't3_thread_launch' && entry.outcome === 'success');
    }, { timeout: 30_000, message: 'T3 muss den Launch angenommen und die Antwort an der Testbarriere angehalten haben.' }).toBe(true);
    const dispatching = await readUntil(ownerApi, `/runs/${runId}`, (run) => run.state === 'dispatching');
    expect(dispatching.attempts[0].external_thread_id).toBeNull();
    await reportThroughMcp(reporter.agent, dispatching, task, ownerApi);
    const reportedEarly = await readUntil(ownerApi, `/runs/${runId}`, (run) => run.report_ids?.length === 1, 'Der MCP-Agentbericht muss vor der Launch-Antwort gespeichert werden.');
    expect(reportedEarly.state).toBe('result_reported');

    await qaMocks.setT3OAuthToken('qa-t3-token-B');
    const callback = new URL('/auth/t3/callback', baseURL).toString();
    const freshAuth = await ownerApi.post(`/connections/${connection.id}/oauth/start`, { redirect_uri: callback }, { version: connection.version });
    expect(freshAuth.response.status(), JSON.stringify(freshAuth.data)).toBe(200);
    await ownerPage.goto(freshAuth.data.authorization_url);
    const reauthorized = await readUntil(ownerApi, `/connections/${connection.id}`, (item) => item.auth_epoch === 2 && item.auth_status === 'valid', 'Die frische OAuth-Zustimmung muss eine neue Auth-Epoch speichern.');
    expect(reauthorized.auth_epoch).toBe(2);

    await qaMocks.releaseT3();
    const completed = await readUntil(ownerApi, `/runs/${runId}`, (run) => run.state === 'succeeded', 'Die gespeicherte alte T3-Referenz muss nach der neuen Autorisierung beobachtbar bleiben.');
    expect(completed.report_ids).toHaveLength(1);
    expect(completed.attempts[0].external_thread_id).toBeTruthy();
    const t3 = await qaMocks.t3Journal();
    expect(t3.accepted_launches).toHaveLength(1);
    expect(t3.accepted_launches[0].namespace).toBe('oauth-client-A');
    expect(t3.journal.some((entry) => entry.tool === 't3_thread_read' && entry.auth_namespace === 'oauth-client-B')).toBe(true);
    expect(t3.unexpected).toEqual([]);
    recordEvidence(
      'A11/A30: Eine echte Agentmeldung trifft vor der Launch-Antwort ein; neue OAuth-Session darf keinen zweiten T3-Start erzeugen.',
      `Verbindung ${connection.id} erreichte ${new URL(qaMocks.t3URL).origin}/mcp mit Token-Namespace A; Verbindung ${alternateConnection.id} erreichte ${new URL(qaMocks.t3AlternateURL).origin}/mcp mit Token-Namespace B. Run ${runId} nahm den MCP-Bericht ohne externe Thread-ID an. Nach OAuth-Epoch 2 beobachtete Falkenwarte denselben Thread mit Token-Namespace B; T3 hatte genau einen angenommenen Launch in Namespace A und der Run endete succeeded.`,
      { t3 },
    );
  } finally {
    await qaMocks.releaseT3();
    await reporter.close();
  }
});

test('E09/A34 the owner answers an agent question in the existing T3 run', async ({ ownerApi, ownerPage, baseURL, qaMocks }) => {
  test.setTimeout(180_000);
  test.info().annotations.push({ type: 'acceptance', description: 'A34' });
  test.info().annotations.push({ type: 'scenario', description: 'E09' });
  await qaMocks.setT3Scenario('run_waiting_input');
  const { task, runId, executionPanel } = await prepareOwnerStartedTask(ownerApi, ownerPage, baseURL, qaMocks, 'Rückfrage');

  const waitingRun = await readUntil(ownerApi, `/runs/${runId}`, (run) => run.state === 'waiting_input' && run.pending_input?.kind === 'question', 'T3 muss auf eine beantwortbare Agentenrückfrage warten.');
  expect(waitingRun.pending_input).toMatchObject({
    kind: 'question',
    answerable_via_api: true,
    questions: [expect.objectContaining({
      id: expect.any(String),
      question: expect.any(String),
      options: expect.arrayContaining([expect.objectContaining({ value: expect.any(String), label: expect.any(String) })]),
    })],
  });
  const question = waitingRun.pending_input.questions[0];
  const option = question.options[0];
  await expect(executionPanel.getByRole('heading', { name: 'Rückfrage zu diesem Auftrag' })).toBeVisible();
  await expect(executionPanel.getByText(waitingRun.pending_input.summary, { exact: true })).toBeVisible();
  const answer = executionPanel.getByRole('combobox', { name: question.question });
  await answer.click();
  await ownerPage.getByRole('option', { name: option.label, exact: true }).click();

  const inputResponsePromise = ownerPage.waitForResponse((response) => response.request().method() === 'POST'
    && new URL(response.url()).pathname === `${ownerApi.apiPrefix}/runs/${runId}/input`);
  await executionPanel.getByRole('button', { name: 'Antwort senden', exact: true }).click();
  const inputResponse = await inputResponsePromise;
  expect(inputResponse.status()).toBe(202);
  const resumedRun = await readUntil(ownerApi, `/runs/${runId}`, (run) => run.state === 'verifying'
    && run.pending_input === null && run.latest_input_delivery?.status === 'sent', 'Die Owner-Antwort muss an denselben T3-Thread zugestellt werden.');
  expect(resumedRun.id).toBe(runId);
  expect(resumedRun.attempt_no).toBe(waitingRun.attempt_no);
  expect(resumedRun.attempts[0].external_thread_id).toBe(waitingRun.attempts[0].external_thread_id);
  expect(resumedRun.attempts[0].external_dispatch_run_id).not.toBe(waitingRun.attempts[0].external_dispatch_run_id);
  await expect(executionPanel.getByText('Letzte Nachricht: An T3 übergeben', { exact: true })).toBeVisible();

  const finalRuns = await ownerApi.get(`/runs?task_id=${task.id}`);
  expect(finalRuns.response.status(), JSON.stringify(finalRuns.data)).toBe(200);
  expect(finalRuns.data.items.map((run) => run.id)).toEqual([runId]);
  const t3 = await qaMocks.t3Journal();
  expect(t3.unexpected).toEqual([]);
  expect(t3.accepted_launches).toHaveLength(1);
  expect(t3.accepted_launches[0].response.threadId).toBe(waitingRun.attempts[0].external_thread_id);
  expect(t3.journal.some((entry) => entry.tool === 't3_thread_send' && entry.outcome === 'success')).toBe(true);
  recordEvidence(
    'Der Eigentümer beantwortet eine Agentenrückfrage ausdrücklich in Falkenwarte; derselbe T3-Lauf wird fortgesetzt.',
    `Chromium zeigte Frage und Antwortauswahl. Die Antwort wurde über runs_input angenommen und als zugestellt vermerkt. Ticket ${task.id} behielt denselben Run ${runId}, Versuch ${resumedRun.attempt_no} und T3-Thread; T3 verzeichnete genau einen Launch und eine Nachricht statt eines Folgeauftrags.`,
    { t3 },
  );
});

test('E09/A34 T3 permission prompts stay in T3 and cannot be answered in Falkenwarte', async ({ ownerApi, ownerPage, baseURL, qaMocks }) => {
  test.setTimeout(180_000);
  test.info().annotations.push({ type: 'acceptance', description: 'A34' });
  test.info().annotations.push({ type: 'scenario', description: 'E09' });
  await qaMocks.setT3Scenario('run_permission');
  const { task, runId, executionPanel } = await prepareOwnerStartedTask(ownerApi, ownerPage, baseURL, qaMocks, 'T3-Freigabe');

  const waitingRun = await readUntil(ownerApi, `/runs/${runId}`, (run) => run.state === 'waiting_input' && run.pending_input?.kind === 'permission', 'T3 muss eine eigene Berechtigungsfreigabe melden.');
  expect(waitingRun.pending_input).toMatchObject({ kind: 'permission', answerable_via_api: false, addressed_to: 'owner' });
  expect(waitingRun.pending_input.external_url).toBeTruthy();
  await expect(executionPanel.getByText('Diese Berechtigung musst du in T3 bestätigen. Falkenwarte kann sie nicht stellvertretend erteilen.', { exact: true })).toBeVisible();
  const t3Link = executionPanel.getByRole('link', { name: 'In T3 öffnen' });
  await expect(t3Link).toHaveAttribute('href', waitingRun.pending_input.external_url);
  await expect(executionPanel.getByRole('button', { name: 'Antwort senden', exact: true })).toHaveCount(0);
  await expect(executionPanel.getByRole('textbox', { name: 'Nachricht an den Agenten' })).toHaveCount(0);

  const unchangedRun = await ownerApi.get(`/runs/${runId}`);
  expect(unchangedRun.response.status(), JSON.stringify(unchangedRun.data)).toBe(200);
  expect(unchangedRun.data.latest_input_delivery).toBeNull();
  const finalRuns = await ownerApi.get(`/runs?task_id=${task.id}`);
  expect(finalRuns.response.status(), JSON.stringify(finalRuns.data)).toBe(200);
  expect(finalRuns.data.items.map((run) => run.id)).toEqual([runId]);
  const t3 = await qaMocks.t3Journal();
  expect(t3.unexpected).toEqual([]);
  expect(t3.accepted_launches).toHaveLength(1);
  expect(t3.journal.some((entry) => entry.tool === 't3_thread_send')).toBe(false);
  recordEvidence(
    'T3-Berechtigungsfreigaben bleiben in T3; Falkenwarte bietet keine stellvertretende Antwort an.',
    `Der Auftrag ${runId} zeigte die konkrete T3-Freigabe und den zugehörigen T3-Link, aber keine Antwortsteuerung. Es wurde keine Eingabe zugestellt und kein zweiter Auftrag gestartet.`,
    { t3 },
  );
});

test('A12/E16 the owner can abandon a terminal run that has no current agent report', async ({ ownerApi, ownerPage, baseURL, qaMocks }) => {
  test.setTimeout(180_000);
  test.info().annotations.push({ type: 'acceptance', description: 'A12' });
  test.info().annotations.push({ type: 'scenario', description: 'E16' });
  await qaMocks.setT3Scenario('default');
  const { task, runId, executionPanel } = await prepareOwnerStartedTask(ownerApi, ownerPage, baseURL, qaMocks, 'Bericht fehlt');

  const verifyingRun = await readUntil(ownerApi, `/runs/${runId}`, (run) => run.state === 'verifying' && run.report_ids.length === 0, 'Ein beendeter T3-Lauf ohne Bericht muss in Prüfung bleiben.');
  expect(verifyingRun.attempts[0].remote_status).toBe('completed');
  expect(verifyingRun.attempts[0].ended_at).toBeTruthy();
  await expect(executionPanel.getByText('Für diesen Auftrag liegt noch kein Ergebnisbericht vor.', { exact: true })).toBeVisible();
  await executionPanel.getByLabel('Begründung für Abbruch oder lokales Aufgeben').fill('T3 ist beendet, aber es wurde kein Ergebnisbericht eingereicht.');

  const abandonResponsePromise = ownerPage.waitForResponse((response) => response.request().method() === 'POST'
    && new URL(response.url()).pathname === `${ownerApi.apiPrefix}/runs/${runId}/abandon`);
  await executionPanel.getByRole('button', { name: 'Lokal aufgeben', exact: true }).click();
  const abandonResponse = await abandonResponsePromise;
  expect(abandonResponse.status()).toBe(202);
  const abandonedRun = await readUntil(ownerApi, `/runs/${runId}`, (run) => run.state === 'abandoned');
  expect(abandonedRun.report_ids).toEqual([]);
  expect(abandonedRun.status_reason).toBe('T3 ist beendet, aber es wurde kein Ergebnisbericht eingereicht.');
  const resultArticle = executionPanel.getByRole('article').filter({
    has: ownerPage.getByRole('heading', { name: 'Auftragsergebnis', exact: true }),
  });
  await expect(resultArticle.getByText('Aufgegeben', { exact: true })).toBeVisible();

  const finalRuns = await ownerApi.get(`/runs?task_id=${task.id}`);
  expect(finalRuns.response.status(), JSON.stringify(finalRuns.data)).toBe(200);
  expect(finalRuns.data.items.map((run) => run.id)).toEqual([runId]);
  const t3 = await qaMocks.t3Journal();
  expect(t3.unexpected).toEqual([]);
  expect(t3.accepted_launches).toHaveLength(1);
  recordEvidence(
    'Ein beendeter T3-Lauf ohne Agentenbericht bleibt in Prüfung, bis der Eigentümer ihn begründet aufgibt.',
    `Der Lauf ${runId} blieb nach T3-Abschluss ohne Bericht in verifying. Erst der ausdrückliche Owner-Klick mit Begründung setzte ihn auf abandoned. Falkenwarte listete weiterhin genau diesen einen Lauf; T3 nahm genau einen Launch an und es entstand kein Folgelauf.`,
    { t3 },
  );
});

test('A29 reference threads supply only live T3 routing and block removed or foreign targets', async ({ ownerApi, ownerPage, baseURL, qaMocks }) => {
  test.setTimeout(240_000);
  const { project, connection } = await configureT3(ownerApi, ownerPage, baseURL, qaMocks, 'A29 Referenz');
  const matchingReference = await qaMocks.createExternalT3Activity({ externalProjectId: 'qa-t3-project-1' });
  const validProfile = await createProfile(
    ownerApi,
    ownerPage,
    baseURL,
    project,
    connection,
    'A29 gültig',
    { mode: 't3_reference_thread', reference_thread_id: matchingReference.thread_id },
  );
  const validTaskResult = await createReadyTask(ownerApi, project.id, 'T3-Referenzzuordnung übernehmen');
  const validTask = (await ownerApi.get(`/tasks/${validTaskResult.id}`)).data;
  const validReporter = await createReportingAgent(ownerApi, project, baseURL);

  try {
    const validRunId = await requestRun(ownerApi, validTask, validProfile);
    const validRun = await readUntil(ownerApi, `/runs/${validRunId}`, (run) => ['running', 'verifying'].includes(run.state));
    const journalBeforeReport = await qaMocks.t3Journal();
    expect(journalBeforeReport.accepted_launches).toHaveLength(1);
    expect(journalBeforeReport.accepted_launches[0].payload.modelSelection).toEqual({
      instanceId: 'codex_general',
      model: 'qa-general-model',
    });
    expect(journalBeforeReport.accepted_launches[0].response.modelSelection).toEqual({
      instanceId: 'codex_general',
      model: 'qa-general-model',
    });
    await reportThroughMcp(validReporter.agent, validRun, validTask, ownerApi);
    await readUntil(ownerApi, `/runs/${validRunId}`, (run) => run.state === 'succeeded');

    const foreignProject = await ownerApi.createProject({ name: 'A29 Fremdes T3-Ziel' });
    const foreignBinding = await ownerApi.put(`/projects/${foreignProject.id}/binding`, {
      connection_id: connection.id,
      external_project_id: 'qa-t3-project-1',
      max_active_runs: 1,
    }, { version: foreignProject.version });
    expect(foreignBinding.response.status(), JSON.stringify(foreignBinding.data)).toBe(200);
    const foreignReference = await qaMocks.createExternalT3Activity({ externalProjectId: 'qa-t3-project-foreign' });
    const foreignProfile = await createProfile(
      ownerApi,
      ownerPage,
      baseURL,
      foreignProject,
      connection,
      'A29 fremdes Ziel',
      { mode: 't3_reference_thread', reference_thread_id: foreignReference.thread_id },
    );
    const foreignTaskResult = await createReadyTask(ownerApi, foreignProject.id, 'Fremden T3-Thread blockieren');
    const foreignTask = (await ownerApi.get(`/tasks/${foreignTaskResult.id}`)).data;
    const journalBeforeForeign = await qaMocks.t3Journal();
    const foreignRunId = await requestRun(ownerApi, foreignTask, foreignProfile);
    const foreignRun = await readUntil(ownerApi, `/runs/${foreignRunId}`, (run) => run.state === 'auth_blocked');
    expect(foreignRun.status_reason).toContain('gehört nicht zum gebundenen T3-Projekt');
    expect(foreignRun.snapshot.execution_target.reference_thread_id).toBe(foreignReference.thread_id);

    const removedProject = await ownerApi.createProject({ name: 'A29 Entfernte T3-Auswahl' });
    const removedBinding = await ownerApi.put(`/projects/${removedProject.id}/binding`, {
      connection_id: connection.id,
      external_project_id: 'qa-t3-project-1',
      max_active_runs: 1,
    }, { version: removedProject.version });
    expect(removedBinding.response.status(), JSON.stringify(removedBinding.data)).toBe(200);
    const removedReference = await qaMocks.createExternalT3Activity({ externalProjectId: 'qa-t3-project-1' });
    const removedProfile = await createProfile(
      ownerApi,
      ownerPage,
      baseURL,
      removedProject,
      connection,
      'A29 entfernte Auswahl',
      { mode: 't3_reference_thread', reference_thread_id: removedReference.thread_id },
    );
    const removedTaskResult = await createReadyTask(ownerApi, removedProject.id, 'Entfernte T3-Auswahl blockieren');
    const removedTask = (await ownerApi.get(`/tasks/${removedTaskResult.id}`)).data;
    await qaMocks.setT3Scenario('reference_missing_model');
    const journalBeforeRemoved = await qaMocks.t3Journal();
    const removedRunId = await requestRun(ownerApi, removedTask, removedProfile);
    const removedRun = await readUntil(ownerApi, `/runs/${removedRunId}`, (run) => run.state === 'auth_blocked');
    expect(removedRun.status_reason).toContain('keine belegten Provider- und Modellreferenzen');

    const t3 = await qaMocks.t3Journal();
    expect(t3.unexpected).toEqual([]);
    expect(t3.accepted_launches).toHaveLength(1);
    expect(t3.accepted_launches[0].payload.modelSelection).toEqual({ instanceId: 'codex_general', model: 'qa-general-model' });
    expect(t3.accepted_launches[0].response.modelSelection).toEqual({ instanceId: 'codex_general', model: 'qa-general-model' });
    expect(t3.journal.filter((entry) => entry.tool === 't3_thread_launch')).toHaveLength(1);
    expect(t3.journal.some((entry) => entry.tool === 't3_thread_read' && entry.outcome === 'success')).toBe(true);
    const matchingThreadRead = t3.journal.find((entry) => entry.tool === 't3_thread_read' && entry.outcome === 'success');
    expect(matchingThreadRead.thread_read_result).toMatchObject({
      thread: {
        threadId: matchingReference.thread_id,
        projectId: 'qa-t3-project-1',
        providerInstanceId: 'codex_general',
        model: 'qa-general-model',
      },
      recentRuns: [expect.objectContaining({ providerInstanceId: 'codex_general', model: 'qa-general-model' })],
    });
    expect(journalBeforeForeign.accepted_launches).toHaveLength(1);
    expect(journalBeforeRemoved.accepted_launches).toHaveLength(1);
    recordEvidence(
      'A29: Die Rolle übernimmt ausschließlich aktuell lesbare T3-Routingfelder. Fremde und entfernte Ausführungsziele blockieren mit sichtbarem Owner-Handlungsbedarf und erzeugen keinen Ersatzlaunch.',
      `Gültiger Referenzthread ${matchingReference.thread_id} lieferte provider/model und der neue Launch enthielt genau diese modelSelection. Ein Referenzthread aus ${foreignReference.external_project_id} sowie ein Thread ohne Routingfelder endeten jeweils auth_blocked mit reference_target_invalid; die T3-Annahmezahl blieb bei einem Launch.`,
      { t3 },
    );
  } finally {
    await validReporter.close();
  }
});

test('explicit T3 provider instances dispatch exactly and a disappeared instance never falls back', async ({ ownerApi, ownerPage, baseURL, qaMocks }) => {
  test.setTimeout(240_000);
  const { project, connection } = await configureT3(ownerApi, ownerPage, baseURL, qaMocks, 'Providerinstanzen');
  const generalTarget = { mode: 't3_provider_instance', provider_instance_id: 'codex_general', model: 'qa-general-model' };
  const reviewTarget = {
    mode: 't3_provider_instance',
    provider_instance_id: 'codex_review',
    model: 'qa-review-model',
    reasoning: { option_id: 'reasoningEffort', value: 'high' },
  };
  const generalProfile = await createProfileRecord(ownerApi, project, connection, 'Codex Allgemein', generalTarget);
  const reviewProfile = await createProfileRecord(ownerApi, project, connection, 'Codex Review', reviewTarget);
  const reporter = await createReportingAgent(ownerApi, project, baseURL);

  try {
    const firstT3Journal = await qaMocks.t3Journal();
    const providerInventory = firstT3Journal.journal.find((entry) => entry.tool === 'orchestrator_capabilities' && entry.provider_inventory?.length === 5);
    expect(providerInventory.provider_inventory.map((provider) => provider.providerInstanceId)).toEqual([
      'codex', 'codex_general', 'codex_review', 'codex_disabled', 'qa_uninstalled_agent',
    ]);
    expect(providerInventory.provider_inventory.map((provider) => provider.driverKind)).toEqual(['codex', 'codex', 'codex', 'codex', 'claude-code']);
    expect(providerInventory.provider_inventory.slice(0, 3).every((provider) => provider.canRunChildTask === true && provider.constraints.length === 0)).toBe(true);
    expect(providerInventory.provider_inventory[0].models).toContainEqual({ id: 'qa-codex-model', label: 'QA Codex Model' });
    expect(providerInventory.provider_inventory[1].models).toContainEqual(expect.objectContaining({
      id: 'qa-general-model',
      label: 'QA General Model',
      options: [{ id: 'reasoningEffort', values: ['low', 'medium'], default: 'low' }],
    }));
    expect(providerInventory.provider_inventory[2].models).toContainEqual(expect.objectContaining({
      id: 'qa-review-model',
      label: 'QA Review Model',
      options: [{ id: 'reasoningEffort', values: ['low', 'medium', 'high'], default: 'medium' }],
    }));
    expect(providerInventory.provider_inventory[3]).toMatchObject({
      canRunChildTask: false,
      canRunCrossProviderChildTask: false,
      constraints: ['Provider instance is disabled.'],
      models: [expect.objectContaining({ id: 'qa-disabled-model' })],
    });
    expect(providerInventory.provider_inventory[4]).toMatchObject({
      canRunChildTask: false,
      canRunCrossProviderChildTask: false,
      constraints: ['Provider executable is not installed.'],
      models: [expect.objectContaining({ id: 'qa-uninstalled-model' })],
    });
    expect(firstT3Journal.journal.filter((entry) => entry.tool === 't3_thread_read')).toHaveLength(0);

    for (const [index, { profile, target, title }] of [
      { profile: generalProfile, target: generalTarget, title: 'Auftrag Allgemein' },
      { profile: reviewProfile, target: reviewTarget, title: 'Auftrag Review' },
    ].entries()) {
      const beforeLaunch = await qaMocks.t3Journal();
      const alreadyLaunched = new Set(beforeLaunch.accepted_launches.map((launch) => launch.response.threadId));
      for (const read of beforeLaunch.journal.filter((entry) => entry.tool === 't3_thread_read')) {
        expect(alreadyLaunched.has(read.thread_read_target_thread_id)).toBe(true);
      }
      const taskResult = await createReadyTask(ownerApi, project.id, title);
      const task = (await ownerApi.get(`/tasks/${taskResult.id}`)).data;
      const runId = await requestRun(ownerApi, task, profile);
      const run = await readUntil(ownerApi, `/runs/${runId}`, (current) => current.state === 'verifying');
      const t3 = await qaMocks.t3Journal();
      expect(t3.accepted_launches).toHaveLength(index + 1);
      const launch = t3.accepted_launches[index];
      const expectedModelSelection = {
        instanceId: target.provider_instance_id,
        model: target.model,
        ...(target.reasoning ? { options: [{ id: target.reasoning.option_id, value: target.reasoning.value }] } : {}),
      };
      expect(launch.payload.modelSelection).toEqual(expectedModelSelection);
      expect(launch.response.modelSelection).toEqual(expectedModelSelection);
      expect(run.attempts[0].external_thread_id).toBe(launch.response.threadId);
      const launchedThreadRead = t3.journal.find((entry) => entry.tool === 't3_thread_read'
        && entry.thread_read_target_thread_id === launch.response.threadId
        && entry.outcome === 'success');
      expect(launchedThreadRead?.thread_read_result).toMatchObject({
        thread: {
          threadId: launch.response.threadId,
          providerInstanceId: target.provider_instance_id,
          model: target.model,
        },
        recentRuns: [expect.objectContaining({
          providerInstanceId: target.provider_instance_id,
          model: target.model,
        })],
      });
      const launchedThreadIds = new Set(t3.accepted_launches.map((accepted) => accepted.response.threadId));
      for (const read of t3.journal.filter((entry) => entry.tool === 't3_thread_read')) {
        expect(launchedThreadIds.has(read.thread_read_target_thread_id)).toBe(true);
      }

      await reportThroughMcp(reporter.agent, run, task, ownerApi);
      await readUntil(ownerApi, `/runs/${runId}`, (current) => current.state === 'succeeded');
    }

    await qaMocks.setT3Scenario('reasoning_option_missing');
    const staleReasoningTaskResult = await createReadyTask(ownerApi, project.id, 'Veraltetes Reasoning-Level blockieren');
    const staleReasoningTask = (await ownerApi.get(`/tasks/${staleReasoningTaskResult.id}`)).data;
    const staleReasoningRunId = await requestRun(ownerApi, staleReasoningTask, reviewProfile);
    const staleReasoningRun = await readUntil(ownerApi, `/runs/${staleReasoningRunId}`, (current) => current.state === 'failed');
    expect(staleReasoningRun.status_reason).toBe('Die gewählte Reasoning-Stufe ist für das bestätigte T3-Modell nicht mehr verfügbar. Passe die Agentrolle an und starte einen neuen Auftrag.');
    expect(staleReasoningRun.snapshot.execution_target).toEqual(reviewTarget);
    const afterStaleReasoningDispatch = await qaMocks.t3Journal();
    expect(afterStaleReasoningDispatch.accepted_launches).toHaveLength(2);
    expect(afterStaleReasoningDispatch.journal.filter((entry) => entry.tool === 't3_thread_launch')).toHaveLength(2);
    const staleReasoningCheck = afterStaleReasoningDispatch.journal.filter((entry) => entry.tool === 'orchestrator_capabilities').at(-1);
    expect(staleReasoningCheck.provider_inventory.find((provider) => provider.providerInstanceId === 'codex_review').models)
      .toContainEqual(expect.objectContaining({ id: 'qa-review-model' }));
    expect(staleReasoningCheck.provider_inventory.find((provider) => provider.providerInstanceId === 'codex_review').models
      .find((model) => model.id === 'qa-review-model')).not.toHaveProperty('options');

    const disabledTarget = { mode: 't3_provider_instance', provider_instance_id: 'codex_disabled', model: 'qa-disabled-model' };
    const disabledProfile = await createProfileRecord(ownerApi, project, connection, 'Deaktivierter Codex', disabledTarget);
    const disabledTaskResult = await createReadyTask(ownerApi, project.id, 'Deaktivierte T3-Instanz blockieren');
    const disabledTask = (await ownerApi.get(`/tasks/${disabledTaskResult.id}`)).data;
    const disabledRunId = await requestRun(ownerApi, disabledTask, disabledProfile);
    const disabledRun = await readUntil(ownerApi, `/runs/${disabledRunId}`, (current) => current.state === 'failed');
    expect(disabledRun.status_reason).toContain('Die gewählte T3-Providerinstanz oder das Modell ist in der gebundenen Verbindung nicht mehr verfügbar.');
    expect(disabledRun.snapshot.execution_target).toEqual(disabledTarget);
    const afterDisabledDispatch = await qaMocks.t3Journal();
    expect(afterDisabledDispatch.accepted_launches).toHaveLength(2);
    expect(afterDisabledDispatch.journal.filter((entry) => entry.tool === 't3_thread_launch')).toHaveLength(2);
    const disabledCheck = afterDisabledDispatch.journal.filter((entry) => entry.tool === 'orchestrator_capabilities').at(-1);
    expect(disabledCheck.provider_inventory.find((provider) => provider.providerInstanceId === 'codex_disabled')).toMatchObject({
      canRunChildTask: false,
      constraints: ['Provider instance is disabled.'],
    });

    await qaMocks.setT3Scenario('provider_missing');
    const missingTaskResult = await createReadyTask(ownerApi, project.id, 'Verschwundene Providerinstanz');
    const missingTask = (await ownerApi.get(`/tasks/${missingTaskResult.id}`)).data;
    const missingRunId = await requestRun(ownerApi, missingTask, reviewProfile);
    const blockedRun = await readUntil(ownerApi, `/runs/${missingRunId}`, (current) => current.state === 'failed');
    expect(blockedRun.status_reason).toContain('Die gewählte T3-Providerinstanz oder das Modell ist in der gebundenen Verbindung nicht mehr verfügbar.');
    expect(blockedRun.snapshot.execution_target).toEqual(reviewTarget);

    const t3 = await qaMocks.t3Journal();
    expect(t3.unexpected).toEqual([]);
    expect(t3.accepted_launches).toHaveLength(2);
    expect(t3.journal.filter((entry) => entry.tool === 't3_thread_launch')).toHaveLength(2);
    const launchedThreadIds = new Set(t3.accepted_launches.map((launch) => launch.response.threadId));
    for (const read of t3.journal.filter((entry) => entry.tool === 't3_thread_read')) {
      expect(launchedThreadIds.has(read.thread_read_target_thread_id)).toBe(true);
    }
    const missingProviderCheck = t3.journal.filter((entry) => entry.tool === 'orchestrator_capabilities').at(-1);
    expect(missingProviderCheck.provider_inventory.map((provider) => provider.providerInstanceId)).toEqual([
      'codex', 'codex_general', 'codex_disabled', 'qa_uninstalled_agent',
    ]);
    expect(missingProviderCheck.provider_inventory.find((provider) => provider.providerInstanceId === 'codex_disabled')).toMatchObject({ canRunChildTask: false });
    expect(missingProviderCheck.provider_inventory.find((provider) => provider.providerInstanceId === 'qa_uninstalled_agent')).toMatchObject({ canRunChildTask: false });
    recordEvidence(
      'T3-Starts übernehmen ein explizites, weiterhin verfügbares Reasoning-Level exakt; ein veralteter Wert wird vor dem Launch blockiert.',
      `Codex Allgemein startete mit codex_general/qa-general-model ohne explizites Reasoning-Level. Codex Review startete mit codex_review/qa-review-model und modelSelection.options=[{id: reasoningEffort, value: high}]. Nachdem T3 weiterhin das Review-Modell, aber die Option nicht mehr anbot, endete der Auftrag vor dem T3-Launch mit der konkreten Reasoning-Fehlermeldung; T3 nahm weiterhin exakt zwei Launches an. Eine deaktivierte Instanz mit vorhandenem Modell und anschließend eine fehlende Instanz wurden ebenfalls vor einem Fallback abgelehnt. Beobachtungs-Reads betrafen ausschließlich gestartete Threads.`,
      { t3 },
    );
  } finally {
    await reporter.close();
  }
});

test('A09 unknown T3 capability and run state remain visible failures', async ({ ownerApi, ownerPage, baseURL, qaMocks }) => {
  test.setTimeout(150_000);
  const { project, connection } = await configureT3(ownerApi, ownerPage, baseURL, qaMocks, 'T3 Fehler');
  const profile = await createProfile(ownerApi, ownerPage, baseURL, project, connection, 'Fehler');
  const taskResult = await createReadyTask(ownerApi, project.id, 'Unbekannten T3 Zustand behandeln');
  const task = (await ownerApi.get(`/tasks/${taskResult.id}`)).data;
  const reporter = await createReportingAgent(ownerApi, project, baseURL);

  try {
    await qaMocks.setT3Scenario('unknown_capability');
    await ownerPage.goto('/#/agents');
    await ownerPage.locator('main').getByRole('button', { name: new RegExp('T3 Fehler') }).click();
    await ownerPage.getByRole('button', { name: 'Verbindung testen' }).click();
    const failedCheck = await readUntil(ownerApi, `/connections/${connection.id}/check`, (check) => check.mcp_handshake === 'failed');
    expect(failedCheck.capabilities).toBe('not_checked');
    expect((await ownerApi.get(`/connections/${connection.id}`)).data.health).toBe('unreachable');

    await qaMocks.setT3Scenario('default');
    const refreshedConnection = (await ownerApi.get(`/connections/${connection.id}`)).data;
    await ownerApi.post(`/connections/${connection.id}/check`, { refresh_capabilities: true }, { version: refreshedConnection.version });
    await expect.poll(async () => {
      const check = (await ownerApi.get(`/connections/${connection.id}/check`)).data;
      return [check?.network, check?.authentication, check?.mcp_handshake, check?.capabilities].join(':');
    }, { timeout: 45_000 }).toBe('ok:ok:ok:ok');

    await qaMocks.setT3Scenario('unknown_run_state');
    const runId = await requestRun(ownerApi, task, profile);
    const unknown = await readUntil(ownerApi, `/runs/${runId}`, (run) => run.state === 'reconciling' && run.status_reason?.includes('unbekannten Zustand'));
    expect(unknown.attempts[0].remote_status).toBe('future_unknown_state');
    await qaMocks.setT3Scenario('default');
    await ownerApi.post(`/runs/${runId}/reconcile`, { reason: 'T3-Zustand erneut geprüft.' }, { version: unknown.version });
    const current = await readUntil(ownerApi, `/runs/${runId}`, (run) => run.state === 'verifying');
    await reportThroughMcp(reporter.agent, current, task, ownerApi);
    await readUntil(ownerApi, `/runs/${runId}`, (run) => run.state === 'succeeded');
    const t3 = await qaMocks.t3Journal();
    expect(t3.unexpected).toEqual([]);
    expect(t3.journal.some((entry) => entry.outcome === 'tool_error')).toBe(true);
    recordEvidence(
      'A09/A30: T3 `isError:true` und unbekannter nativer Run-Zustand werden nicht als Erfolg gewertet.',
      `Fähigkeitsprüfung blieb failed/unreachable; unbekannter Zustand ${unknown.attempts[0].remote_status} führte in reconciling. Erst nach erneuter T3-Beobachtung und Agentmeldung wurde Run ${runId} succeeded.`,
      { t3 },
    );
  } finally {
    await reporter.close();
  }
});
