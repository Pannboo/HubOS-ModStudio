import assert from 'node:assert/strict';
import { test } from 'node:test';
import { animationIssues, animationTemplate, parseAnimation } from '../src/animation.js';
import { applyTheme, countColours, fromLch, groupColours, hexRgb, pack, recolourSheet, shiftGroup, swapPalette, themes, toLch, unpack } from '../src/recolour.js';
import { scanSheet } from '../src/sheet-scan.js';
import { makeFrames, packFrames, readColor } from '../src/sprite-frames.js';
import { newLayer, openLayers } from '../src/sprite-layers.js';
import { addLayer, anchorFor, applyPreset, buildFrames, cutPart, findPreset, findVariants, insideOutline, layerParts, movePart, stretchFrames } from '../src/sprite-parts.js';

const magenta = [255, 0, 255, 255];
const skin = [232, 152, 128, 255], blue = [16, 112, 184, 255], navy = [16, 48, 144, 255], red = [168, 0, 40, 255], gold = [248, 168, 24, 255];

function sheet(width, height, fill = [0, 0, 0, 0]) {
  const data = new Uint8ClampedArray(width * height * 4);
  const rect = (x, y, w, h, colour) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) data.set(colour, (j * width + i) * 4);
  };
  rect(0, 0, width, height, fill);
  // Outlined boxes share their borders, as game rips do.
  const box = (x, y, w, h) => {
    rect(x, y, w + 2, 1, magenta); rect(x, y + h + 1, w + 2, 1, magenta);
    rect(x, y, 1, h + 2, magenta); rect(x + w + 1, y, 1, h + 2, magenta);
  };
  return { width, height, data, rect, box };
}

function navi(src, x, y, armour = blue) {
  src.rect(x + 6, y, 8, 8, armour);
  src.rect(x + 9, y + 3, 2, 2, red);
  src.rect(x + 7, y + 8, 6, 3, skin);
  src.rect(x + 5, y + 11, 10, 10, navy);
  src.rect(x + 4, y + 21, 4, 10, armour);
  src.rect(x + 12, y + 21, 4, 10, armour);
}

const bodyRows = [1, 9, 1, 2, 2, 4, 8, 4, 8, 4, 1, 4, 4, 2, 4, 1, 4];

// Body boxes on the left. Slightly larger helmet boxes sit on the right.
function boxed() {
  const src = sheet(1000, 17 * 53 + 90);
  bodyRows.forEach((count, r) => {
    for (let c = 0; c < count; c++) {
      const y = 5 + r * 49, x = 8 + c * 41, bob = c % 2;
      src.box(x, y, 40, 48);
      navi(src, x + 11, y + 6 + bob);
      const hx = 500 + c * 45, hy = 5 + r * 53;
      src.box(hx, hy, 44, 52);
      if (r === 3 && c === 0) continue;
      // Drawn 2 pixels further in, because its box is 4 pixels larger.
      src.rect(hx + 11 + 6 + 2, hy + 6 + bob + 2, 8, 4, gold);
      src.rect(hx + 11 + 9 + 2, hy + 6 + bob + 3 + 2, 2, 2, red);
    }
  });
  const y = 17 * 53 + 30;
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 15; i++) src.rect(20 + i * 8, y + row * 9, 8, 8, [16 + i * 14, row * 90, 200 - i * 9, 255]);
  }
  return src;
}

test('outlined boxes keep every pose, pair a helmet set and measure how it lines up', () => {
  const src = boxed();
  const before = src.data.slice();
  const scan = scanSheet(src);
  assert.equal(scan.boxed, true);
  const [body, helmet] = scan.blocks;
  assert.deepEqual(body.rows.map(r => r.length), bodyRows);
  assert.deepEqual([body.w, body.h, helmet.w, helmet.h], [40, 48, 44, 52]);
  assert.equal(helmet.overlayOf, body);
  assert.deepEqual(helmet.shift, { x: -2, y: -2 });
  assert.equal(helmet.rows[3][0].ink, null);
  assert.deepEqual(src.data, before);
  assert.equal(scan.palettes.length, 2);
  assert.equal(scan.palettes[0].colours.length, 15);
  assert.deepEqual(scan.palettes[1].colours[1], [30, 90, 191]);
});

