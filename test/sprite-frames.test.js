import assert from 'node:assert/strict';
import { test } from 'node:test';
import { animationIssues, parseAnimation } from '../src/animation.js';
import {
  drawLine, fillEmptyPoses, fillRegion, frameFromTemplate, makeFrames, packFrames,
  readColor, recolorFrames, resizeFrame, reusePose, rgba,
} from '../src/sprite-frames.js';

test('a beginner can draw idle, reuse it across the core states, and pack a valid sheet', () => {
  const frames = makeFrames(frameFromTemplate('battle').source);
  const original = frames.get('CHARACTER_IDLE')[0];
  const idle = { ...original, pixels: original.pixels.slice() };
  drawLine(idle, { x: 12, y: 10 }, { x: 20, y: 14 }, rgba('#426bd3'));
  frames.set('CHARACTER_IDLE', [idle, original]);
  const filled = fillEmptyPoses(frames, idle);
  assert.notEqual(filled, frames);
  assert.equal(filled.get('CHARACTER_MOVE')[0].pixels, idle.pixels);
  assert.equal(filled.get('BUSTER')[0].blank, true);
  assert.deepEqual(filled.get('CHARACTER_SHOOT')[0].points, frames.get('CHARACTER_SHOOT')[0].points);
  const packed = packFrames(filled);
  assert.equal(packed.sprites.length, 1);
  const parsed = parseAnimation(packed.animation);
  assert.deepEqual(animationIssues('battle', parsed, packed.width, packed.height), { errors: [], warnings: [] });
});

test('recolor and fill preserve transparency and avoid changing a shared source pose', () => {
  const red = rgba('#ff0000');
  const blue = rgba('#0000ff');
  const pose = { w: 3, h: 2, pixels: new Uint8ClampedArray(24) };
  drawLine(pose, { x: 1, y: 0 }, { x: 1, y: 1 }, red);
  fillRegion(pose, 0, 0, blue);
  assert.deepEqual(readColor(pose, 0, 1), blue);
  assert.equal(readColor(pose, 2, 1)[3], 0);
  const states = new Map([['IDLE', [pose, pose]]]);
  const changed = recolorFrames(states, red, blue).get('IDLE');
  assert.equal(changed[0].pixels, changed[1].pixels);
  assert.deepEqual(readColor(changed[0], 1, 0), blue);
  assert.deepEqual(readColor(pose, 1, 0), red);
});

test('copy, resize and atlas packing retain timing, attachment offsets and flips', () => {
  const red = rgba('#ff0000');
  const base = { w: 2, h: 2, originx: 0, originy: 0, pixels: new Uint8ClampedArray(16), points: new Map(), ticks: 12 };
  drawLine(base, { x: 0, y: 0 }, { x: 1, y: 1 }, red);
  const source = resizeFrame(base, 3, 3, 1, 1);
  assert.deepEqual(readColor(source, 2, 2), red);
  const target = { ...base, ticks: 6, originx: 5, originy: 7, flipX: true, points: new Map([['HAND', { x: 6, y: 8 }]]) };
  const pasted = reusePose(source, target);
  const packed = packFrames(new Map([['SPECIAL', [pasted]]]));
  const [parsed] = parseAnimation(packed.animation).states.get('SPECIAL');
  assert.deepEqual(parsed.points.get('HAND'), { x: 1, y: 1 });
  assert.equal(parsed.flipX, true);
  assert.equal(parsed.ticks, 6);
  assert.equal(parsed.w, 3);
});
