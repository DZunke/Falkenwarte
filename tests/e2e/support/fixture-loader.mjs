import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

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

  const tasks = {};
  for (const definition of seed.tasks) {
    const task = await ownerApi.createTask(projects[definition.project_key].id, {
      title: definition.title,
      description: definition.description,
    });
    tasks[definition.key] = task;
  }

  return {
    projects,
    tasks,
    seed,
  };
}
