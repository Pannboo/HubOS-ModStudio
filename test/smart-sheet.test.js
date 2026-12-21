import assert from 'node:assert/strict';
import { test } from 'node:test';
import { backgroundKey, detectRows, fitRows, poseBounds, prepareClip, removeBackground, suggestedOrder } from '../src/smart-sheet.js';
import { animationIssues, animationTemplate, parseAnimation } from '../src/animation.js';
import { makeFrames, packFrames } from '../src/sprite-frames.js';

function sheet(width, height, colour = [0, 0, 0, 0]) {
  const data = new Uint8ClampedArray(width * height * 4);
  function rect(x, y, w, h, rgb = [220, 55, 42, 255]) {
    for (let j = y; j < y + h; j++) {
      for (let i = x; i < x + w; i++) data.set(rgb, (j * width + i) * 4);
    }
  }
  rect(0, 0, width, height, colour);
  return { data, width, height, rect };
}

test('keying handles variable greens without erasing neutral outlines or touching the original sheet', () => {
  const src = sheet(40, 30, [16, 246, 4, 255]);
  src.rect(5, 6, 17, 16, [24, 24, 24, 255]);
  src.rect(0, 9, 4, 12, [12, 242, 7, 255]);
  const key = backgroundKey(src);
  assert.deepEqual(key, [16, 246, 4]);
  const cleaned = removeBackground(src, key, 100);
  assert.equal(cleaned.data[3], 0);
  assert.equal(src.data[3], 255);
  assert.deepEqual(detectRows(cleaned), [[{ x: 5, y: 6, w: 17, h: 16, area: 272 }]]);
  assert.deepEqual(removeBackground(src, null).data, src.data);
});

test('automatic slicing preserves an extended sword across a nominal column boundary', () => {
  const src = sheet(256, 255);
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 4; x++) src.rect(18 + x * 64, 4 + y * 51, 25, 40 - (x % 2) * 4);
  }
  src.rect(160, 176, 36, 3);
  assert.equal(backgroundKey(src), null);
  const boxes = detectRows(src);
  assert.deepEqual(boxes.map(row => row.length), [4, 4, 4, 4, 4]);
  assert.equal(boxes[3][2].x + boxes[3][2].w, 196);
  const fitted = fitRows(src, boxes);
  const states = makeFrames(animationTemplate('battle', 40, 40));
  for (const [i, poses] of fitted.entries()) {
    const name = suggestedOrder[i];
    const frames = prepareClip(poses, name, 5);
    states.set(name, frames);
    for (const p of frames) {
      assert.equal(p.originy, 41);
      assert.equal(p.originx, fitted[0][0].originx);
      const bottom = p.pixels.findLastIndex((v, i) => i % 4 === 3 && v > 0);
      assert.equal(Math.floor(bottom / (p.w * 4)), p.originy);
      if (i === 2) assert(p.points.get('BUSTER').x > p.originx);
      if (i === 3) assert(p.points.has('ENDPOINT'));
    }
  }
  const packed = packFrames(states);
  assert.deepEqual(animationIssues('battle', parseAnimation(packed.animation), packed.width, packed.height).errors, []);
});

test('fixed grid separates touching sprites on a non-divisible canvas and skips empty cells', () => {
  const src = sheet(51, 29);
  src.rect(4, 2, 43, 11);
  src.rect(34, 18, 11, 9);
  assert.deepEqual(detectRows(src).map(row => row.length), [1, 1]);
  const boxes = detectRows(src, { columns: 2, lines: 2 });
  assert.deepEqual(boxes.map(row => row.length), [2, 1]);
  assert.equal(boxes[0][0].w + boxes[0][1].w, 43);
  assert.throws(() => detectRows(src, { columns: 0, lines: 1 }), /whole numbers/);
  assert.throws(() => detectRows(src, { columns: 40, lines: 40 }), /128/);
  assert.throws(() => detectRows(sheet(3, 3)), /No sprites/);
  assert.throws(() => fitRows(src, boxes, 0), /height/);
});

test('pixel art reduces all rows to one palette with crisp edges and leaves the source intact', () => {
  const src = sheet(32, 68);
  for (let row = 0; row < 2; row++) {
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        src.rect(x, row * 36 + y, 1, 1, [x * 8, y * 8, row * 255, x === 0 ? 100 : 255]);
      }
    }
  }
  const source = src.data.slice();
  const boxes = detectRows(src);
  const poses = fitRows(src, boxes, 16, 'pixel').flat();
  const colours = new Set();
  for (const pose of poses) {
    assert.equal(poseBounds(pose).w, 16);
    assert.equal(poseBounds(pose).h, 16);
    const data = pose.pixels;
    for (let i = 0; i < data.length; i += 4) {
      assert([0, 255].includes(data[i + 3]));
      if (data[i + 3]) colours.add(data.slice(i, i + 3).join(','));
    }
  }
  assert(colours.size > 1 && colours.size <= 32);
  assert.deepEqual(poses, fitRows(src, boxes, 16, 'pixel').flat());
  assert.deepEqual(src.data, source);
  assert.deepEqual(fitRows(src, boxes, 32, 'pixel'), fitRows(src, boxes, 32, 'nearest'));
  assert.deepEqual(fitRows(src, boxes, 16, false), fitRows(src, boxes, 16, 'nearest'));
  assert.deepEqual(fitRows(src, boxes, 16, true), fitRows(src, boxes, 16, 'smooth'));
});

test('pixel art retains a narrow high-contrast line missed by point sampling', () => {
  const src = sheet(32, 32, [240, 240, 240, 255]);
  src.rect(12, 0, 2, 32, [10, 10, 10, 255]);
  const boxes = detectRows(src);
  function line(mode) {
    const [[pose]] = fitRows(src, boxes, 8, mode);
    const { x, y } = poseBounds(pose);
    return pose.pixels[((y + 4) * pose.w + x + 3) * 4];
  }
  assert(line('pixel') < line('smooth'));
  assert(line('smooth') < line('nearest'));
});

test('fitting shares scale across poses, keeps alpha, and supplies missing attack frames and points', () => {
  const src = sheet(250, 100);
  src.rect(10, 3, 25, 80);
  src.rect(105, 15, 35, 40);
  src.rect(180, 6, 40, 80);
  for (const smooth of [true, false]) {
    const [row] = fitRows(src, detectRows(src), 40, smooth);
    assert.deepEqual(row.map(p => p.height), [40, 20, 40]);
    assert.equal(row[0].pixels[3], 0);
    for (const [state, count, point] of [['CHARACTER_THROW', 5, 'HAND'], ['CHARACTER_SHOOT', 4, 'BUSTER'], ['BUSTER', 4, 'ENDPOINT']]) {
      const frames = prepareClip(row, state, 3);
      assert.equal(frames.length, count);
      assert.equal(frames[3].pixels, frames[2].pixels);
      for (const frame of frames) {
        const { x, y } = frame.points.get(point);
        assert(x >= 0 && x < frame.w && y >= 0 && y < frame.h);
        assert.equal(frame.ticks, 3);
      }
    }
    assert.throws(() => prepareClip(row, 'CHARACTER_IDLE', 0), /game frames/);
  }
});
