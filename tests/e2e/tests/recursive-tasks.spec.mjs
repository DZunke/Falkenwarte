import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { expect, recordEvidence, test } from '../support/fixtures.mjs';

async function edit(owner, id, changes) {
  const task = await owner.getTask(id);
  return owner.patch(
    '/topics/' + id + '/plan/nodes/' + id,
    {
      expected_content_version: task.plan.self.content_version,
      ...changes,
    },
    { version: task.version },
  );
}

async function child(owner, parentId, title) {
  const parent = await owner.getTask(parentId);
  const created = await owner.post('/topics/' + parentId + '/plan/nodes', { title }, { version: parent.version });
  expect(created.response.status(), JSON.stringify(created.data)).toBe(201);
  return created.data.topic.plan.nodes.find((node) => node.title === title);
}

test('E01/A07/A08 recursive branches, mixed cycles, concurrent changes and inherited dependencies', async ({
  ownerApi,
  ownerPage,
  qaMocks,
}) => {
  const project = await ownerApi.createProject({ name: 'Morgenausgabe' });
  const first = await ownerApi.createTask(project.id, { title: 'Wochenendausgabe' });
  const independent = await ownerApi.createTask(project.id, { title: 'Quellen prüfen' });
  const section = await child(ownerApi, first.id, 'Wetterseite');
  const layout = await child(ownerApi, section.id, 'Gestaltung');
  const preview = await child(ownerApi, layout.id, 'Vorschau setzen');
  const print = await child(ownerApi, layout.id, 'Druckbild prüfen');
  const own = await ownerApi.getTask(print.id);
  const competing = await Promise.all(
    [preview.id, independent.id].map((id) =>
      ownerApi.patch(
        '/topics/' + print.id + '/plan/nodes/' + print.id,
        { depends_on: [id], expected_content_version: own.plan.self.content_version },
        { version: own.version },
      ),
    ),
  );
  expect(competing.map((x) => x.response.status()).sort()).toEqual([200, 412]);
  expect((await edit(ownerApi, print.id, { depends_on: [preview.id] })).response.status()).toBe(200);
  expect((await edit(ownerApi, first.id, { depends_on: [independent.id] })).response.status()).toBe(200);
  expect((await ownerApi.getTask(preview.id)).plan.self.blocked_by).toEqual([independent.id]);
  expect((await ownerApi.getTask(independent.id)).plan.self.blocks).toEqual([first.id]);
  for (const [id, changes] of [
    [first.id, { parent_id: print.id }],
    [preview.id, { depends_on: [first.id] }],
    [independent.id, { depends_on: [print.id] }],
  ]) {
    const before = await ownerApi.getTask(id);
    const invalid = await edit(ownerApi, id, changes);
    expect(invalid.response.status(), JSON.stringify(invalid.data)).toBe(409);
    expect(invalid.data.code).toBe('task_cycle');
    expect((await ownerApi.getTask(id)).version).toBe(before.version);
  }
  const other = await ownerApi.createProject({ name: 'Archiv' });
  const foreign = await ownerApi.createTask(other.id, { title: 'Redaktionsarchiv' });
  expect((await edit(ownerApi, print.id, { depends_on: [foreign.id] })).data.code).toBe(
    'task_relation_unavailable',
  );
  expect((await edit(ownerApi, preview.id, { progress: 'done' })).data.code).toBe('task_blocked');
  await ownerApi.approveTask(await ownerApi.getTask(first.id));
  const approved = await ownerApi.getTask(first.id);
  expect(approved.plan.nodes.every((node) => node.is_approved)).toBe(true);
  expect(approved.plan.self).toMatchObject({ leaf_count: 2, done_count: 0, is_approved: true });
  expect((await edit(ownerApi, independent.id, { progress: 'done' })).response.status()).toBe(200);
  expect((await edit(ownerApi, preview.id, { progress: 'in_progress' })).response.status()).toBe(200);
  expect((await edit(ownerApi, independent.id, { progress: 'open' })).data.code).toBe('task_dependency_in_use');
  expect((await edit(ownerApi, preview.id, { progress: 'done' })).response.status()).toBe(200);
  expect((await ownerApi.getTask(print.id)).plan.self.blocked_by).toEqual([]);
  await ownerPage.goto('/#/topics?project=' + project.id);
  const filter = ownerPage.getByRole('textbox', { name: 'Aufgaben suchen' });
  await filter.fill(print.title);
  await expect(ownerPage.getByText(print.title, { exact: true })).toBeVisible();
  await expect(ownerPage.getByText(first.title, { exact: true })).toBeVisible();
  await expect(ownerPage.getByText(preview.title, { exact: true })).toHaveCount(0);
  await ownerPage.getByRole('button', { name: first.title + ' einklappen' }).click();
  await expect(ownerPage.getByText(print.title, { exact: true })).toHaveCount(0);
  await ownerPage.getByRole('button', { name: first.title + ' ausklappen' }).click();
  await expect(ownerPage.getByText(print.title, { exact: true })).toBeVisible();
  const directory = path.join(process.env.FALKENWARTE_QA_RESULTS_DIR, 'public');
  await mkdir(directory, { recursive: true });
  await ownerPage.screenshot({ path: path.join(directory, 'aufgabenbaum.png') });
  await ownerPage.getByText(print.title, { exact: true }).click();
  await ownerPage.getByRole('button', { name: 'Erledigen', exact: true }).click();
  await expect(ownerPage.getByRole('button', { name: 'Wieder öffnen' })).toBeVisible();
  expect((await ownerApi.getTask(first.id)).plan.self).toMatchObject({
    progress: 'done',
    done_count: 2,
    leaf_count: 2,
  });
  expect((await qaMocks.t3Journal()).accepted_launches).toEqual([]);
  recordEvidence(
    'Unteraufgaben sind beliebig verschachtelbar. Vererbte Voraussetzungen, Projektgrenzen und kreisfreie Ausführung gelten auch bei gleichzeitigen Änderungen.',
    'Chromium fand eine vier Ebenen tiefe Aufgabe samt Vorfahren. Ein veralteter Schreibversuch und drei verschiedene Kreise blieben ohne Wirkung. Die beiden Blattabschlüsse schlossen den Zweig und ließen das T3-Journal leer.',
  );
});

