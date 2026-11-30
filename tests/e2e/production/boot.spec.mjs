import { test, expect, recordEvidence } from '../support/fixtures.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

test('A19 production container boots and preserves human tickets across restart', async ({ ownerApi, ownerPage }) => {
  const stored = path.join(process.env.FALKENWARTE_QA_RESULTS_DIR, 'production-task.json');
  if (process.env.FALKENWARTE_VERIFY_RESTART === '1') {
    const { taskId, projectId } = JSON.parse(await readFile(stored, 'utf8'));
    const read = await ownerApi.get('/tasks/' + taskId);
    expect(read.response.status()).toBe(200);
    expect(read.data.title).toBe('Manuell aktualisiertes Ticket');
    await ownerPage.goto('/#/project/' + projectId + '/board');
    await expect(ownerPage.getByText(read.data.title, { exact: true })).toBeVisible();
    recordEvidence('Ticket und Projektboard bleiben beim Neustart erhalten.', 'Nach dem Stoppen und Starten des einzigen Produktcontainers waren dieselbe Ticket-ID und die gespeicherte Änderung im Browser und über die API lesbar.');
    return;
  }
  const ownerCookie = (await ownerPage.context().cookies()).find((cookie) => cookie.name === 'falkenwarte_session');
  expect(ownerCookie).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Strict' });
  const health = await ownerApi.get('/health');
  expect(health.data.status).toBe('ok');
  const connections = await ownerApi.get('/connections');
  expect(connections.data.items).toEqual([]);
  const project = await ownerApi.createProject({ name: 'Manuelle Arbeit' });
  await ownerApi.ensureDefaultBoard(project.id);
  const task = await ownerApi.createTask(project.id, { title: 'Ohne externe Konfiguration' });
  const read = await ownerApi.get('/tasks/' + task.id);
  const updated = await ownerApi.patch('/tasks/' + task.id, { title: 'Manuell aktualisiertes Ticket' }, {
    version: read.data.version, headers: { 'X-Test-Failpoint': 'before_commit' },
  });
  expect(updated.response.status()).toBe(200);
  await ownerPage.goto('/#/project/' + project.id + '/board');
  await expect(ownerPage.getByText(updated.data.title, { exact: true })).toBeVisible();
  await expect(ownerPage.getByRole('status').filter({ hasText: /^Live$/ })).toBeVisible();
  await ownerPage.getByText(updated.data.title, { exact: true }).click();
  await expect(ownerPage.getByRole('heading', { name: updated.data.title })).toBeVisible();
  await writeFile(stored, JSON.stringify({ taskId: task.id, projectId: project.id }));
  const disconnected = await ownerApi.post('/connections', { name: 'T3 ohne Zugang', bridge_id: 't3.mcp.v0_1_10', canonical_url: 'https://127.0.0.1:1' });
  expect(disconnected.response.status(), JSON.stringify(disconnected.data)).toBe(201);
  await ownerPage.goto('/#/agents');
  await ownerPage.getByRole('button', { name: /T3 ohne Zugang/ }).click();
  await ownerPage.getByRole('button', { name: 'Verbindung testen' }).click();
  await expect(ownerPage.getByTestId('connection-check-result')).toContainText('Für die T3-Prüfung fehlt eine gültige OAuth-Anmeldung.', { timeout: 20_000 });
  await expect(ownerPage.getByRole('button', { name: /T3 ohne Zugang/ })).toContainText('Eingeschränkt');
  const dashboard = await ownerApi.get('/dashboard');
  expect(dashboard.response.status(), JSON.stringify(dashboard.data)).toBe(200);
  expect(dashboard.data.projects).toContainEqual(expect.objectContaining({
    id: project.id,
    name: 'Manuelle Arbeit',
    open_tasks: 1,
    active_runs: 0,
    completed_runs: 0,
    problem_runs: 0,
  }));
  expect(dashboard.data.active_runs).toEqual([]);
  expect(dashboard.data.problem_runs).toEqual([]);
  expect(Date.parse(dashboard.data.computed_at)).not.toBeNaN();
  await ownerPage.goto('/#/dashboard');
  await expect(ownerPage.getByRole('heading', { name: 'Übersicht', exact: true })).toBeVisible();
  const projectCard = ownerPage.locator(`a[href="#/topics?project=${project.id}"]`);
  await expect(projectCard).toContainText('Manuelle Arbeit');
  await expect(projectCard).toContainText('1 offenes Ticket · Aufträge: 0 aktiv · 0 abgeschlossen');
  await expect(ownerPage.getByText('Derzeit laufen keine T3-Aufträge.', { exact: true })).toBeVisible();
  await expect(ownerPage.getByText('Keine gemeldeten T3-Probleme.', { exact: true })).toBeVisible();
  expect((await ownerPage.request.get('/healthz')).status()).toBe(200);
  recordEvidence('Der Produktcontainer bedient den Browser ohne T3-Zugang, zeigt die gespeicherte Projektübersicht und meldet einen Verbindungsausfall verständlich.', 'Ein menschlich erstelltes Ticket war im privaten Live-Board und in der Projektübersicht sichtbar. Die Produktions-App akzeptierte die Änderung trotz Testheader. Eine ergänzte T3-Verbindung ohne Zugang zeigte anschließend die fehlende OAuth-Anmeldung an; Übersicht und Health-Endpunkt blieben erreichbar.');
});
