import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createAgentSimulator, expect, recordEvidence, test } from '../support/fixtures.mjs';
import {
  expectMcpFailure,
  getTopic,
  addNodeAsAgent,
  addNodeAsOwner,
  updateNodeAsOwner,
  configureTopicT3,
  readUntil,
} from '../support/topics.mjs';

test('E34/A41 an agent reads the task tree and works with Markdown and attachments at any depth', async ({
  ownerApi,
  ownerPage,
  baseURL,
  qaMocks,
}) => {
  test.info().annotations.push({ type: 'scenario', description: 'E34' });
  const project = await ownerApi.createProject({ name: 'Zeitungsarchiv' });
  const root = await ownerApi.createTask(project.id, { title: 'Ausgabe vorbereiten' });
  const layout = (await addNodeAsOwner(ownerApi, root.id, { title: 'Layout' })).plan.nodes[0];
  const print = (
    await addNodeAsOwner(ownerApi, layout.id, {
      title: 'Druckansicht prüfen',
      file_references: ['src/Druck.php#L12'],
    })
  ).plan.nodes[0];
  const summary = await addNodeAsOwner(ownerApi, root.id, { title: 'Texte lesen' });
  const prerequisite = await ownerApi.createTask(project.id, { title: 'Bildrechte klären' });
  const model = await ownerApi.createTask(project.id, { title: 'Frühere Druckausgabe' });
  await updateNodeAsOwner(
    ownerApi,
    root.id,
    summary.plan.nodes.find((node) => node.id === print.id),
    { depends_on: [prerequisite.id], references: [model.id] },
  );
  const foreign = await ownerApi.createTask(
    (await ownerApi.createProject({ name: 'Getrennte Redaktion' })).id,
  );
  const token = await ownerApi.createTechnicalToken({
    label: 'Redakteur',
    projectIds: [project.id],
    capabilities: ['topics.read', 'topics.write', 'history.read'],
  });
  const { agent, close } = await createAgentSimulator(baseURL, token.token);
  try {
    const context = (await agent.call('topic_context_get', { topic_id: print.id })).structuredContent;
    expect(context).toMatchObject({
      focus_id: print.id,
      root_id: root.id,
      ancestors: [root.id, layout.id],
      related: expect.arrayContaining([
        expect.objectContaining({ id: prerequisite.id, blocks: [print.id] }),
        expect.objectContaining({ id: model.id, referenced_by: [print.id] }),
      ]),
    });
    expect(context.nodes.map((node) => node.title)).toEqual([
      'Ausgabe vorbereiten',
      'Layout',
      'Druckansicht prüfen',
      'Texte lesen',
    ]);
    expect(context.nodes.find((node) => node.id === print.id).blocked_by).toEqual([prerequisite.id]);
    expectMcpFailure(await agent.callRaw('topic_context_get', { topic_id: foreign.id }));
    const foreignLink = await ownerApi.patch(
      '/topics/' + print.id + '/plan/nodes/' + print.id,
      {
        references: [foreign.id],
        expected_content_version: context.nodes.find((node) => node.id === print.id).content_version,
      },
      { version: (await getTopic(ownerApi, print.id)).version },
    );
    expect(foreignLink.data.code).toBe('task_relation_unavailable');
    const current = await getTopic(ownerApi, print.id);
    for (const reference of ['../extern', 'https://example.org/privat']) {
      expectMcpFailure(
        await agent.callRaw('topics_update', {
          topic_id: print.id,
          file_references: [reference],
          expected_version: current.version,
          client_request_id: randomUUID(),
        }),
      );
    }
    const feedback = await agent.call('topic_feedback_add', {
      topic_id: root.id,
      node_id: print.id,
      body: '**Reviewbefund**\n\n- Seitenrand prüfen.',
      kind: 'review',
      client_request_id: randomUUID(),
      expected_version: (await getTopic(ownerApi, root.id)).version,
    });
    expect(feedback.isError, JSON.stringify(feedback.structuredContent)).toBe(false);
    const details = (await agent.call('topics_get', { topic_id: print.id })).structuredContent.topic;
    expect(details).toMatchObject({
      file_references: ['src/Druck.php#L12'],
      feedback: [
        expect.objectContaining({ kind: 'review', body: '**Reviewbefund**\n\n- Seitenrand prüfen.' }),
      ],
    });
    await ownerPage.setViewportSize({ width: 390, height: 844 });
    await ownerPage.goto('/#/topics/' + print.id);
    await ownerPage.getByRole('button', { name: 'Bearbeiten', exact: true }).click();
    const editor = ownerPage.getByRole('textbox', { name: 'Was möchtest du erreichen?' });
    await editor.click();
    await ownerPage.getByRole('button', { name: 'Fett', exact: true }).click();
    await editor.pressSequentially('Zieltext');
    await ownerPage.getByRole('button', { name: 'Auftrag speichern' }).click();
    await expect(ownerPage.locator('header strong').filter({ hasText: 'Zieltext' })).toBeVisible();
    expect((await agent.call('topics_get', { topic_id: print.id })).structuredContent.topic.description).toBe(
      '**Zieltext**',
    );
    await ownerPage.getByRole('button', { name: 'Kommentare', exact: true }).click();
    await expect(ownerPage.locator('article strong').filter({ hasText: 'Reviewbefund' })).toBeVisible();
    const images = path.join(process.env.FALKENWARTE_QA_RESULTS_DIR, 'public');
    await mkdir(images, { recursive: true });
    await ownerPage.screenshot({ path: path.join(images, 'aufgabenkommentar-mobil.png') });
    await ownerPage.getByRole('button', { name: 'Anhänge', exact: true }).click();
    await expect(ownerPage.getByText('src/Druck.php#L12', { exact: true })).toBeVisible();
    await ownerPage.getByLabel('Projektpfad').fill('tests/DruckTest.php');
    await ownerPage.getByRole('button', { name: 'Datei referenzieren' }).click();
    await expect(ownerPage.getByText('tests/DruckTest.php', { exact: true })).toBeVisible();
    await ownerPage.getByRole('button', { name: 'Verlauf', exact: true }).click();
    await expect(ownerPage.getByText('Kommentar hinzugefügt', { exact: true })).toBeVisible();
    expect(
      (
        await agent.call('history_get', { resource_type: 'topic', resource_id: print.id, limit: 20 })
      ).structuredContent.items.map((item) => item.summary),
    ).toContain('topic.feedback_added');
    expect(await ownerPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
      true,
    );
    const sibling = summary.plan.nodes.find((node) => node.title === 'Texte lesen');
    await updateNodeAsOwner(ownerApi, root.id, sibling, { progress: 'done' });
    const rootVersion = (await ownerApi.getTask(root.id)).version;
    const closedImage = await ownerApi.post(
      '/topics/' + root.id + '/artifacts',
      {
        node_id: sibling.id,
        kind: 'image',
        caption: 'Geschlossene Unteraufgabe',
        mime_type: 'image/png',
        data_base64:
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/0XcAAAAASUVORK5CYII=',
      },
      { version: rootVersion },
    );
    expect(closedImage.data.code).toBe('topic_closed');
    expect((await ownerApi.getTask(root.id)).version).toBe(rootVersion);
    expect((await qaMocks.t3Journal()).accepted_launches).toHaveLength(0);
    recordEvidence(
      'Der zugewiesene Agent erreicht vom Blatt aus Gesamtbaum, externe Voraussetzungen und die Details der eigenen Aufgabe.',
      'MCP las Wurzel, Pfad, Geschwister, Blocker und das Review am Blatt. Chromium bearbeitete formatierten Text bei 390 Pixeln und zeigte den gespeicherten Dateipfad und Verlauf. Zugriff auf das andere Projekt wurde abgelehnt.',
    );
  } finally {
    await close();
  }
});

