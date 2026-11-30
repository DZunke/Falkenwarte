import { expect, recordEvidence, test } from '../support/fixtures.mjs';
import { loadOwnerFixtureContext } from '../support/fixture-loader.mjs';

test('A16 the project overview reflects project tasks and private quick capture without starting T3', async ({ ownerApi, ownerPage, qaMocks }) => {
  test.info().annotations.push({ type: 'acceptance', description: 'A16' });
  test.info().annotations.push({ type: 'scenario', description: 'E20' });

  const context = await loadOwnerFixtureContext(ownerApi);
  const response = await ownerApi.get('/dashboard');
  expect(response.response.status(), JSON.stringify(response.data)).toBe(200);

  for (const key of ['falkenwarte', 'hausarchiv']) {
    const project = context.projects[key];
    expect(response.data.projects).toContainEqual(expect.objectContaining({
      id: project.id,
      name: project.name,
      open_tasks: 1,
      active_runs: 0,
      completed_runs: 0,
      problem_runs: 0,
    }));
  }
  expect(response.data.active_runs).toEqual([]);
  expect(response.data.problem_runs).toEqual([]);
  expect(Date.parse(response.data.computed_at)).not.toBeNaN();

  await ownerPage.goto('/#/dashboard');
  await expect(ownerPage.getByRole('heading', { name: 'Übersicht', exact: true })).toBeVisible();
  for (const key of ['falkenwarte', 'hausarchiv']) {
    const project = context.projects[key];
    const card = ownerPage.locator(`a[href="#/topics?project=${project.id}"]`);
    await expect(card).toContainText(project.name);
    await expect(card).toContainText('1 offene Aufgabe · Aufträge: 0 aktiv · 0 abgeschlossen');
  }
  await expect(ownerPage.getByText('Derzeit laufen keine T3-Aufträge.', { exact: true })).toBeVisible();
  await expect(ownerPage.getByText('Keine gemeldeten T3-Probleme.', { exact: true })).toBeVisible();

  const openCount = ownerPage.getByText('Offene Aufgaben', { exact: true }).locator('..').locator('dd');
  await expect(openCount).toHaveText(String(response.data.open_tasks));
  await ownerPage.getByRole('textbox', { name: 'Neue Aufgabe' }).fill('Kurzidee zur Morgenausgabe');
  await ownerPage.getByRole('button', { name: 'Erfassen', exact: true }).click();
  await expect(openCount).toHaveText(String(response.data.open_tasks + 1));
  const projectSummary = await ownerApi.get('/dashboard?project_id=' + context.projects.hausarchiv.id);
  expect(projectSummary.data.open_tasks).toBe(1);

  const t3 = await qaMocks.t3Journal();
  expect(t3.unexpected).toEqual([]);
  expect(t3.accepted_launches).toEqual([]);
  expect(t3.journal.some((entry) => entry.tool === 't3_thread_launch')).toBe(false);

  recordEvidence(
    'Die Übersicht zählt offene Blattaufgaben in Projekten und im persönlichen Eingang.',
    `Die Übersicht enthielt die Projekte ${context.projects.falkenwarte.name} und ${context.projects.hausarchiv.name} jeweils mit einer offenen Aufgabe. Die Schnellerfassung erhöhte den Gesamtzähler um eins. Die Projektzahl blieb bei eins. T3 verzeichnete keinen Auftrag.`,
    { t3 },
  );
});
