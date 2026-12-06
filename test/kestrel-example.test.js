import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { parseAnimation } from '../src/animation.js';
import { buildPackage, inspect, shapeProject } from '../src/project.js';

test('Kestrel is an importable Navi with distinct transformed poses and guided moves', () => {
  const source = readFileSync(new URL('../examples/lumen-kestrel.hubos.json', import.meta.url), 'utf8');
  const project = shapeProject(JSON.parse(source), 'example-copy');
  const report = inspect(project);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.warnings, []);
  const files = unzipSync(buildPackage(project, report));
  const base = parseAnimation(strFromU8(files['battle.animation'])).states;
  const solar = parseAnimation(strFromU8(files['form-1.animation'])).states;
  for (const state of Object.keys(project.forms[0].states)) {
    assert.notDeepEqual(solar.get(state).map(({ x, y }) => [x, y]), base.get(state).map(({ x, y }) => [x, y]));
  }
  assert.equal(Object.keys(project.moves).length, 3);
  assert.equal(Object.keys(project.forms[0].moves).length, 2);
  assert(files['overworld.png'] && files['mug.png'] && files['form-1.png'] && files['pulse.png']);
});