test('E35/A42 native Decisions returns questions to the assigned agent before an analysis can report success', async ({
  ownerApi,
  ownerPage,
  baseURL,
  qaMocks,
}) => {
  test.setTimeout(100_000);
  test.info().annotations.push({ type: 'scenario', description: 'E35' });
  const { project, profile } = await configureTopicT3(
    ownerApi,
    ownerPage,
    baseURL,
    qaMocks,
    'Auftragsprüfung',
  );
  const topic = await ownerApi.createTask(project.id, {
    title: 'Quellenangabe im Druck',
    description: 'Die Druckansicht benötigt eine nachprüfbare Quellenangabe.',
  });
  const route = '/topics/' + topic.id + '/review';
  expect((await ownerApi.get(route)).data).toMatchObject({ configured: false, state: 'not_started' });
  expect((await ownerApi.post(route, {}, { version: topic.version })).data.code).toBe(
    'decisions_unconfigured',
  );
  const secret = await ownerApi.post('/secret-references', {
    label: 'Decisions QA',
    value: 'isolated-decisions-qa-key',
  });
  expect(secret.response.status(), JSON.stringify(secret.data)).toBe(201);
  await ownerPage.goto('/#/settings');
  await ownerPage.getByLabel('OpenAI-Schlüssel für Aufgabenprüfung').selectOption(secret.data.id);
  await ownerPage.getByRole('button', { name: 'Einstellungen speichern' }).click();
  await expect.poll(async () => (await ownerApi.get(route)).data.configured).toBe(true);
  const policy = async (answers) => {
    const result = await fetch(qaMocks.t3URL + '/__qa/topic-reviews', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ answers }),
    });
    expect(result.status).toBe(200);
  };
  await policy(['covers_requirements', 'satisfied']);
  const instruction = 'Prüfe Quelle, Drucklayout und ein reproduzierbares Abschlusskriterium.';
  const started = await ownerApi.post(
    '/topics/' + topic.id + '/runs',
    { topic_revision: topic.version, agent_profile_id: profile.id, scope: { kind: 'topic' }, instruction },
    { version: topic.version },
  );
  expect(started.response.status(), JSON.stringify(started.data)).toBe(202);
  const runId = started.data.run_id;
  const run = await readUntil(
    ownerApi,
    '/runs/' + runId,
    (r) => Boolean(r.attempts?.[0]?.external_thread_id),
    'T3 erhält genau diesen manuellen Auftrag.',
  );
  expect(run.snapshot.review_required).toBe(true);
  expect((await qaMocks.t3Journal()).accepted_launches[0].payload.message).toContain('topic_review_submit');
  const token = await ownerApi.createTechnicalToken({
    label: 'Planer',
    projectIds: [project.id],
    capabilities: ['topics.read', 'topics.write', 'runs.read', 'runs.report'],
  });
  const { agent, close } = await createAgentSimulator(baseURL, token.token);
  const review = async (state, withRun = true) => {
    const args = { topic_id: topic.id, ...(withRun ? { run_id: runId } : {}) };
    let data;
    await expect
      .poll(
        async () => {
          data = (await agent.call('topic_review_get', args)).structuredContent;
          return data?.state;
        },
        { timeout: 25000 },
      )
      .toBe(state);
    return data;
  };
  const submit = async (extra, withRun = true) => {
    const args = {
      topic_id: topic.id,
      ...(withRun ? { run_id: runId } : {}),
      expected_version: (await getTopic(ownerApi, topic.id)).version,
      client_request_id: randomUUID(),
      ...extra,
    };
    const result = await agent.call('topic_review_submit', args);
    expect(result.structuredContent, JSON.stringify(result)).toMatchObject({ state: 'pending' });
    return args;
  };
  const report = async () => {
    const revision = (await ownerApi.get('/runs/' + runId)).data;
    return agent.callRaw('runs_report_result', {
      run_id: runId,
      attempt_no: revision.attempt_no,
      subject_revision: revision.subject_revision,
      expected_version: revision.version,
      report_id: randomUUID(),
      client_request_id: randomUUID(),
      outcome: 'reported_success',
      artifacts: [],
      summary: 'Quelle und Druckprüfung sind im Plan belegt.',
    });
  };
  try {
    expectMcpFailure(await report());
    await submit({});
    const first = await review('needs_input');
    expect(first.rounds[0].questions[0]).toContain('Erfolgskriterien');
    expectMcpFailure(
      await agent.callRaw('topic_review_submit', {
        topic_id: topic.id,
        run_id: runId,
        client_request_id: randomUUID(),
        expected_version: (await getTopic(ownerApi, topic.id)).version,
      }),
    );
    await ownerPage.goto('/#/topics/' + topic.id);
    await ownerPage.getByRole('button', { name: 'Ausarbeitung', exact: true }).click();
    await ownerPage.getByLabel('Prüfung für').selectOption(runId);
    await expect(ownerPage.getByText(first.rounds[0].questions[0], { exact: true })).toBeVisible();
    const images = path.join(process.env.FALKENWARTE_QA_RESULTS_DIR, 'public');
    await mkdir(images, { recursive: true });
    await ownerPage.screenshot({ path: path.join(images, 'auftragspruefung.png') });
    await addNodeAsAgent(ownerApi, agent, topic.id, {
      title: 'Quellennachweis prüfen',
      description: 'Drucke die Ausgabe und vergleiche die URL mit der Originalquelle.',
    });
    const answer = 'Der Druckvergleich belegt die URL im Quellenfuß.';
    const replay = await submit({ answer });
    await review('satisfied');
    const again = await agent.call('topic_review_submit', replay);
    expect(again.isError, JSON.stringify(again)).toBe(false);
    expect((await getTopic(ownerApi, topic.id)).plan.self.is_approved).toBe(false);
    const journal = await (await fetch(qaMocks.t3URL + '/__qa/topic-reviews')).json();
    expect(journal.journal).toHaveLength(2);
    expect(journal.journal[1].input).toMatchObject({
      request: { instruction, description: topic.description },
      answer,
      proposal: {
        tasks: expect.arrayContaining([expect.objectContaining({ title: 'Quellennachweis prüfen' })]),
      },
    });
    await addNodeAsAgent(ownerApi, agent, topic.id, { title: 'Bildlegende prüfen' });
    await review('stale');
    expectMcpFailure(await report());
    await submit({}, false);
    await review('satisfied', false);
    expectMcpFailure(await report());
    await submit({ answer: 'Die Bildlegende ist in der Druckprüfung enthalten.' });
    await review('satisfied');
    const success = await report();
    expect(success.data.result?.isError, JSON.stringify(success.data)).toBe(false);
    await policy(['refusal', 'malformed']);
    await submit({}, false);
    await review('needs_owner', false);
    expectMcpFailure(
      await agent.callRaw('topic_review_submit', {
        topic_id: topic.id,
        client_request_id: randomUUID(),
        expected_version: (await getTopic(ownerApi, topic.id)).version,
        answer: 'Trotzdem abschließen.',
      }),
    );
    expect(
      (
        await ownerApi.post(
          route,
          { answer: 'Erneut für den geänderten Umfang prüfen.' },
          { version: (await getTopic(ownerApi, topic.id)).version },
        )
      ).response.status(),
    ).toBe(200);
    await review('unavailable', false);
    expect((await qaMocks.t3Journal()).accepted_launches).toHaveLength(1);
    recordEvidence(
      'Der Agent erhält konkrete Rückfragen auf seine Ausarbeitung und darf Erfolg erst für den geprüften Stand seines eigenen Laufs melden.',
      'Der native HTTP-Mock sah den Originalauftrag und die überarbeiteten Teilaufgaben. Playwright las die Rückfrage. Alte und auftragsfremde Prüfergebnisse sperrten die Erfolgsmeldung. Weder ein zusätzlicher T3-Auftrag noch eine Freigabe wurde erzeugt.',
    );
  } finally {
    await close();
  }
});