test('a known layout fills every battle animation with the helmet on its own layer', () => {
  const scan = scanSheet(boxed());
  const preset = findPreset(scan, 'battle');
  assert.equal(findPreset(scan, 'overworld'), null);
  const base = openLayers(makeFrames(animationTemplate('battle', 40, 40)));
  const made = applyPreset(preset, scan, base, 'Test');
  assert.deepEqual(made.layers.map(l => l.name), ['Base', 'Test overlay']);
  assert.equal(made.states.get('CHARACTER_MOVE').length, 4);
  // This helmet box is empty, so that frame has no helmet.
  assert.equal(made.states.get('CHARACTER_MOVE')[2].cels[1], null);
  const [idle] = made.states.get('CHARACTER_IDLE');
  // The helmet emblem covers the matching emblem on the body.
  for (const cel of idle.cels) assert.deepEqual([...cel.slice((((idle.originy - 26) * idle.w) + idle.originx) * 4, (((idle.originy - 26) * idle.w) + idle.originx) * 4 + 4)], red);
  const packed = packFrames(made.states);
  assert.deepEqual(animationIssues('battle', parseAnimation(packed.animation), packed.width, packed.height).errors, []);
});

test('walking sheets cover all 24 overworld states and mirror the left-facing ones', () => {
  const src = sheet(270, 11 * 49 + 20);
  [1, 1, 1, 1, 1, 6, 6, 6, 6, 6].forEach((count, r) => {
    for (let c = 0; c < count; c++) { src.box(5 + c * 41, 5 + r * 49, 40, 48); navi(src, 16 + c * 41, 12 + r * 49); }
  });
  const scan = scanSheet(src);
  const { states } = applyPreset(findPreset(scan, 'overworld'), scan, { states: new Map(), layers: [newLayer('Base')] }, 'Walk');
  assert.equal(states.size, 24);
  assert.equal(states.get('RUN_DL').length, 6);
  assert.equal(states.get('WALK_L')[0].flipX, true);
  assert.equal(states.get('WALK_R')[0].flipX, false);
  const packed = packFrames(states);
  assert.deepEqual(animationIssues('overworld', parseAnimation(packed.animation), packed.width, packed.height).errors, []);
});

test('loose poses on a flat colour are grouped into rows, ignoring credits and near-background shades', () => {
  const back = [200, 248, 192, 255], pale = [208, 248, 200, 255];
  const src = sheet(420, 200, back);
  for (let r = 0; r < 2; r++) for (let c = 0; c < 5; c++) navi(src, 10 + c * 40, 10 + r * 50, c === 4 ? gold : blue);
  src.rect(25, 40, 4, 1, pale);
  src.rect(220, 20, 6, 5, gold);
  src.rect(250, 110, 150, 80, [255, 255, 255, 255]);
  const scan = scanSheet(src);
  assert.equal(scan.boxed, false);
  const [block] = scan.blocks;
  assert.deepEqual(block.rows.map(r => r.length), [6, 5]);
  const first = cutPart(scan, block, block.rows[0][0]);
  assert.equal(first.h, 31);
  assert(first.pixels.some((v, i) => i % 4 === 0 && v === 208), 'a pale pixel close to the backdrop is kept');
  assert.throws(() => scanSheet(sheet(60, 60)), /No separate sprites/);
  assert.throws(() => scanSheet({ width: 9000, height: 2, data: new Uint8ClampedArray(72000) }), /8192/);
});

