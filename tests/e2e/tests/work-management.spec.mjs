import { test, expect, recordEvidence } from '../support/fixtures.mjs';
import { resetStack } from '../support/reset-stack.mjs';


test('A01 A04 A06 A14 A21 atomic task history, restart and project restore', async ({ ownerApi, ownerPage }) => {
  test.skip(!process.env.FALKENWARTE_STACK_CONTROL, 'A04 needs the restart-capable external E2E harness.');
  test.info().annotations.push({ type: 'expected', description: 'Projektidentität und Archivierung bleiben getrennt; erfolgreiche und abgewiesene Änderungen hinterlassen nach einem App-Neustart konsistente Revisionen.' });
  const project = await ownerApi.createProject({ name: 'Browser QA Falkenwarte', color: '#B8914C', icon: 'bird' });
  const otherProject = await ownerApi.createProject({ name: 'Browser QA Hausarchiv', color: '#7C97B6', icon: 'archive' });
  const initialTitle = 'Filterwechsel zeigt noch den alten Projektfilter';
  const task = await ownerApi.createTask(project.id, {
    title: initialTitle,
    description: 'Eine Aufgabe mit einer vollständigen menschlichen Bearbeitungsspur.',
  });

  const firstRead = await ownerApi.get(`/topics/${task.id}`);
  expect(firstRead.response.status(), JSON.stringify(firstRead.data)).toBe(200);
  const initial = firstRead.data.topic;
  const updated = await ownerApi.patch(`/topics/${task.id}`, { title: 'Projektfilter zeigt die aktuelle Auswahl' }, { version: initial.version });
  expect(updated.response.status(), JSON.stringify(updated.data)).toBe(200);
  expect(updated.data.topic.title).toBe('Projektfilter zeigt die aktuelle Auswahl');
  const projectEvents = await ownerApi.get(`/events?project_id=${encodeURIComponent(project.id)}&limit=100`);
  expect(projectEvents.response.status(), JSON.stringify(projectEvents.data)).toBe(200);
  const successfulEvent = projectEvents.data.items.find((item) => item.change.resource_id === task.id && item.change.version === updated.data.topic.version);
  expect(successfulEvent).toBeTruthy();
  const successfulAction = await ownerApi.get(`/actions/${successfulEvent.change.action_id}`);
  expect(successfulAction.response.status(), JSON.stringify(successfulAction.data)).toBe(200);
  expect(successfulAction.data).toMatchObject({ type: 'topics_update', status: 'succeeded', actor: { kind: 'owner' } });

  const stale = await ownerApi.patch(`/topics/${task.id}`, { title: 'Veralteter Schreibversuch' }, { version: initial.version });
  expect(stale.response.status(), JSON.stringify(stale.data)).toBe(412);
  const afterConflict = await ownerApi.get(`/topics/${task.id}`);
  expect(afterConflict.response.status()).toBe(200);
  expect(afterConflict.data.topic.title).toBe('Projektfilter zeigt die aktuelle Auswahl');

  const failpoint = await ownerApi.patch(`/topics/${task.id}`, { title: 'Änderung vor Commit verworfen' }, {
    version: afterConflict.data.topic.version,
    headers: { 'X-Test-Failpoint': 'before_commit' },
  });
  expect(failpoint.response.status()).toBeGreaterThanOrEqual(500);
  const afterFailure = await ownerApi.get(`/topics/${task.id}`);
  expect(afterFailure.data.topic.version).toBe(afterConflict.data.topic.version);
  expect(afterFailure.data.topic.title).toBe(afterConflict.data.topic.title);

  const historyBeforeRestart = await ownerApi.get(`/history?resource_type=topic&resource_id=${encodeURIComponent(task.id)}&limit=100`);
  expect(historyBeforeRestart.response.status(), JSON.stringify(historyBeforeRestart.data)).toBe(200);
  expect(historyBeforeRestart.data.items.length).toBeGreaterThanOrEqual(2);
  expect(historyBeforeRestart.data.items.every((revision) => revision.project_id === project.id)).toBe(true);
  const revisionIdsBeforeRestart = historyBeforeRestart.data.items.map((revision) => revision.id).sort();
  const successRevision = historyBeforeRestart.data.items.find((revision) => revision.resource.version === updated.data.topic.version);
  expect(successRevision).toMatchObject({ action_id: successfulAction.data.id });

  await resetStack(process.env.FALKENWARTE_STACK_CONTROL, 'restart-hub');

  const afterRestart = await ownerApi.get(`/topics/${task.id}`);
  expect(afterRestart.response.status(), JSON.stringify(afterRestart.data)).toBe(200);
  expect(afterRestart.data.topic).toMatchObject({ title: afterConflict.data.topic.title, version: afterConflict.data.topic.version });
  const historyAfterRestart = await ownerApi.get(`/history?resource_type=topic&resource_id=${encodeURIComponent(task.id)}&limit=100`);
  expect(historyAfterRestart.response.status(), JSON.stringify(historyAfterRestart.data)).toBe(200);
  expect(historyAfterRestart.data.items.map((revision) => revision.id).sort()).toEqual(revisionIdsBeforeRestart);
  const actionAfterRestart = await ownerApi.get(`/actions/${successfulAction.data.id}`);
  expect(actionAfterRestart.response.status(), JSON.stringify(actionAfterRestart.data)).toBe(200);
  expect(actionAfterRestart.data.status).toBe('succeeded');
  const projectView = await ownerApi.get(`/projects/${project.id}`);
  expect(projectView.response.status()).toBe(200);
  const projectRename = await ownerApi.patch(`/projects/${project.id}`, {
    name: 'Browser QA Falkenwarte aktualisiert', color: '#A77B36', icon_key: 'bird',
  }, { version: projectView.data.version });
  expect(projectRename.response.status(), JSON.stringify(projectRename.data)).toBe(200);

  const secondProject = await ownerApi.get(`/projects/${otherProject.id}`);
  const archive = await ownerApi.post(`/projects/${otherProject.id}/archive`, {
    archived: true,
    reason: 'Projekttrennung und Archivierung in der Abnahme prüfen.',
  }, { version: secondProject.data.version });
  expect(archive.response.status(), JSON.stringify(archive.data)).toBe(200);
  const archivedProject = await ownerApi.get(`/projects/${otherProject.id}`);
  expect(archivedProject.data.archived).toBe(true);

  const projectHistory = await ownerApi.get('/history?resource_type=project&resource_id=' + project.id);
  const original = projectHistory.data.items.find(entry => entry.resource.version === project.version);
  const restored = await ownerApi.post('/history/' + original.id + '/restore', {reason: 'Ursprünglichen Projektnamen übernehmen.'}, {version: projectRename.data.version});
  expect(restored.response.status(), JSON.stringify(restored.data)).toBe(202);
  expect((await ownerApi.get('/projects/' + project.id)).data.name).toBe(project.name);
  const revisions = (await ownerApi.get('/history?resource_type=project&resource_id=' + project.id)).data.items;
  expect(revisions).toContainEqual(expect.objectContaining({reason: 'Ursprünglichen Projektnamen übernehmen.'}));

  await ownerPage.goto('/#/topics?project=' + project.id);
  await ownerPage.getByText('Projektfilter zeigt die aktuelle Auswahl', { exact: true }).click();
  await expect(ownerPage.getByRole('heading', { name: 'Projektfilter zeigt die aktuelle Auswahl' })).toBeVisible();
  recordEvidence('Revision, Aktion und Ereignis werden gemeinsam gespeichert. Projektmetadaten lassen sich wiederherstellen.',
    'Ein Versionskonflikt und ein abgebrochener Commit änderten die Aufgabe nicht. Nach dem Containerneustart stimmten Revision und Ereignis überein. Die Wiederherstellung des Projektnamens erzeugte eine neue Revision mit Begründung.');
});
