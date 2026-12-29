import assert from 'node:assert/strict';
import { test } from 'node:test';
import { animationIssues, animationTemplate, parseAnimation } from '../src/animation.js';
import { findHead, swapHead } from '../src/head-swap.js';
import { characterFrom, finalColours, finishMix, freshMix, mixParts } from '../src/sprite-mix.js';
import { applyTheme, pack, themes } from '../src/recolour.js';
import { makeFrames, packFrames, readColor } from '../src/sprite-frames.js';
import { newLayer, openLayers } from '../src/sprite-layers.js';
import { addLayer } from '../src/sprite-parts.js';

const skin = [232, 152, 128, 255], blue = [16, 112, 184, 255], navy = [16, 48, 144, 255], red = [168, 0, 40, 255], gold = [248, 168, 24, 255], green = [40, 160, 72, 255], black = [16, 16, 16, 255];

// A small Navi. Its head moves as one piece while the body changes.
function pose({ x = 0, y = 0, hair = blue, step = 0, hand = false, headless = false, cape } = {}) {
  const w = 60, h = 60, pixels = new Uint8ClampedArray(w * h * 4), over = new Uint8ClampedArray(w * h * 4);
  const rect = (l, t, rw, rh, colour, to = pixels) => {
    for (let j = t; j < t + rh; j++) for (let i = l; i < l + rw; i++) to.set(colour, (j * w + i) * 4);
  };
  rect(18, 53, 24, 2, black);
  rect(24 + step, 30, 12 - step, 14, navy);
  rect(22 - step, 44, 6, 9, gold);
  rect(32 + step, 44, 6, 9, gold);
  if (!headless) {
    rect(22 + x, 12 + y, 16, 9, hair);
    rect(25 + x, 14 + y, 3, 3, red);
    rect(26 + x, 21 + y, 11, 5, skin);
    rect(33 + x, 22 + y, 2, 2, black);
    rect(28 + x, 26 + y, 5, 4, navy);
  }
  if (hand) rect(30 + x, 18 + y, 5, 6, gold);
  if (cape) rect(12, 30, 14, 28, cape, over);
  return { w, h, pixels, cels: cape ? [pixels, over] : [pixels], originx: 30, originy: 54, ticks: 6, points: new Map(), blank: false, flipX: false, flipY: false };
}
const moves = options => new Map([
  ['CHARACTER_IDLE', [pose(options)]],
  ['CHARACTER_SHOOT', [pose({ ...options, x: 2, step: 3 }), pose({ ...options, x: 3, y: 1, step: 5 })]],
  ['CHARACTER_THROW', [pose({ ...options, x: 6, y: 3, step: 2 }), pose({ ...options, x: 5, y: 2, step: 6, hand: true })]],
]);
const at = (frame, x, y) => [...readColor(frame, frame.originx + x, frame.originy + y)];

test('a head is found by what moves together and swapped in every animation', () => {
  const states = moves(), donorStates = moves({ hair: green });
  const head = findHead(states, states.get('CHARACTER_IDLE')[0]);
  const donor = findHead(donorStates, donorStates.get('CHARACTER_IDLE')[0]);
  // The head stops at the neck and takes none of the body.
  assert.equal(head.part.y, -42);
  assert.ok(head.neck.y >= -29 && head.neck.y <= -24, 'neck at ' + head.neck.y);
  assert.ok(head.part.w <= 18);
  const made = addLayer(states, [newLayer('Base')], 'Head');
  const { states: swapped, reused } = swapHead(made.states, made.layers, made.index, head, donor, { idle: made.states.get('CHARACTER_IDLE')[0] });
  assert.deepEqual(reused, []);
  for (const [name, x, y] of [['CHARACTER_IDLE', 0, 0], ['CHARACTER_SHOOT', 2, 0], ['CHARACTER_THROW', 6, 3]]) {
    const [frame] = swapped.get(name);
    assert.deepEqual(at(frame, -7 + x, -41 + y), green, name);
    assert.equal(at(frame, -9 + x, -41 + y)[3], 0, name);
    for (const leg of [-9, -5, 4, 9]) assert.deepEqual(at(frame, leg, -5), at(states.get(name)[0], leg, -5), name);
  }
  // A hand in front of the old head stays in front of the new one.
  assert.deepEqual(at(swapped.get('CHARACTER_THROW')[1], 0 + 5 + 2, -36 + 2 + 3), gold);
  // The originals are untouched.
  assert.deepEqual(at(states.get('CHARACTER_IDLE')[0], -7, -41), blue);
});

test('a pose without a visible head uses the idle pose, but warp streaks stay', () => {
  const states = moves();
  states.set('CHARACTER_HIT', [pose({ headless: true })]);
  states.set('CHARACTER_MOVE', [pose({ headless: true })]);
  const donorStates = moves({ hair: green });
  const head = findHead(states, states.get('CHARACTER_IDLE')[0]);
  const donor = findHead(donorStates, donorStates.get('CHARACTER_IDLE')[0]);
  const made = addLayer(states, [newLayer('Base')], 'Head');
  const { states: swapped, reused } = swapHead(made.states, made.layers, made.index, head, donor, { idle: made.states.get('CHARACTER_IDLE')[0] });
  assert.deepEqual(reused, ['CHARACTER_HIT']);
  assert.deepEqual(at(swapped.get('CHARACTER_HIT')[0], -7, -41), green);
  assert.equal(at(swapped.get('CHARACTER_MOVE')[0], -7, -41)[3], 0);
});

