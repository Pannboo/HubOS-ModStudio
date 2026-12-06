import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { strFromU8, strToU8, unzipSync } from 'fflate';
import { encodeExtraFile } from '../src/package-files.js';
import { buildPackage, inspect, inspectPackageFiles, shapeProject } from '../src/project.js';

const example = () => JSON.parse(readFileSync(new URL('../examples/lumen-kestrel.hubos.json', import.meta.url), 'utf8'));

test('a custom projectile exports through the guided move without Lua editing', () => {
  const draft = example();
  // Use the example's emblem as an easily distinguishable 16 × 16 sprite.
  draft.assets.pulse = draft.assets.emblem;
  const project = shapeProject(draft, 'example');
  assert.equal(project.customLua, false);
  const files = unzipSync(buildPackage(project));
  assert.deepEqual(Buffer.from(files['pulse.png']), Buffer.from(draft.assets.pulse.data.split(',')[1], 'base64'));
  assert.match(strFromU8(files['entry.lua']), /sprite:width\(\).*sprite:height\(\)/);
});

test('additional package files survive reopen and export under custom/', () => {
  const draft = example();
  const text = 'local recovery = 37\nreturn recovery\n';
  draft.packageFiles = [{ path: 'moves/restore.lua', data: encodeExtraFile(strToU8(text)) }];
  const project = shapeProject(JSON.parse(JSON.stringify(draft)), 'example');
  const files = unzipSync(buildPackage(project));
  assert.equal(strFromU8(files['custom/moves/restore.lua']), text);
  assert(files['entry.lua']);
});

test('package files prevent escaped paths, invalid types, and case conflicts', () => {
  const valid = { path: 'Moves/Restore.lua', data: encodeExtraFile(strToU8('return 37')) };
  assert.throws(() => inspectPackageFiles([{ ...valid, path: '../entry.lua' }]), /relative file path/);
  assert.throws(() => inspectPackageFiles([{ ...valid, path: 'CON/restore.lua' }]), /relative file path/);
  assert.throws(() => inspectPackageFiles([{ ...valid, path: 'helper.exe' }]), /relative file path/);
  assert.throws(() => inspectPackageFiles([valid, { ...valid, path: 'moves/restore.lua' }]), /conflicts/);
  assert.throws(() => inspectPackageFiles([valid, { ...valid, path: 'Moves/Restore.lua/image.png' }]), /conflicts/);
  assert.throws(() => inspectPackageFiles([{ ...valid, data: encodeExtraFile(Uint8Array.of(255)) }]), /UTF-8/);
  const project = shapeProject(example(), 'example');
  project.packageFiles = [{ ...valid, path: 'invalid.ogg' }];
  assert(inspect(project).errors.some((error) => error.includes('Use an Ogg audio file')));
});
