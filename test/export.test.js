import assert from 'node:assert/strict';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { LuaFactory } from 'wasmoon';
import { animationIssues, animationTemplate, parseAnimation } from '../src/animation.js';
import { buildPackage, inspect, newProject, pngPrefix, shapeProject } from '../src/project.js';

function png(width, height) {
  // These unit tests only exercise the PNG header reader; browser tests cover image decoding.
  const bytes = Buffer.alloc(33);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return { name: 'image.png', data: pngPrefix + bytes.toString('base64') };
}

function fixture(kind) {
  const project = newProject(kind, 'test');
  project.name = 'Test "Name"';
  project.id = 'studio.test.' + kind;
  project.description = 'Quotes "test", slash \\, newline\n, and control \x7f.';
  project.assets = kind === 'player'
    ? { battle: png(32, 40), overworld: png(24, 32), mug: png(40, 48), preview: png(60, 60) }
    : { icon: png(14, 14), preview: png(56, 48) };
  return project;
}

test('Navi ZIP has root manifest, Lua and valid animation asset pairs', () => {
  const project = fixture('player');
  const files = unzipSync(buildPackage(project));
  const manifest = strFromU8(files['package.toml']);
  assert.match(manifest, /category = "player"/);
  assert.match(manifest, /name = "Test \\"Name\\""/);
  assert.match(manifest, /\\u007F/);
  assert.match(manifest, /health = 100/);
  const lua = strFromU8(files['entry.lua']);
  assert.match(lua, /function player_init\(player\)/);
  for (const slot of ['battle', 'overworld', 'mug']) {
    const { width, height } = { battle: { width: 32, height: 40 }, overworld: { width: 24, height: 32 }, mug: { width: 40, height: 48 } }[slot];
    assert.deepEqual(animationIssues(slot, parseAnimation(strFromU8(files[slot + '.animation'])), width, height).errors, []);
  }
  assert.deepEqual(Object.keys(files).sort(), [
    'battle.animation', 'battle.png', 'entry.lua', 'mug.animation', 'mug.png',
    'overworld.animation', 'overworld.png', 'package.toml', 'preview.png',
  ]);
});

test('invalid metadata, textures and animation bounds block export', () => {
  const project = fixture('player');
  project.id = '../example';
  project.health = null;
  project.animations.battle = 'animation state="CHARACTER_IDLE"\nframe x="50" w="5" h="5"\n';
  const { errors } = inspect(project);
  assert(errors.some((error) => error.includes('Package ID')));
  assert(errors.some((error) => error.includes('Starting HP')));
  assert(errors.some((error) => error.includes('falls outside')));
  assert(errors.some((error) => error.includes('CHARACTER_SHOOT')));
  assert.throws(() => buildPackage(project), /Starting HP/);

  const chip = fixture('card');
  chip.assets.icon = png(13, 14);
  chip.codes = 'A, AB';
  assert.throws(() => buildPackage(chip), /14 × 14/);
  assert.throws(() => buildPackage(chip), /Chip codes/);
});

test('documented animation syntax and starter frame labels remain readable', () => {
  const starter = parseAnimation(animationTemplate('battle', 240, 40, true));
  assert.equal(starter.states.get('CHARACTER_MOVE').length, 4);
  assert(starter.states.get('CHARACTER_SHOOT').every((frame) => frame.points.has('BUSTER')));
  assert(starter.states.get('CHARACTER_THROW').slice(0, 2).every((frame) => frame.points.has('HAND')));
  assert.deepEqual(animationIssues('battle', starter, 240, 40), { errors: [], warnings: [] });
  const sample = 'imagePath="sprite.png"\r\nanim "idle"\r\nframe w="12" h="10" dur="0.1" flipx="1"\r\npoint "hand" x="5" y="2"\r\nblank duration="2f"';
  const { states, errors } = parseAnimation(sample);
  assert.deepEqual(errors, []);
  const [frame, blank] = states.get('IDLE');
  assert.equal(frame.ticks, 6);
  assert.equal(frame.flipX, true);
  assert.deepEqual(frame.points.get('HAND'), { x: 5, y: 2 });
  assert.equal(blank.blank, true);
  const partial = parseAnimation(animationTemplate('mug', 12, 10));
  assert.deepEqual(animationIssues('mug', partial, 11, 10), {
    errors: [],
    warnings: ['IDLE · line 2 extends past the PNG edge.', 'TALK · line 5 extends past the PNG edge.'],
  });
});

