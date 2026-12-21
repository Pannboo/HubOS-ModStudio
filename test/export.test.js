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

test('nested encounters, statuses, panels, libraries and dependency packs export valid scripts', async () => {
  const engine = await new LuaFactory().getLuaModule();
  for (const kind of ['encounter', 'status', 'tile_state', 'library', 'pack']) {
    const project = newProject(kind, 'test');
    project.id = 'studio.test.' + kind;
    project.name = 'Example';
    if (kind === 'encounter') {
      project.formation = '4,1 6,3';
      project.assets = { enemy: png(40, 40), preview: png(60, 60) };
    }
    if (kind === 'tile_state') project.assets.tile = png(40, 30);
    if (kind === 'library') project.assets.preview = png(30, 30);
    if (kind === 'pack') project.dependencies.cards = 'test.chip, test.chip';
    const files = unzipSync(buildPackage(shapeProject(JSON.parse(JSON.stringify(project)), 'copy')));
    const manifest = strFromU8(files['package.toml']);
    assert.match(manifest, new RegExp('category = "' + kind + '"'));
    if (kind === 'encounter') {
      assert.match(manifest, /characters = .*studio.test.encounter.enemy/);
      assert.match(strFromU8(files['entry.lua']), /spawn_at\(4,1\).*spawn_at\(6,3\)/s);
      for (const path of ['enemy/entry.lua', 'enemy/pulse.png', 'enemy/enemy.png', 'enemy/enemy.animation']) assert(files[path]);
      project.formation = '2,2';
      assert.throws(() => buildPackage(project), /Formation/);
    }
    if (kind === 'status') assert.match(manifest, /blocks_mobility = true/);
    if (kind === 'tile_state') assert.match(manifest, /animation_path = "tile.animation"/);
    if (kind === 'pack') assert.match(manifest, /cards = \["test.chip"\]/);
    for (const [path, bytes] of Object.entries(files)) {
      if (!path.endsWith('.lua')) continue;
      const state = engine.luaL_newstate();
      try {
        assert.equal(engine.luaL_loadstring(state, strFromU8(bytes)), 0, kind + ' ' + path);
      } finally {
        engine.lua_close(state);
      }
    }
  }
});

test('resource overrides include only selected menu periods and reject duplicate files', () => {
  const project = newProject('resource', 'test');
  Object.assign(project, { id: 'studio.test.menu', name: 'Sky', assets: { background: png(240, 160) } });
  const files = unzipSync(buildPackage(project));
  const dir = 'resources/scenes/main_menu/BACKGROUNDS/';
  assert.equal(files['entry.lua'], undefined);
  for (const period of ['MORNING', 'DAY', 'SUNSET', 'NIGHT']) {
    assert(files[dir + period + '.png']);
    assert.match(strFromU8(files[dir + period + '.animation']), /state="DEFAULT"/);
  }
  project.period = 'DAY';
  assert.equal(Object.keys(unzipSync(buildPackage(project))).length, 3);
  project.packageFiles.push({ path: 'scenes/main_menu/backgrounds/day.animation', data: btoa('duplicate') });
  assert.throws(() => buildPackage(project), /already supplied/);
});

test('changing a chip preset switches its effect and dependency together', () => {
  const project = fixture('card');
  Object.assign(project, { statusId: 'studio.snare', statusKey: 'Snare', canBoost: 'no', tileKey: 'Garden', tileId: 'studio.garden' });
  const manifest = () => strFromU8(unzipSync(buildPackage(project))['package.toml']);
  assert.match(manifest(), /hit_flags = \["Snare"\]/);
  assert.match(manifest(), /statuses = \["studio.snare"\]/);
  assert.match(manifest(), /can_boost = false/);
  project.preset = 'panel';
  assert.doesNotMatch(manifest(), /Snare|statuses/);
  assert.match(manifest(), /tile_states = \["studio.garden"\]/);
  assert.match(strFromU8(unzipSync(buildPackage(project))['entry.lua']), /TileState\["Garden"\]/);
  project.tileId = '';
  assert.throws(() => buildPackage(project), /Panel/);
});

test('Navi emotion animation, elemental forms and attack overrides survive a project round trip', () => {
  const project = fixture('player');
  project.element = 'aqua';
  project.assets.emotions = png(40, 16);
  project.moves.normal = { effect: 'shot', state: 'CHARACTER_SHOOT', frame: 2, power: 20, element: 'break' };
  project.animations.battle = animationTemplate('battle', 32, 40) + '\nanimation state="LEAF"\nframe w="32" h="40" duration="8f"\n';
  project.forms = [{ name: 'Leaf', description: 'Leaf form', states: { CHARACTER_IDLE: 'LEAF' }, moves: {}, element: 'wood' }];
  const files = unzipSync(buildPackage(shapeProject(project, 'copy')));
  assert.match(strFromU8(files['package.toml']), /emotions_texture_path = "emotions.png"/);
  assert.match(strFromU8(files['emotions.animation']), /state="DEFAULT"/);
  const lua = strFromU8(files['entry.lua']);
  assert.match(lua, /Element.Break/);
  assert.match(lua, /set_element\(Element.Wood\)/);
  assert.match(lua, /set_element\(Element.Aqua\)/);
  project.forms[0].element = 'invalid';
  assert.throws(() => buildPackage(project), /Choose a form element/);
});