test('cut parts keep their place relative to the feet, and can be flipped, moved and swapped', () => {
  const scan = scanSheet(boxed());
  const [body] = scan.blocks;
  const cell = body.rows[0][0];
  const anchor = anchorFor(scan, body);
  const outline = [[0, 0], [40, 0], [40, 13], [0, 13]];
  const head = cutPart(scan, body, cell, { outline });
  assert.deepEqual([head.w, head.h], [8, 8]);
  assert.equal(head.y + anchor.y, 5);
  const rest = cutPart(scan, body, cell, { outline, remove: true });
  assert.equal(rest.h, 23);
  assert.equal(cutPart(scan, body, cell, { outline: [[0, 0], [2, 0], [2, 2]] }), null);
  assert(insideOutline(outline, 5, 5) && !insideOutline(outline, 5, 20));
  const flipped = movePart(movePart(head, { flip: true }), { flip: true });
  assert.deepEqual([flipped.x, flipped.pixels], [head.x, head.pixels]);

  // A part that sticks out enlarges the canvas without moving the feet.
  let layers = [newLayer('Base')];
  const frames = buildFrames([[cutPart(scan, body, cell)]], { state: 'CHARACTER_SHOOT', ticks: 5 });
  assert.equal(frames.length, 4);
  let states = new Map([['CHARACTER_SHOOT', frames]]);
  let index;
  ({ states, layers, index } = addLayer(states, layers, 'Hat', true));
  assert.equal(index, 0);
  const [old] = frames;
  const [placed] = layerParts(states.get('CHARACTER_SHOOT'), layers, index, [movePart(head, { x: -30, y: -20 })]);
  assert(placed.w > old.w && placed.h > old.h);
  const grown = [placed.originx - old.originx, placed.originy - old.originy];
  assert.deepEqual(placed.points.get('BUSTER'), { x: old.points.get('BUSTER').x + grown[0], y: old.points.get('BUSTER').y + grown[1] });
  assert.deepEqual(readColor(placed, placed.originx, placed.originy - 12), readColor(old, old.originx, old.originy - 12));
  // Replacing the layer removes the earlier hat entirely.
  const [swapped] = layerParts([placed], layers, index, [null]);
  assert.equal(swapped.cels[0], null);
  assert.equal(stretchFrames([old], 6).length, 6);
  assert.throws(() => layerParts([old], [newLayer('Base')], 0, [movePart(head, { x: 600 })]), /512/);
});

test('recolouring keeps shading order, transparency and unselected layers', () => {
  for (const rgb of [[248, 168, 24], [16, 48, 144], [0, 0, 0], [255, 255, 255]]) {
    assert(fromLch(toLch(rgb)).every((v, i) => Math.abs(v - rgb[i]) <= 1));
  }
  const ramp = [[16, 48, 144], [16, 80, 160], [16, 112, 184], [24, 152, 208]];
  const pixels = new Uint8ClampedArray([...ramp, [232, 152, 128], [192, 112, 80], [16, 16, 16]].flatMap(rgb => [...rgb, 255]).concat([9, 9, 9, 0]));
  const layers = [newLayer('Body'), newLayer('Cape')];
  const states = new Map([['IDLE', [{ w: 8, h: 1, pixels, cels: [pixels, pixels], ticks: 3 }]]]);
  const groups = groupColours(countColours(states, () => true));
  assert.deepEqual(groups.map(g => g.name).sort(), ['Black, grey and white', 'Blue', 'Skin tones']);
  const armour = groups.find(g => g.name === 'Blue');
  const swaps = shiftGroup(armour, hexRgb('#e2402f'));
  assert.deepEqual(unpack(swaps.get(armour.base.value)).map(v => Math.round(v / 4)), hexRgb('#e2402f').map(v => Math.round(v / 4)));
  const lightness = ramp.map(rgb => toLch(unpack(swaps.get(pack(rgb)))).l);
  assert.deepEqual(lightness, lightness.toSorted((a, b) => a - b));
  for (const [, ...theme] of themes) {
    const themed = applyTheme(groups, theme);
    assert.equal(themed.has(pack([232, 152, 128])), false);
    assert.equal(themed.has(pack([16, 16, 16])), false);
    assert.equal(new Set(ramp.map(rgb => themed.get(pack(rgb)))).size, 4);
  }
  const [done] = recolourSheet(states, layers, swaps, (_, i) => i === 0).get('IDLE');
  assert.equal(done.cels[1], pixels);
  assert.notDeepEqual(done.cels[0].slice(0, 3), pixels.slice(0, 3));
  assert.deepEqual([...done.cels[0].slice(-4)], [9, 9, 9, 0]);
  assert.equal(done.ticks, 3);
  assert.deepEqual([...swapPalette([[1, 2, 3], null, [4, 5, 6]], [[7, 8, 9], [1, 1, 1], null])], [[pack([1, 2, 3]), pack([7, 8, 9])]]);
});

test('the same pose in other colours becomes a reusable colour swap', () => {
  const src = sheet(120, 40);
  const shades = [[16, 48, 144], [16, 80, 160], [16, 112, 184], [24, 152, 208], [24, 224, 176], [240, 200, 0]];
  shades.forEach(([r, g, b], i) => {
    src.rect(10 + i * 3, 5, 3, 20, [r, g, b, 255]);
    src.rect(60 + i * 3, 5, 3, 20, [b, g, r, 255]);
  });
  const variants = findVariants(scanSheet(src));
  assert.equal(variants.length, 1);
  assert.deepEqual(variants[0].from[0], shades[0]);
  assert.deepEqual(variants[0].to[0], [144, 48, 16]);
});
