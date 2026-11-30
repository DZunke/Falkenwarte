import { createAgentSimulator, expect, recordEvidence, test } from '../support/fixtures.mjs';

test('A35 workflow and label management are absent from the browser, JSON API, and MCP catalog', async ({ baseURL, ownerApi, ownerPage }) => {
  test.info().annotations.push({ type: 'acceptance', description: 'A35' });
  const project = await ownerApi.createProject({ name: 'Entfernte Produktoberflächen A35' });
  const task = await ownerApi.createTask(project.id, { title: 'Ticket ohne Workflows und Labels' });

  for (const route of [
    '/workflows', '/tasks', `/projects/${project.id}/boards`, `/projects/${project.id}/statuses`, `/tasks/${task.id}`,
    `/projects/${project.id}/labels`,
    `/projects/${project.id}/routing-rules`,
    `/tasks/${task.id}/flow`,
    `/tasks/${task.id}/labels`,
  ]) {
    const response = await ownerApi.get(route);
    expect(response.response.status(), `${route}: ${JSON.stringify(response.data)}`).toBe(404);
  }

  const token = await ownerApi.createTechnicalToken({
    label: 'A35 entfernte Werkzeuge',
    projectIds: [project.id],
    capabilities: ['projects.read', 'topics.capture', 'topics.read', 'topics.write', 'runs.read', 'runs.report'],
  });
  const simulator = await createAgentSimulator(baseURL, token.token);
  try {
    const tools = await simulator.agent.listTools();
    const names = tools.map((tool) => tool.name);
    expect(names).toContain('topics_list');
    expect(names).toContain('topics_get');
    expect(names).toContain('topics_capture');
    expect(names).toContain('runs_report_result');
    expect(names.some((name) => /^(workflow_|labels_|tasks_labels_|tasks_reclassify|tasks_get|tasks_create|boards_|tasks_move)/.test(name))).toBe(false);
  } finally {
    await simulator.close();
  }

  await ownerPage.goto('/#/projects');
  const navigation = ownerPage.getByRole('navigation', { name: 'Hauptnavigation' });
  await expect(navigation.getByText(/Workflows?|Labels?/i)).toHaveCount(0);
  await ownerPage.goto('/#/topics?project=' + project.id);
  await ownerPage.getByRole('button', { name: 'Aufgabe anlegen', exact: true }).click();
  const createDialog = ownerPage.getByRole('dialog');
  await expect(createDialog.getByLabel('Titel', { exact: true })).toBeVisible();
  await expect(createDialog.getByText(/Workflows?|Labels?/i)).toHaveCount(0);

  recordEvidence(
    'Workflow- und Labelverwaltung stehen weder in Navigation noch Ticketanlage oder öffentlichen Schnittstellen zur Verfügung. Manuelle Ticket- und Agentenwerkzeuge bleiben verfügbar.',
    `Der Browser zeigte weder Workflow- noch Labelnavigation und bot im Ticketformular keine solchen Felder. JSON-Aufrufe an Workflow-, Routing-, Flow- und Labelrouten erhielten HTTP 404. Der MCP-Katalog enthielt Ticketlesen, Ticketerstellung und Ergebnisbericht, aber keine Workflow- oder Labeloperationen. Ticket ${task.id} blieb erreichbar.`,
  );
});
