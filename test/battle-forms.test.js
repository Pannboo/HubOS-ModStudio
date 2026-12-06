import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { LuaFactory } from 'wasmoon';
import { newBattleForm } from '../src/navi-moves.js';
import { buildPackage, inspect, shapeProject } from '../src/project.js';

const example = () => JSON.parse(readFileSync(new URL('../examples/lumen-kestrel.hubos.json', import.meta.url)));

function fullProject() {
  const input = example();
  const solar = input.forms[0];
  input.forms = Array.from({ length: 5 }, (_, index) => ({ ...solar, name: 'Menu variant ' + (index + 1) }));
  input.battleForms = ['health', 'timer', 'special'].map((trigger) => ({
    ...newBattleForm(trigger),
    name: trigger,
    states: { CHARACTER_IDLE: 'SOLAR_IDLE' },
    moves: trigger === 'special'
      ? { special: { effect: 'heal', state: 'FIELD_REPAIR', frame: 2, power: 37 } }
      : {},
  }));
  return shapeProject(input, 'test');
}

test('old projects reopen with their original menu forms and no triggered forms', () => {
  const project = shapeProject(example(), 'test');
  assert.equal(project.forms[0].name, 'Solar Mantle');
  assert.deepEqual(project.battleForms, []);
  const files = unzipSync(buildPackage(project));
  assert(!strFromU8(files['entry.lua']).includes('create_hidden_form'));
});

test('five menu forms and three hidden forms export from one editable project', async () => {
  const draft = fullProject();
  const project = shapeProject(JSON.parse(JSON.stringify(draft)), 'reopened');
  assert.deepEqual(project.battleForms, draft.battleForms);
  assert.deepEqual(inspect(project).errors, []);
  const files = unzipSync(buildPackage(project));
  const lua = strFromU8(files['entry.lua']);
  assert.equal((lua.match(/:create_form\(\)/g) ?? []).length, 5);
  assert.equal((lua.match(/:create_hidden_form\(\)/g) ?? []).length, 3);
  assert.match(lua, /trigger = "health", value = 35/);
  assert.match(lua, /trigger = "timer", value = 15/);
  assert.match(lua, /trigger = "special", value = nil/);
  assert.match(lua, /form\.special_attack_func = with_battle_transform/);
  for (let i = 1; i <= 5; i++) assert(files['form-' + i + '.animation'] && files['form-' + i + '.png']);
  for (let i = 1; i <= 3; i++) {
    assert(files['battle-form-' + i + '.animation']);
    assert(!files['battle-form-' + i + '.png']);
  }

  const engine = await new LuaFactory().getLuaModule();
  const state = engine.luaL_newstate();
  try {
    assert.equal(engine.luaL_loadstring(state, lua), 0);
  } finally {
    engine.lua_close(state);
  }
});

test('invalid trigger settings and extra slots are reported without dropping forms', () => {
  const project = fullProject();
  project.battleForms[0].trigger.value = 100;
  project.battleForms[1].trigger.value = 0;
  project.battleForms[2].trigger.kind = '';
  const errors = inspect(project).errors;
  assert(errors.some((error) => error.includes('HP threshold (%) to a whole number from 1 to 99')));
  assert(errors.some((error) => error.includes('Active battle time (seconds) to a whole number from 1 to 600')));
  assert(errors.some((error) => error.includes('Choose a battle trigger')));
  project.battleForms.push(project.battleForms[0]);
  assert.throws(() => shapeProject(project, 'test'), /up to five menu forms and three battle-triggered forms/);
  assert(inspect(project).errors.some((error) => error.includes('Use at most three forms')));
});