test('all chip presets produce compilable Lua and matching metadata', async () => {
  const engine = await new LuaFactory().getLuaModule();
  for (const kind of ['player', 'card']) {
    const project = fixture(kind);
    for (const preset of kind === 'player' ? [undefined] : ['shot', 'wide', 'heal']) {
      if (preset) project.preset = preset;
      const archive = unzipSync(buildPackage(project));
      const code = strFromU8(archive['entry.lua']);
      const state = engine.luaL_newstate();
      try {
        assert.equal(engine.luaL_loadstring(state, code), 0, 'Expected valid Lua for ' + (preset ?? kind));
      } finally {
        engine.lua_close(state);
      }
      if (kind === 'card') {
        const manifest = strFromU8(archive['package.toml']);
        assert.match(manifest, /category = "card"/);
        assert.match(manifest, /codes = \["A", "B", "C"\]/);
        assert.match(manifest, preset === 'heal' ? /recover = 50/ : /damage = 30/);
        assert.equal(Boolean(archive['pulse.png']), preset === 'shot');
      }
    }
  }
});

test('editable projects preserve custom script, dependencies and art on round trip', () => {
  const original = fixture('card');
  original.customLua = true;
  original.lua = 'function card_init(user, props) return nil end\n';
  original.libraries = 'BattleNetwork.Assets, BattleNetwork.Assets';
  const restored = shapeProject(JSON.parse(JSON.stringify(original)), 'new-key');
  assert.equal(restored.key, 'new-key');
  const files = unzipSync(buildPackage(restored));
  assert.equal(strFromU8(files['entry.lua']), original.lua);
  assert.match(strFromU8(files['package.toml']), /\[dependencies\]\nlibraries = \["BattleNetwork.Assets"\]/);
  assert.deepEqual(restored.assets, original.assets);
});

test('Navi attack guides and transformations survive project import and export', async () => {
  const project = fixture('player');
  project.animations.battle = animationTemplate('battle', 32, 40) +
    '\nanimation state="NOVA_IDLE"\nframe x="2" w="20" h="40" duration="9f"\npoint label="AURA" x="4" y="6"\n';
  project.moves = {
    normal: { effect: 'shot', state: 'CHARACTER_SHOOT', frame: 2, power: 18 },
    charged: { effect: 'wide', state: 'CHARACTER_SWING_HAND', frame: 3, power: 41, flinch: true },
  };
  project.forms = [{
    name: 'Nova "Blaze"', description: 'A new\nlook.', portrait: png(28, 28),
    states: { CHARACTER_IDLE: 'NOVA_IDLE' },
    moves: { special: { effect: 'heal', state: 'CHARACTER_IDLE', frame: 1, power: 37 } },
  }];
  const restored = shapeProject(JSON.parse(JSON.stringify(project)), 'restored');
  const files = unzipSync(buildPackage(restored));
  const [baseIdle] = parseAnimation(strFromU8(files['battle.animation'])).states.get('CHARACTER_IDLE');
  const [formIdle] = parseAnimation(strFromU8(files['form-1.animation'])).states.get('CHARACTER_IDLE');
  assert.equal(baseIdle.x, 0);
  assert.equal(formIdle.x, 2);
  assert.deepEqual(formIdle.points.get('AURA'), { x: 4, y: 6 });
  assert(files['pulse.png']);
  assert(files['form-1.png']);
  const code = strFromU8(files['entry.lua']);
  assert.match(code, /player\.normal_attack_func/);
  assert.match(code, /form\.special_attack_func/);
  assert.match(code, /set_battle_animation\(player, "form-1\.animation"\)/);
  assert.match(code, /set_battle_animation\(player, "battle\.animation"\)/);
  const engine = await new LuaFactory().getLuaModule();
  const state = engine.luaL_newstate();
  try {
    assert.equal(engine.luaL_loadstring(state, code), 0);
  } finally {
    engine.lua_close(state);
  }
});

test('guided attacks validate frames on the base sheet and on transformed poses', () => {
  const project = fixture('player');
  project.moves = { special: { effect: 'wide', state: 'CHARACTER_IDLE', frame: 3, power: 100 } };
  project.forms = [{ name: 'Variant', description: '', states: { CHARACTER_IDLE: 'MISSING' }, moves: {} }];
  const errors = inspect(project).errors;
  assert(errors.some((message) => message.includes('Special button · Choose an effect frame')));
  assert(errors.some((message) => message.includes('CHARACTER_IDLE refers to a missing state')));
});
