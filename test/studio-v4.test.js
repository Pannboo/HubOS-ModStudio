import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { strToU8, strFromU8, unzipSync, zipSync } from 'fflate';
import { LuaFactory } from 'wasmoon';
import { modZip, openModZip } from '../src/mod-zip.js';
import {
  shapeProject,
  newProject,
  inspect,
  buildPackageFiles,
  entryLua,
  assetsFor,
  pngPrefix,
} from '../src/project.js';
import { newMove } from '../src/navi-moves.js';
import { landmarks, defaults, partAt, timings, motion, tint } from '../src/pose-kit.js';
import { battleStates } from '../src/animation.js';
import { targets } from '../src/practice.js';

const kestrel = JSON.parse(readFileSync(new URL('../examples/lumen-kestrel.hubos.json', import.meta.url), 'utf8'));
const player = () => shapeProject(kestrel, 'source-key');

test('joint guides divide a drawing and support distinct timed motion for every required pose', () => {
  const g = landmarks(28, 48, defaults);
  assert.deepEqual(
    [
      [12, 2],
      [2, 24],
      [14, 24],
      [25, 24],
      [7, 39],
      [22, 39],
    ].map(([x, y]) => partAt(x, y, g)),
    ['head', 'backArm', 'body', 'arm', 'backLeg', 'leg'],
  );
  for (const [name, spec] of Object.entries(battleStates)) {
    if (spec.optional && !timings[name]) continue;
    assert(timings[name].length >= spec.count);
    assert(timings[name].every((t) => Number.isInteger(t) && t > 0));
    if (name !== 'BUSTER') assert(new Set(timings[name].map((_, i) => JSON.stringify(motion(name, i)))).size > 1);
  }
  const data = Uint8ClampedArray.of(0, 0, 0, 0, 255, 160, 90, 230);
  const recoloured = tint(data, '#ff0077');
  assert.equal(recoloured[7], 230);
  assert.notEqual(recoloured[5], data[5]);
  assert.equal(data[5], 160);
});

test('preview honours line of fire, splash bounds, target row and recovery', () => {
  assert.deepEqual(targets('shot', 1, 1, 5, 0), []);
  assert.deepEqual(targets('shot', 1, 1, 5, 1), [[5, 1]]);
  assert.deepEqual(targets('blast', 1, 0, 5, 0), [
    [5, 0],
    [4, 0],
    [5, 1],
  ]);
  assert.equal(targets('blast', 2, 1, 4, 1).length, 5);
  assert.deepEqual(targets('wide', 2, 0, 4, 1), [
    [3, 0],
    [3, 1],
  ]);
  assert.deepEqual(targets('heal', 2, 2, 3, 2), [[2, 2]]);
});

test('burst, movement and recovery survive a guided ZIP round trip and compile', async () => {
  const p = player();
  p.moves.charged = { ...newMove('blast'), frame: 2, step: 'retreat', restore: 12 };
  p.forms[0].moves.special = { ...newMove('wide'), step: 'advance', element: 'aqua' };
  p.assets.battle.studio = { hidden: 'PRIVATE_LAYER' };
  p.lua = 'SECRET_DRAFT';
  const bytes = modZip(p, buildPackageFiles(p));
  const settings = strFromU8(unzipSync(bytes)['studio-settings.json']);
  assert.doesNotMatch(settings, /SECRET_DRAFT|source-key|PRIVATE_LAYER|data:image/);
  const copy = await openModZip(bytes, 'new-key');
  assert.equal(copy.key, 'new-key');
  assert.deepEqual(copy.moves, p.moves);
  assert.deepEqual(copy.forms[0].moves, p.forms[0].moves);
  assert.deepEqual(inspect(copy).errors, []);
  const code = entryLua(copy);
  assert.match(code, /explode\(spell:current_tile\(\)\)/);
  assert.match(code, /user:can_move_to\(tile\)/);
  assert.match(code, /nil, "retreat", 12/);
  const lua = await new LuaFactory().getLuaModule();
  const state = lua.luaL_newstate();
  try {
    assert.equal(lua.luaL_loadstring(state, code), 0);
  } finally {
    lua.lua_close(state);
  }
  copy.moves.normal.restore = -1;
  copy.moves.normal.step = 'elsewhere';
  assert.equal(inspect(copy).errors.length, 2);
});

test('all Studio mod types can reopen their v4 ZIP under a fresh project key', async () => {
  for (const kind of ['augment', 'card', 'status', 'tile_state', 'library', 'resource', 'encounter', 'pack']) {
    const p = newProject(kind, 'original');
    p.name = 'Sunrise';
    p.id = 'test.' + kind;
    for (const slot of assetsFor(kind)) {
      if (slot.optional) continue;
      const data = Buffer.alloc(33);
      data.set([137, 80, 78, 71, 13, 10, 26, 10]);
      data.write('IHDR', 12);
      data.writeUInt32BE(14, 16);
      data.writeUInt32BE(14, 20);
      p.assets[slot.key] = { name: 'sample.png', data: pngPrefix + data.toString('base64') };
    }
    if (kind === 'pack') p.dependencies.cards = 'studio.test.chip';
    const files = buildPackageFiles(p);
    const copy = await openModZip(modZip(p, files), 'copy');
    assert.equal(copy.kind, kind);
    assert.equal(copy.key, 'copy');
    assert.deepEqual(buildPackageFiles(copy), files);
  }
});

test('mod ZIPs support a wrapper folder, preserve custom scripts and reject unsafe or lossy imports', async () => {
  const p = player();
  p.customLua = true;
  p.lua = 'function player_init(player) error("never execute") end';
  const archive = unzipSync(modZip(p, buildPackageFiles(p)));
  const wrapped = zipSync(
    Object.fromEntries(Object.entries(archive).map(([path, bytes]) => ['folder/' + path, bytes])),
  );
  assert.equal((await openModZip(wrapped, 'copy')).lua, p.lua);
  for (const bad of ['../top.lua', '/outside.lua', 'folder/../../x', 'a\\b', '__proto__/pic.png', 'ENTRY.LUA']) {
    await assert.rejects(openModZip(zipSync({ ...archive, [bad]: strToU8('test') }), 'key'), /Unsafe or duplicate/);
  }
  await assert.rejects(openModZip(zipSync({ ...archive, 'other.txt': strToU8('extra') }), 'key'), /Unsupported file/);
  await assert.rejects(
    openModZip(zipSync({ ...archive, 'package.toml': strToU8('[package]\nname="Bad"') }), 'key'),
    /Missing/,
  );
  await assert.rejects(openModZip(zipSync({ 'huge.png': new Uint8Array(4194305) }), 'key'), /limits/);
  await assert.rejects(openModZip(new Uint8Array(4), 'key'), /valid mod ZIP/);
});
