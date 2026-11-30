import { expect, recordEvidence, test } from '../support/fixtures.mjs';

test('A17 plugin settings remain schema controlled and reject retired label filters', async ({ ownerApi }) => {
  const pluginId = 'falkenwarte.link-notes';
  const route = `/plugins/${pluginId}/config`;
  const initialResult = await ownerApi.get(route);
  expect(initialResult.response.status(), JSON.stringify(initialResult.data)).toBe(200);
  const initial = initialResult.data;
  expect(initial.schema.properties).not.toHaveProperty('enabled_labels');
  expect(initial.values).not.toHaveProperty('enabled_labels');

  const retiredFilter = await ownerApi.put(route, {
    schema_id: initial.schema_id,
    values: { enabled_labels: [] },
  }, { version: initial.plugin_version });
  expect(retiredFilter.response.status(), JSON.stringify(retiredFilter.data)).toBe(422);
  const unchanged = await ownerApi.get(route);
  expect(unchanged.response.status()).toBe(200);
  expect(Object.keys(unchanged.data.values)).toEqual([]);
  expect(unchanged.data.plugin_version).toBe(initial.plugin_version);

  const saved = await ownerApi.put(route, {
    schema_id: initial.schema_id,
    values: {},
  }, { version: initial.plugin_version });
  expect(saved.response.status(), JSON.stringify(saved.data)).toBe(200);
  expect(saved.data.version).toBeGreaterThan(initial.plugin_version);
  const stale = await ownerApi.put(route, {
    schema_id: initial.schema_id,
    values: {},
  }, { version: initial.plugin_version });
  expect(stale.response.status()).toBe(412);
  const current = await ownerApi.get(route);
  expect(current.response.status()).toBe(200);
  expect(Object.keys(current.data.values)).toEqual([]);

  recordEvidence(
    'Pluginkonfigurationen akzeptieren nur Werte aus dem registrierten Schema und behalten die Versionsprüfung bei. Der entfernte Label-Filter ist kein gültiger Einstellungswert mehr.',
    `Das Linknotizen-Schema enthielt weder die Eigenschaft enabled_labels noch gespeicherte Werte dafür. Eine Schreibanfrage mit dem entfernten Feld erhielt HTTP 422 und änderte die Version ${initial.plugin_version} nicht. Das gültige leere Schema wurde gespeichert; eine Wiederholung mit der alten Pluginversion erhielt HTTP 412.`,
  );
});