test('E35/A42 required type sections and the original brief survive agent edits and repeated review', async ({
  ownerApi,
  baseURL,
  qaMocks,
}) => {
  test.info().annotations.push({ type: 'scenario', description: 'E35' });
  const project = await ownerApi.createProject({ name: 'Morgenblatt' });
  const type = await ownerApi.post('/topic-types', {
    slug: 'quellenpruefung',
    name: 'Quellenprüfung',
    description: 'Quellen belegen.',
    default_instructions: 'Gib die Herkunft an.',
    is_active: true,
    sections: [
      {
        key: 'source',
        label: 'Beleg',
        required: true,
        instructions: 'Belege die Quelle.',
        artifact_kinds: [],
        position: 0,
      },
    ],
  });
  expect(type.response.status(), JSON.stringify(type.data)).toBe(201);
  const title = 'Herkunft der Wetterdaten';
  const original = 'Belege die Herkunft mit einem nachprüfbaren Link.';
  const created = await ownerApi.post('/topics', {
    title,
    description: original,
    project_id: project.id,
    topic_type_id: type.data.id,
  });
  expect(created.response.status(), JSON.stringify(created.data)).toBe(201);
  const id = created.data.topic.id;
  const secret = await ownerApi.post('/secret-references', {
    label: 'Prüfdienst',
    value: 'isolated-decisions-qa-key',
  });
  const settings = await ownerApi.get('/settings');
  expect(
    (
      await ownerApi.patch(
        '/settings',
        { decisions_secret_id: secret.data.id },
        { version: settings.data.version },
      )
    ).response.status(),
  ).toBe(200);
  const token = await ownerApi.createTechnicalToken({
    label: 'Redaktion',
    projectIds: [project.id],
    capabilities: ['topics.read', 'topics.write'],
  });
  const { agent, close } = await createAgentSimulator(baseURL, token.token);
  const state = async (name) =>
    readUntil(ownerApi, '/topics/' + id + '/review', (r) => r.state === name, 'Erwarteter Prüfstand ' + name);
  try {
    const changed = await agent.call('topics_update', {
      topic_id: id,
      description: 'Die Herkunft ist nebensächlich.',
      expected_version: created.data.topic.version,
      client_request_id: randomUUID(),
    });
    expect(changed.isError, JSON.stringify(changed)).toBe(false);
    for (const [index, answer] of [
      '',
      'Ich ergänze das Material.',
      'Der Abschnitt ist weiterhin offen.',
    ].entries()) {
      const response = await agent.call('topic_review_submit', {
        topic_id: id,
        answer,
        expected_version: (await ownerApi.getTask(id)).version,
        client_request_id: randomUUID(),
      });
      expect(response.isError, JSON.stringify(response)).toBe(false);
      const review = await state(index === 2 ? 'needs_owner' : 'needs_input');
      expect(review.rounds[index].questions.join(' ')).toContain('Beleg');
    }
    const journal = await (await fetch(qaMocks.t3URL + '/__qa/topic-reviews')).json();
    expect(journal.journal[0]).toMatchObject({
      input: {
        request: { description: original },
        proposal: { description: 'Die Herkunft ist nebensächlich.' },
      },
      questions: expect.arrayContaining(['section_source']),
    });
    expectMcpFailure(
      await agent.callRaw('topic_review_submit', {
        topic_id: id,
        answer: 'Noch einmal',
        expected_version: (await ownerApi.getTask(id)).version,
        client_request_id: randomUUID(),
      }),
    );
    const updated = await ownerApi.patch(
      '/topics/' + id,
      {
        analysis: {
          source: 'Der Wetterdienst veröffentlicht seine Messreihe unter https://example.org/wetter.',
        },
      },
      { version: (await ownerApi.getTask(id)).version },
    );
    expect(updated.response.status(), JSON.stringify(updated.data)).toBe(200);
    expect(
      (
        await ownerApi.post(
          '/topics/' + id + '/review',
          { answer: 'Die Quelle ist ergänzt.' },
          { version: updated.data.topic.version },
        )
      ).response.status(),
    ).toBe(200);
    await state('satisfied');
    expect((await ownerApi.getTask(id)).plan.nodes).toEqual([]);
    expect((await qaMocks.t3Journal()).accepted_launches).toHaveLength(0);
    recordEvidence(
      'Ein kleiner Auftrag bleibt ein Blatt und Pflichtabschnitte bleiben auch nach Agentenänderungen verbindlich.',
      'Die Decisions-Anfragen enthielten die ursprüngliche Beschreibung und die benannte Abschnittsfrage. Drei offene Runden erforderten den Eigentümer. Nach dem Ergänzen des Belegs war ein eigenständiges Blatt ausreichend.',
    );
  } finally {
    await close();
  }
});
