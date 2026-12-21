import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkGame, gameName, stageMods } from '../desktop/session.cjs';
import { practiceProjects } from '../src/playtest.js';
import { entryLua, newProject, packageManifest } from '../src/project.js';

function fixture(kind) {
  const item = newProject(kind, 'test');
  item.name = 'Test ' + kind;
  item.id = 'studio.test.' + kind;
  return item;
}

test('practice battles add missing participants and preserve the original draft and exports', () => {
  const navi = fixture('player');
  const before = structuredClone(navi);
  const items = practiceProjects(navi, [], fixture);
  assert.deepEqual(items.map(item => item.kind), ['player', 'encounter']);
  assert.deepEqual(navi, before);
  assert.deepEqual(practiceProjects(fixture('encounter'), [], fixture).map(item => item.kind), ['encounter', 'player']);
  for (const kind of ['status', 'tile_state', 'card']) {
    const project = fixture(kind);
    const [draft, , player, helper] = practiceProjects(project, [], fixture);
    const chip = helper ?? draft;
    assert.match(entryLua(player), /player.special_attack_func/);
    assert(entryLua(player).includes('CardProperties.from_package("' + chip.id + '", "A")'));
    assert(packageManifest(player).includes('cards = ["' + chip.id + '"]'));
    assert.doesNotMatch(entryLua(navi), /CardProperties.from_package/);
    if (helper) assert(packageManifest(helper).includes(draft.id));
  }
});

test('tests collect linked saved projects once, with explicit errors for missing or renamed effects', () => {
  const chip = fixture('card');
  const effect = fixture('status');
  const kit = fixture('library');
  chip.statusId = effect.id;
  chip.statusKey = effect.flagName;
  effect.dependencies.libraries = kit.id;
  chip.dependencies.libraries = kit.id;
  const projects = practiceProjects(chip, [kit, effect, fixture('augment')], fixture);
  assert.deepEqual(projects.map(p => p.kind), ['card', 'encounter', 'player', 'library', 'status']);
  assert.throws(() => practiceProjects(chip, [kit], fixture), /save the linked project/);
  assert.throws(() => practiceProjects(chip, [kit, effect, effect], fixture), /duplicate projects/);
  effect.flagName = 'NewName';
  assert.throws(() => practiceProjects(chip, [kit, effect], fixture), /linked effect changed/);
});

test('native game checks and staging keep package paths in a clean temporary folder', async t => {
  const root = await mkdtemp(join(tmpdir(), 'studio-fixture-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const exe = join(root, gameName);
  await writeFile(exe, '');
  assert.equal(await checkGame(exe), false);
  await mkdir(join(root, 'resources/scenes'), { recursive: true });
  assert.equal(await checkGame(exe), true);
  assert.equal(await checkGame(join(root, 'other.exe')), false);
  const bytes = new TextEncoder().encode('test');
  const item = { folder: 'encounters', id: 'studio.test', files: { 'package.toml': bytes, 'enemy/entry.lua': bytes } };
  for (const key of ['../escape.lua', '/path.png', 'bad\\path.lua', 'aux.png', 'code.exe', 'entry.lua:alternate.lua']) {
    await assert.rejects(stageMods(root, [{ ...item, files: { [key]: bytes, ...item.files } }]), /file path/);
  }
  await assert.rejects(stageMods(root, [{ ...item, id: '..' }]), /package folder/);
  await assert.rejects(stageMods(root, [{ ...item, folder: 'saves' }]), /package folder/);
  await stageMods(root, [item]);
  assert.equal(await readFile(join(root, 'mods/encounters/studio.test/enemy/entry.lua'), 'utf8'), 'test');
  await assert.rejects(stageMods(root, [item]), /EEXIST/);
});
