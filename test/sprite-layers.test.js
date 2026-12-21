import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readColor, rgba } from '../src/sprite-frames.js';
import {
  composite, encodeLayers, newLayer, openLayers, paletteFrom, redrawSheet, resizeLayers, selectionPixels, stroke,
} from '../src/sprite-layers.js';

const red = rgba('#ff0000');
const blue = rgba('#0000ff');

test('layer order, visibility and opacity affect the flattened PNG without modifying the cells', () => {
  const pose = { w: 1, h: 1, cels: [red, blue] };
  const layers = [newLayer('Body'), { ...newLayer('Visor'), opacity: 50 }];
  assert.deepEqual([...composite(pose, layers)], [128, 0, 128, 255]);
  layers[1].visible = false;
  assert.deepEqual(composite(pose, layers), red);
  const resized = resizeLayers(pose, layers, 3, 2);
  assert.deepEqual(readColor(resized, 0, 0), red);
  assert.deepEqual(resized.cels[1].slice(0, 4), blue);
  assert.deepEqual([...pose.cels[1]], [0, 0, 255, 255]);
  layers[0].visible = false;
  assert.deepEqual([...composite(pose, layers)], [0, 0, 0, 0]);
});

test('editable layers preserve hidden pixels and timing, share duplicate cells and reject stale references', () => {
  const layers = [newLayer('Body'), { ...newLayer('Wings'), visible: false, locked: true }];
  const first = { w: 1, h: 1, pixels: red, ticks: 6 };
  const second = { ...first, ticks: 2 };
  const poses = new Map([['IDLE', [{ ...first, cels: [red, blue] }, { ...second, cels: [red, null] }]]]);
  const raw = new Map([['IDLE', [first, second]]]);
  const data = JSON.parse(JSON.stringify(encodeLayers(poses, layers, ['#abcdef'])));
  assert.equal(data.bitmaps.length, 2);
  const restored = openLayers(raw, data);
  assert.deepEqual(restored.states, poses);
  assert.equal(restored.states.get('IDLE')[0].cels[0], restored.states.get('IDLE')[1].cels[0]);
  assert.deepEqual(restored.palette, ['#abcdef']);
  assert.deepEqual(restored.layers, layers);
  data.frames[0][0] = 9;
  assert.throws(() => openLayers(raw, data), /Layer data/);
  data.frames[0][0] = 0;
  data.layers[0].opacity = -1;
  assert.throws(() => openLayers(raw, data), /Layer data/);
});

test('mirrored drawing, shape outlines and selection moves stay within frame bounds', () => {
  const frame = { w: 9, h: 7, pixels: new Uint8ClampedArray(9 * 7 * 4) };
  stroke(frame, { x: 0, y: 0 }, { x: 1, y: 1 }, red, 'rectangle', 1, true, true);
  for (const x of [0, 1, 7, 8]) for (const y of [0, 1, 5, 6]) assert.deepEqual(readColor(frame, x, y), red);
  stroke(frame, { x: 2, y: 1 }, { x: 6, y: 5 }, blue, 'ellipse', 1, false, false);
  assert.equal(readColor(frame, 4, 3)[3], 0);
  assert.deepEqual(readColor(frame, 6, 3), blue);
  assert.deepEqual(paletteFrom(frame), ['#ff0000', '#0000ff']);
  const box = { left: 0, right: 1, top: 0, bottom: 1 };
  for (const copy of [false, true]) {
    const pixels = selectionPixels(frame, box, 4, 3, copy);
    assert.equal(pixels[3], copy ? 255 : 0);
    assert.deepEqual(readColor({ ...frame, pixels }, 4, 3), red);
  }
  assert.deepEqual(readColor(frame, 0, 0), red);
});

test('recompositing reused poses keeps shared cells compact and preserves per-frame timing', () => {
  const layers = [{ ...newLayer('Body'), opacity: 50 }, newLayer('Outline')];
  const pose = { w: 1, h: 1, pixels: red, cels: [red, null], ticks: 3 };
  const input = new Map([['RUN', [pose, pose, { ...pose, ticks: 9 }]]]);
  const loaded = openLayers(input, encodeLayers(input, layers, []));
  const [first, second, last] = redrawSheet(loaded.states, layers).get('RUN');
  assert.equal(first.pixels, second.pixels);
  assert.equal(first.pixels, last.pixels);
  assert.equal(first.pixels[3], 128);
  assert.equal(last.ticks, 9);
});
