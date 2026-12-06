import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { centeredBlock } from '../src/augments.js';
import { inspect, buildPackage, installPath, newProject, packageManifest, shapeProject } from '../src/project.js';
import { applyStarter } from '../src/starter.js';

test('an augment can export as a block and Switch Drive from one project', () => {
  const project = applyStarter(newProject('augment', 'test'));
  project.shapes.push(centeredBlock());
  project.shapes[1][4][3] = 1;
  project.visibleTags = ' flight , flight, jet';
  project.byproducts = 'test.augment.bonus, test.augment.bonus';
  const reopened = shapeProject(JSON.parse(JSON.stringify(project)), project.key);
  assert.deepEqual(reopened, project);
  assert.equal(installPath(reopened), 'mods/augments/studio.example.augment.boost_patch/');
  const files = unzipSync(buildPackage(reopened));
  assert.deepEqual(Object.keys(files).sort(), ['entry.lua', 'package.toml']);
  assert.equal(strFromU8(files['entry.lua']), 'function augment_init(augment)\nend\n');
  const manifest = strFromU8(files['package.toml']);
  assert.match(manifest, /category = "augment"/);
  assert.match(manifest, /health_boost = 40/);
  assert.match(manifest, /attack_boost = 1/);
  assert.match(manifest, /slot = "Arms"/);
  assert.match(manifest, /colors = \["white", "blue"\]/);
  assert.ok(manifest.includes('shapes = ' + JSON.stringify(project.shapes).replaceAll(',', ', ')));
  assert.match(manifest, /visible_to_tagged = \["flight", "jet"\]/);
  assert.match(manifest, /\[dependencies\]\naugments = \["test.augment.bonus"\]/);
});

test('Switch Drive export keeps block drafts in the project', () => {
  const project = applyStarter(newProject('augment', 'test'));
  project.equipMode = 'drive';
  project.colors = [];
  project.shapes[0][3][3] = 0;
  project.shapes[0][3][4] = 0;
  assert.deepEqual(inspect(project).errors, []);
  assert.doesNotMatch(packageManifest(project), /shapes|byproducts|colors/);
  project.equipMode = 'block';
  assert.doesNotMatch(packageManifest(project), /slot =/);
  assert.match(inspect(project).errors.join('\n'), /Choose at least one colour[\s\S]+Fill at least one square/);
  project.customLua = true;
  project.lua = 'function augment_init(augment) end';
  assert.doesNotMatch(inspect(project).errors.join('\n'), /Custom Lua/);
});
