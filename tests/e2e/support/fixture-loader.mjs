import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect } from '@playwright/test';

const seedPath = fileURLToPath(new URL('../../../qa/fixtures/fixture-seed.json', import.meta.url));

async function readSeed() {
  const seed = JSON.parse(await readFile(seedPath, 'utf8'));
  if (seed.format !== 'falkenwarte.qa.seed.v1' || seed.status !== 'active' || seed.production_allowed !== false) {
    throw new Error('The QA fixture seed is invalid or is not explicitly test-only.');
  }
  return seed;
}

export async function loadOwnerFixtureContext(ownerApi) {
  const seed = await readSeed();

  const projects = {};
  for (const definition of seed.projects) {
    projects[definition.key] = await ownerApi.createProject({
      slug: definition.slug,
      name: definition.name,
      color: definition.color,
      icon: definition.icon,
    });
  }

  const statuses = {};
  const boards = {};
  for (const definition of seed.projects) {
    const project = projects[definition.key];
    const { response, data } = await ownerApi.get(`/projects/${project.id}/statuses`);
    expect(response.status(), JSON.stringify(data)).toBe(200);
    const byCategory = Object.fromEntries(data.items.map((status) => [status.category, status]));
    expect(Object.keys(byCategory).sort()).toEqual([...seed.expected_status_categories].sort());
    statuses[definition.key] = byCategory;
    boards[definition.key] = await ownerApi.ensureDefaultBoard(project.id);
  }

  const tasks = {};
  for (const definition of seed.tasks) {
    const task = await ownerApi.createTask(projects[definition.project_key].id, {
      title: definition.title,
      description: definition.description,
      priority: definition.priority,
    });
    const taskRead = await ownerApi.get(`/tasks/${task.id}`);
    expect(taskRead.response.status(), JSON.stringify(taskRead.data)).toBe(200);
    tasks[definition.key] = taskRead.data;
  }

  return {
    projects,
    statuses,
    boards,
    tasks,
    seed,
  };
}
