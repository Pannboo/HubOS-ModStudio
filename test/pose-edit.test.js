import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMotion, applyPose, areaFrom, areaWhere, freshPart, leaning, motions, partAt, sameArea, stillPose, upright } from '../src/pose-edit.js';
import { finishMix, freshMix, mixParts, posed } from '../src/sprite-mix.js';
import { readColor } from '../src/sprite-frames.js';
import { newLayer } from '../src/sprite-layers.js';

const blue = [16, 112, 184, 255], navy = [16, 48, 144, 255], gold = [248, 168, 24, 255], red = [168, 0, 40, 255], black = [16, 16, 16, 255];
const layers = [newLayer('Base')];

// A body with a gold glove over its chest, standing on a shadow.
function person({ glove = 0 } = {}) {
  const w = 40, h = 50, pixels = new Uint8ClampedArray(w * h * 4);
  const rect = (l, t, rw, rh, colour) => { for (let y = t; y < t + rh; y++) for (let x = l; x < l + rw; x++) pixels.set(colour, (y * w + x) * 4); };
  rect(6, 43, 28, 3, black);
  rect(14, 5, 12, 12, blue);
  rect(12, 17, 16, 14, navy);
  rect(12, 31, 5, 12, blue);
  rect(23, 31, 5, 12, blue);
  rect(17 + glove, 20, 5, 5, gold);
  rect(19 + glove, 22, 1, 1, red);
  return { w, h, pixels, cels: [pixels], originx: 20, originy: 45, ticks: 6, points: new Map([['BUSTER', { x: 19 + glove, y: 22 }]]), blank: false, flipX: false, flipY: false };
}
const at = (pose, x, y) => [...readColor(pose, pose.originx + x, pose.originy + y)];
const same = (a, b) => a === b;
const entry = change => ({ ...stillPose({ state: 'CHARACTER_IDLE', index: 0 }), ...change });
const glove = pose => partAt(pose, -2, -24, same);

test('a tap picks up one part with the details inside it', () => {
  const pose = person();
  assert.equal(glove(pose).size, 25);
  assert.equal(partAt(pose, 30, -60, same).size, 0);
});

test('a moved part takes its attachment point along and leaves no hole', () => {
  const pose = person();
  const { pose: moved } = applyPose(pose, layers, entry({ parts: [{ ...freshPart([...glove(pose)]), x: 14, y: -6 }] }));
  assert.deepEqual(at(moved, 11, -31), gold);
  assert.deepEqual(at(moved, 13, -29), red);
  assert.deepEqual(at(moved, -2, -24), navy);
  const point = moved.points.get('BUSTER');
  assert.deepEqual([point.x - moved.originx, point.y - moved.originy], [13, -29]);
  // The pose it came from is unchanged.
  assert.deepEqual(at(pose, -2, -24), gold);
});

test('parts turn without new colours, hide, and go behind the body', () => {
  const pose = person(), area = [...glove(pose)];
  const known = new Set([blue, navy, gold, red, black].map(String));
  const { pose: turned } = applyPose(pose, layers, entry({ parts: [{ ...freshPart(area), turn: 35, size: 150 }] }));
  for (let i = 0; i < turned.pixels.length; i += 4) if (turned.pixels[i + 3]) assert.ok(known.has(String([...turned.pixels.slice(i, i + 4)])));
  const golds = made => areaWhere(made, (x, y) => String(at(made, x, y)) === String(gold)).size;
  assert.ok(golds(turned) > golds(pose));
  assert.equal(golds(applyPose(pose, layers, entry({ parts: [{ ...freshPart(area), hidden: true }] })).pose), 0);
  assert.equal(golds(applyPose(pose, layers, entry({ parts: [{ ...freshPart(area), behind: true }] })).pose), 0);
});

test('leaning keeps the feet still, and lifting leaves the shadow on the ground', () => {
  const pose = person();
  const lean = entry({ lean: 8 }), { pose: bent, before } = applyPose(pose, layers, lean);
  assert.deepEqual(at(bent, -8, -3), at(pose, -8, -3));
  assert.deepEqual(at(bent, 12, -39), blue);
  const [x, y] = leaning(lean, before, 0, -30);
  assert.deepEqual(upright(lean, before, x, y), [0, -30]);
  const { pose: up } = applyPose(pose, layers, entry({ y: -10 }));
  assert.deepEqual(at(up, 0, -1), black);
  assert.deepEqual(at(up, 0, -48), blue);
  const { pose: low } = applyPose(pose, layers, entry({ crouch: 5 }));
  assert.equal(at(low, 0, -38)[3], 0);
  assert.deepEqual(at(low, 0, -33), blue);
  assert.deepEqual(at(low, 0, -1), black);
});

test('the same part is found in another pose', () => {
  const pose = person(), other = person({ glove: 3 });
  const area = areaWhere(pose, (x, y) => glove(pose).has(...areaFrom([[x, y]])));
  assert.deepEqual([...sameArea(area, pose, other)].sort(), [...glove({ ...other, originx: other.originx + 3 })].map(id => id + 3).sort());
});

test('ready-made moves fill a still animation and keep the length of longer ones', () => {
  for (const motion of motions) {
    const one = applyMotion([entry()], motion, [person()], true);
    assert.equal(one.length, motion[2].length, motion[0]);
    const four = applyMotion(Array.from({ length: 4 }, () => entry()), motion, Array(4).fill(person()), false);
    assert.equal(four.length, 4, motion[0]);
    assert.ok(four.every(e => e.ticks === null));
  }
});

test('chosen poses go through the mix, and other animations stay as they were', () => {
  const artwork = { states: new Map([['CHARACTER_IDLE', [person()]], ['CHARACTER_HIT', [person({ glove: 3 })]]]), layers: [newLayer('Base')] };
  const mix = { ...freshMix(null), poses: { CHARACTER_IDLE: [entry(), { ...entry({ y: -10, ticks: 20 }), from: { state: 'CHARACTER_HIT', index: 0 } }] } };
  const parts = mixParts(mix, artwork, 'battle');
  const { states } = finishMix(mix, posed(mix, parts));
  const idle = states.get('CHARACTER_IDLE');
  assert.deepEqual(idle.map(p => p.ticks), [6, 20]);
  assert.deepEqual(at(idle[0], -2, -24), gold);
  assert.deepEqual(at(idle[1], 1, -34), gold);
  assert.equal(states.get('CHARACTER_HIT').length, 1);
  assert.equal(artwork.states.get('CHARACTER_IDLE').length, 1);
});
