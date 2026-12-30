import test from 'node:test';
import assert from 'node:assert/strict';
import {
  animationIssues,
  animationTemplate,
  overworldStates,
  parseAnimation,
  singleOverworldPose,
  stillWarning,
} from '../src/animation.js';
import { directions, generateWalker, walkerLayers, walkerSource } from '../src/overworld.js';
import { makeFrames, packFrames } from '../src/sprite-frames.js';
import { encodeLayers, openLayers } from '../src/sprite-layers.js';
import { poseBounds, trimStrayPixels } from '../src/smart-sheet.js';
import { animationFrame, moveWalker } from '../src/walking-map.js';

function drawing() {
  const w = 24,
    h = 40,
    pixels = new Uint8ClampedArray(w * h * 4);
  for (let y = 2; y < 38; y++)
    for (let x = 4; x < 20; x++) {
      const colour = y < 18 ? [190, 50, 75] : [40, 110, 160];
      pixels.set([...colour, 255], (y * w + x) * 4);
    }
  return { w, h, pixels };
}

test('the walker samples colours and keeps facial details off the back', () => {
  const pose = drawing();
  const src = walkerSource(pose);
  assert.equal(src.shell, '#be324b');
  assert.equal(src.suit, '#286ea0');
  const first = generateWalker(src);
  for (let y = 9; y < 14; y++) for (let x = 8; x < 16; x++) pose.pixels.set([245, 255, 110, 255], (y * pose.w + x) * 4);
  const changed = generateWalker(src);
  assert.deepEqual(first.get('IDLE_U')[0].pixels, changed.get('IDLE_U')[0].pixels);
  assert.notDeepEqual(first.get('IDLE_D')[0].pixels, changed.get('IDLE_D')[0].pixels);
  assert.notDeepEqual(first.get('IDLE_D')[0].pixels, generateWalker(src, { visor: true }).get('IDLE_D')[0].pixels);
  assert.throws(() => walkerSource({ w: 4, h: 4, pixels: new Uint8ClampedArray(64) }), /visible/);
});

test('each size has eight rendered views, grounded steps and distinct running motion', () => {
  for (const size of [30, 34, 38]) {
    const states = generateWalker(walkerSource(drawing()), { size });
    assert.deepEqual([...states.keys()], overworldStates);
    for (const action of ['IDLE', 'WALK', 'RUN']) {
      const views = new Set();
      for (const direction of directions) {
        const frames = states.get(action + '_' + direction);
        views.add(Buffer.from(frames[0].pixels).toString('base64'));
        assert.ok(frames.length >= 2);
        assert.notDeepEqual(frames[0].pixels, frames[1].pixels);
        for (const f of frames) {
          assert.ok(!f.flipX && !f.flipY);
          const bounds = poseBounds(f);
          assert.ok(bounds.x > 0 && bounds.y >= 0 && bounds.x + bounds.w < f.w && bounds.y + bounds.h < f.h);
          assert.equal(f.originx, 22);
          assert.equal(f.originy, 42);
          assert.equal(f.cels.length, 2);
        }
      }
      assert.equal(views.size, 8);
    }
    assert.ok(states.get('RUN_D')[0].ticks < states.get('WALK_D')[0].ticks);
    assert.notDeepEqual(states.get('RUN_R')[0].pixels, states.get('WALK_R')[0].pixels);
  }
});

test('overworld PNG layout, animation text and editable layers round trip', () => {
  const states = generateWalker(walkerSource(drawing()));
  const { animation, sprites, width, height } = packFrames(states);
  assert.deepEqual(animationIssues('overworld', parseAnimation(animation), width, height), {
    errors: [],
    warnings: [],
  });
  const unpacked = makeFrames(animation, (x, y) => sprites.find((s) => s.x === x && s.y === y).pixels);
  const { states: edited } = openLayers(unpacked, encodeLayers(states, walkerLayers, []));
  for (const [name, frames] of states)
    frames.forEach((frame, i) => {
      assert.deepEqual(edited.get(name)[i].pixels, frame.pixels);
      assert.equal(edited.get(name)[i].ticks, frame.ticks);
    });
});

