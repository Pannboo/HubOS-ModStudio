import test from 'node:test';
import assert from 'node:assert/strict';
import { animationIssues, overworldStates, parseAnimation } from '../src/animation.js';
import {
  chooseReference,
  detectJoints,
  isolateSprite,
  originalLayers,
  originalWalker,
  restoreRig,
  saveRig,
  splitSprite,
} from '../src/original-walker.js';
import { packFrames } from '../src/sprite-frames.js';
import { encodeLayers, openLayers, composite } from '../src/sprite-layers.js';
import { poseBounds } from '../src/smart-sheet.js';

function figure(colour = 145) {
  const width = 38,
    height = 48,
    data = new Uint8ClampedArray(width * height * 4);
  function rect(x, y, w, h, alpha = 255) {
    for (let v = y; v < y + h; v++)
      for (let u = x; u < x + w; u++) data.set([colour, v + 20, u + 50, alpha], 4 * (v * width + u));
  }
  rect(12, 5, 14, 13);
  rect(26, 8, 3, 5, 144);
  rect(13, 18, 12, 11);
  rect(9, 19, 4, 9);
  rect(25, 19, 4, 10);
  rect(12, 29, 5, 12);
  rect(20, 29, 5, 12);
  rect(9, 39, 8, 4);
  rect(20, 39, 8, 4);
  const pose = isolateSprite({ width, height, data });
  return { pose, joints: detectJoints(pose) };
}
function compareCrop(frame, pose, flipped = false) {
  const box = poseBounds(frame);
  assert.deepEqual([box.w, box.h], [pose.w, pose.h]);
  for (let y = 0; y < pose.h; y++)
    for (let x = 0; x < pose.w; x++) {
      const a = 4 * (y * pose.w + x),
        b = 4 * ((y + box.y) * frame.w + box.x + (flipped ? pose.w - 1 - x : x));
      assert.deepEqual(frame.pixels.subarray(b, b + 4), pose.pixels.subarray(a, a + 4));
    }
}
test('a cleaned cutout keeps its pixel grid, transparency and exact first standing pose', () => {
  const rig = figure();
  assert.deepEqual([rig.pose.w, rig.pose.h], [20, 38]);
  assert.equal(rig.joints.length, 14);
  const parts = splitSprite(rig.pose, rig.joints);
  parts.forEach((part, i) => assert.equal(part >= 0, !!rig.pose.pixels[4 * i + 3]));
  const states = originalWalker(new Map([['R', rig]]));
  compareCrop(states.get('IDLE_R')[0], rig.pose);
  compareCrop(states.get('IDLE_L')[0], rig.pose, true);
});
test('a supplied opposite view overrides mirroring and survives editable project JSON', () => {
  const views = new Map([
    ['R', figure()],
    ['L', figure(83)],
    ['U', figure(211)],
  ]);
  const saved = saveRig(views, 'R', 0.85);
  const copy = restoreRig(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(copy, views);
  assert.equal(chooseReference(copy, 'UL').kind, 'Estimated');
  assert.equal(chooseReference(copy, 'L').kind, 'Drawn');
  const states = originalWalker(copy, saved.strength);
  for (const [dir, rig] of views) compareCrop(states.get('IDLE_' + dir)[0], rig.pose);
  copy.get('R').joints[0].x++;
  assert.notEqual(copy.get('R').joints[0].x, saved.drawings[0].joints[0].x);
  copy.delete('L');
  assert.equal(chooseReference(copy, 'L').kind, 'Mirrored');
});
test('joint changes and stride affect motion without changing the standing pixels', () => {
  const rig = figure(),
    views = new Map([['D', rig]]);
  const short = originalWalker(views, 0.6),
    long = originalWalker(views, 1.25);
  assert.notDeepEqual(short.get('RUN_R')[2].pixels, long.get('RUN_R')[2].pixels);
  rig.joints[11] = { x: 18, y: 14 };
  const moved = originalWalker(views, 0.6);
  assert.notDeepEqual(short.get('WALK_R')[0].cels[9], moved.get('WALK_R')[0].cels[9]);
  compareCrop(moved.get('IDLE_D')[0], rig.pose);
});
test('all generated actions pack, validate and reopen with editable parts', () => {
  const states = originalWalker(new Map([['R', figure()]]));
  assert.deepEqual([...states.keys()], overworldStates);
  const packed = packFrames(states);
  assert.deepEqual(animationIssues('overworld', parseAnimation(packed.animation), packed.width, packed.height), {
    errors: [],
    warnings: [],
  });
  const encoded = encodeLayers(states, originalLayers, []);
  const { states: restored, layers } = openLayers(states, encoded);
  assert.equal(encoded.frames.length, 144);
  assert.equal(layers.length, 11);
  for (const [name, frames] of restored) {
    assert.equal(frames.length, name.startsWith('IDLE') ? 2 : 8);
    assert.ok(frames.some((f) => f.pixels.some((v, i) => v !== frames[0].pixels[i])));
    for (const frame of frames) {
      const box = poseBounds(frame);
      assert.ok(box.x > 0 && box.x + box.w < frame.w && box.y > 0 && box.y + box.h < frame.h);
      assert.deepEqual(composite(frame, layers), frame.pixels);
    }
  }
});
test('reject invalid drawings and discard broken rig metadata without loading oversized bitmaps', () => {
  assert.throws(() => isolateSprite({ width: 2, height: 4, data: new Uint8ClampedArray(32) }), /visible/);
  assert.throws(() => isolateSprite({ width: 20, height: 4, data: new Uint8ClampedArray(320).fill(255) }), /standing/);
  const saved = saveRig(new Map([['D', figure()]]), 'D', 1);
  for (const edit of [
    { w: 1000000 },
    { rgba: '?=' },
    { dir: 'Q' },
    { joints: [] },
    { joints: Array(14).fill({ x: -1, y: 1 }) },
  ]) {
    assert.equal(restoreRig({ ...saved, drawings: [{ ...saved.drawings[0], ...edit }] }), undefined);
  }
});

test('dark boots stay attached and a broad ground shadow stays out of the stride', () => {
  const { pose, joints } = figure();
  const { w, h, pixels } = pose;
  for (let y = h - 4; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (pixels[i + 3]) pixels.set([16, 16, 16, 255], i);
    }
  assert.ok(!splitSprite(pose, joints).includes(0));
  for (let x = 0; x < w; x++) pixels.set([16, 16, 16, 255], 4 * ((h - 1) * w + x));
  const states = originalWalker(new Map([['R', { pose, joints }]]));
  assert.ok(states.get('IDLE_R')[0].cels[0]);
  assert.ok(states.get('WALK_R').every((f) => !f.cels[0]));
  compareCrop(states.get('IDLE_R')[0], pose);
});
