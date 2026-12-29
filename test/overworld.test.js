import test from 'node:test';
import assert from 'node:assert/strict';
import { animationIssues, overworldStates, parseAnimation } from '../src/animation.js';
import { directions, generateWalker, walkerLayers, walkerSource } from '../src/overworld.js';
import { makeFrames, packFrames } from '../src/sprite-frames.js';
import { encodeLayers, openLayers } from '../src/sprite-layers.js';
import { poseBounds } from '../src/smart-sheet.js';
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