test('E01/A21 an independently captured task can be nested and linked on mobile', async ({
  ownerApi,
  ownerPage,
}) => {
  const project = await ownerApi.createProject({ name: 'Zeitung' });
  const parent = await ownerApi.createTask(project.id, { title: 'Titelblatt' });
  const prerequisite = await ownerApi.createTask(project.id, { title: 'Schlagzeile festlegen' });
  const task = await ownerApi.createTask(project.id, { title: 'Bild auswählen' });
  await ownerPage.setViewportSize({ width: 390, height: 844 });
  await ownerPage.goto('/#/topics');
  await expect(ownerPage.getByRole('heading', { level: 1, name: 'Aufgaben', exact: true })).toBeVisible();
  const filters = ownerPage.getByRole('button', { name: 'Filter', exact: true });
  await expect(filters).toHaveAttribute('aria-expanded', 'false');
  await filters.click();
  await expect(ownerPage.getByRole('combobox', { name: 'Projekt filtern' })).toBeVisible();
  await filters.click();
  await expect(ownerPage.getByRole('combobox', { name: 'Projekt filtern' })).toHaveCount(0);
  await ownerPage.getByRole('button', { name: new RegExp(task.title) }).click();
  await ownerPage.getByRole('button', { name: 'Verbindungen', exact: true }).click();
  const dialog = ownerPage.getByRole('dialog');
  await dialog.getByLabel('Gehört zu').selectOption(parent.id);
  await dialog.getByRole('checkbox', { name: prerequisite.title }).check();
  await dialog.getByRole('button', { name: 'Änderungen speichern' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(ownerPage.getByRole('button', { name: 'Erledigen' })).toBeDisabled();
  await expect(ownerPage.getByRole('button', { name: prerequisite.title })).toBeVisible();
  expect((await ownerApi.getTask(task.id)).plan.self).toMatchObject({
    parent_id: parent.id,
    depends_on: [prerequisite.id],
  });
  await ownerPage.getByRole('button', { name: parent.title }).click();
  await expect(ownerPage.getByRole('heading', { name: parent.title, exact: true })).toBeVisible();
  await expect(ownerPage.getByRole('button', { name: new RegExp(task.title) })).toBeVisible();
  expect(await ownerPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const directory = path.join(process.env.FALKENWARTE_QA_RESULTS_DIR, 'public');
  await mkdir(directory, { recursive: true });
  await ownerPage.screenshot({ path: path.join(directory, 'aufgabe-mobil.png') });
  recordEvidence(
    'Lose erfasste Aufgaben lassen sich nachträglich im Browser einordnen und verbinden.',
    'Auf einem 390 Pixel breiten Bildschirm übernahm der Server Elternpunkt und Voraussetzung. Das Blatt zeigte die Sperre, der Elternpunkt die Unteraufgabe.',
  );
});