test('choices apply to existing artwork without changing it, and stay in separate layers', () => {
  const artwork = { states: moves(), layers: [newLayer('Base')] };
  const mix = { ...freshMix(null), outline: 'thin', outlineColour: '#ffffff', speed: 2 };
  const parts = mixParts(mix, artwork, 'battle');
  mix.colours = { ...mix.colours, body: applyTheme(parts.groups.body, themes[3].slice(1)) };
  const { states, layers } = finishMix(mix, parts);
  assert.deepEqual(layers.map(l => l.name), ['Outline', 'Base']);
  const [idle] = states.get('CHARACTER_IDLE');
  assert.equal(idle.ticks, 3);
  assert.notDeepEqual(at(idle, -7, -41), blue);
  assert.deepEqual(at(idle, -4, -35 + 5), at(artwork.states.get('CHARACTER_IDLE')[0], -4, -30));
  // The outline sits just outside the head. The ground shadow has none.
  assert.deepEqual(at(idle, -9, -41), [255, 255, 255, 255]);
  assert.equal(at(idle, 0, 1)[3], 0);
  assert.equal(artwork.layers.length, 1);
  assert.deepEqual(at(artwork.states.get('CHARACTER_IDLE')[0], -7, -41), blue);
  // Mixing the result again replaces its outline.
  const again = finishMix({ ...freshMix(null), outline: 'glow' }, mixParts({ ...freshMix(null), outline: 'glow' }, { states, layers }, 'battle'));
  assert.deepEqual(again.layers.map(l => l.name), ['Glow', 'Base']);
  const kept = { ...freshMix(null), outline: 'keep', hue: 90 };
  assert.deepEqual(finishMix(kept, mixParts(kept, { states, layers }, 'battle')).layers.map(l => l.name), ['Outline', 'Base']);
});

test('sliders leave skin and black alone', () => {
  const artwork = { states: moves(), layers: [newLayer('Base')] };
  const mix = { ...freshMix(null), hue: 120 };
  const parts = mixParts(mix, artwork, 'battle');
  const changed = finalColours(mix, parts, 'body');
  assert.ok(changed.has(pack(blue)));
  assert.equal(changed.has(pack(skin)), false);
  assert.equal(changed.has(pack(black)), false);
  assert.ok(finalColours({ ...mix, keepSkin: false }, parts, 'body').has(pack(skin)));
});

// A sheet in the caped layout, with the cape in boxes of its own.
function capedSheet(hair, cape) {
  const rows = [6, 4, 1, 5, 2, 2, 3, 2, 1, 1, 2, 1, 2, 1, 2, 2];
  const image = { width: 800, height: rows.length * 62 + 4, data: new Uint8ClampedArray(800 * (rows.length * 62 + 4) * 4) };
  const block = left => ({ w: 60, h: 60, rows: rows.map((n, r) => Array.from({ length: n }, (_, c) => ({ x: left + c * 62, y: 2 + r * 62, w: 60, h: 60, ink: { x: left + c * 62, y: 2 + r * 62, w: 60, h: 60, area: 900 } }))) });
  const body = block(2), overlay = block(402);
  Object.assign(overlay, { overlayOf: body, shift: { x: 0, y: 0 } });
  body.overlay = overlay;
  rows.forEach((n, r) => Array.from({ length: n }, (_, c) => {
    const drawn = pose({ hair, cape, x: r + c, y: c % 2, step: (r + c) % 5 });
    for (const [cel, { x, y }] of [[drawn.cels[0], body.rows[r][c]], [drawn.cels[1], overlay.rows[r][c]]]) {
      for (let v = 0; v < 60; v++) image.data.set(cel.subarray(v * 240, v * 240 + 240), ((y + v) * 800 + x) * 4);
    }
  }));
  return { name: 'Caped', image, blocks: [body, overlay], palettes: [], variants: [], count: 74 };
}

test('a character, another head and a borrowed cape make a valid battle sheet', () => {
  const first = capedSheet(blue, [96, 72, 48, 255]), second = capedSheet(green, [152, 24, 40, 255]);
  const person = characterFrom(first, 'battle');
  assert.equal(person.cape, true);
  assert.equal(characterFrom(first, 'overworld'), null);
  assert.deepEqual([...characterFrom(first, 'enemy').states.keys()], ['CHARACTER_IDLE']);
  const artwork = openLayers(makeFrames(animationTemplate('battle', 40, 40)));
  const mix = { ...freshMix(first), cape: false, head: second, extra: second };
  const parts = mixParts(mix, artwork, 'battle');
  assert.deepEqual(parts.layers.map(l => l.name), ['Caped cape', 'Base', 'Head from Caped']);
  assert.deepEqual(parts.kinds, ['extra', 'body', 'head']);
  const { states } = finishMix(mix, parts);
  const [idle] = states.get('CHARACTER_IDLE');
  assert.deepEqual(at(idle, -7, -41), green);
  assert.deepEqual(at(idle, -16, -15), [152, 24, 40, 255]);
  // The cape is trimmed at the feet.
  assert.equal(at(idle, -16, 1)[3] ?? 0, 0);
  const packed = packFrames(states);
  assert.deepEqual(animationIssues('battle', parseAnimation(packed.animation), packed.width, packed.height).errors, []);
});