test('walking map normalises diagonals, runs faster and stops at the edge facing the last direction', () => {
  const start = { x: 120, y: 90, state: 'IDLE_D', elapsed: 0 };
  const moves = [
    [0, 1],
    [1, 1],
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, -1],
    [-1, 0],
    [-1, 1],
  ];
  moves.forEach(([dx, dy], i) => {
    const walk = moveWalker(start, dx, dy, false, 0.1);
    const run = moveWalker(start, dx, dy, true, 0.1);
    assert.equal(walk.state, 'WALK_' + directions[i]);
    assert.equal(run.state, 'RUN_' + directions[i]);
    assert.equal(moveWalker(run, 0, 0, true, 0.1).state, 'IDLE_' + directions[i]);
    assert.ok(Math.abs(Math.hypot(walk.x - start.x, walk.y - start.y) - 2.4) < 1e-6);
    assert.ok(Math.hypot(run.x - start.x, run.y - start.y) > 5);
  });
  const wall = moveWalker(start, 1, 0, true, 8);
  assert.equal(moveWalker(wall, 1, 0, true, 0.1).state, 'IDLE_R');
  const frames = [{ ticks: 5 }, { ticks: 3 }];
  assert.equal(animationFrame(frames, 5), frames[1]);
  assert.equal(animationFrame(frames, 8), frames[0]);
});

test('a full set of 24 static frames warns without rejecting an intentional still', () => {
  const template = animationTemplate('overworld', 390, 390);
  const parsed = parseAnimation(template);
  assert.equal(parsed.states.size, 24);
  assert.deepEqual(animationIssues('overworld', parsed, 390, 390), { errors: [], warnings: [stillWarning] });
  assert.equal(singleOverworldPose(parseAnimation(template.replace('8f', '12f'))), true);
  assert.equal(singleOverworldPose(parseAnimation(template.replace('flipx="0"', 'flipx="1"'))), false);
  assert.equal(singleOverworldPose(parseAnimation(template.replace('x="0"', 'x="12"'))), false);
  parsed.states.delete('WALK_D');
  assert.equal(singleOverworldPose(parsed), false);
  assert.ok(animationIssues('overworld', parsed, 390, 390).errors.length);
});

test('two remote marks do not distort a 390px standing pose or erase nearby details', () => {
  const data = new Uint8ClampedArray(390 * 390 * 4);
  const ink = (x, y) => (data[(y * 390 + x) * 4 + 3] = 255);
  for (let y = 330; y < 379; y++) for (let x = 180; x < 214; x++) ink(x, y);
  ink(22, 249);
  ink(22, 250);
  ink(176, 340);
  const image = { data, width: 390, height: 390 };
  const bounds = ({ data, width, height }) => poseBounds({ pixels: data, w: width, h: height });
  const original = data.slice();
  const cleaned = trimStrayPixels(image);
  assert.equal(bounds(cleaned).w, 38);
  assert.equal(bounds(cleaned).h, 49);
  assert.equal(bounds(cleaned).area, 34 * 49 + 1);
  assert.deepEqual(data, original);
  assert.equal(trimStrayPixels(cleaned), cleaned);
  // A larger detached accessory or a second pose must not be removed.
  for (let y = 251; y < 259; y++) ink(22, y);
  assert.equal(trimStrayPixels(image), image);
});

test('a side-facing drawing keeps the original facing and mirrors the opposite profile', () => {
  const pose = drawing();
  for (let y = 5; y < 13; y++) for (let x = 14; x < 20; x++) pose.pixels.set([235, 180, 15, 255], (y * pose.w + x) * 4);
  const src = walkerSource(pose);
  const right = generateWalker(src, { facing: 'right' });
  const left = generateWalker(src, { facing: 'left' });
  const head = (states, dir) => states.get('IDLE_' + dir)[0].cels[1];
  assert.deepEqual(head(right, 'R'), head(left, 'L'));
  assert.deepEqual(head(right, 'L'), head(left, 'R'));
  assert.notDeepEqual(head(right, 'R'), head(right, 'L'));
  assert.notDeepEqual(head(right, 'D'), head(right, 'U'));
});

test('the chin guide sets head proportions and resizing keeps the crown and feet aligned', () => {
  const src = walkerSource(drawing(), 33);
  const options = { size: 38, facing: 'right' };
  const normal = generateWalker(src, options);
  const small = generateWalker(src, { ...options, headPercent: 24 });
  const large = generateWalker(src, { ...options, headPercent: 48 });
  const head = (states, dir) => {
    const f = states.get('IDLE_' + dir)[0];
    return poseBounds({ ...f, pixels: f.cels[1] });
  };
  assert.equal(head(normal, 'R').h, 13);
  assert.ok(head(normal, 'D').w < head(normal, 'R').w);
  for (const dir of directions) {
    assert.ok(head(small, dir).w < head(large, dir).w);
    assert.ok(head(small, dir).h < head(large, dir).h);
    assert.equal(head(small, dir).y, head(large, dir).y);
  }
  for (const [state, frames] of small) frames.forEach((frame, i) => {
    const other = large.get(state)[i];
    assert.equal(frame.originy, other.originy);
    const bounds = poseBounds(frame), otherBounds = poseBounds(other);
    assert.equal(bounds.y + bounds.h, otherBounds.y + otherBounds.h);
  });
});
