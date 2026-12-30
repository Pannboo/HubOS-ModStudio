import { encodeExtraFile } from './package-files.js';
import { overworldStates } from './animation.js';
import { directions } from './overworld.js';
import { newLayer, redraw } from './sprite-layers.js';
import { poseBounds } from './smart-sheet.js';

const { round, min, max, abs } = Math;
const clamp = (x, lo, hi) => min(hi, max(lo, x));
const lerp = (a, b, t) => a + (b - a) * t;
const sides = ['left', 'right'];
export const jointNames = [
  'Head',
  'Neck',
  'Chest',
  'Hips',
  ...sides.flatMap((side) => ['Shoulder', 'Elbow', 'Hand', 'Knee', 'Foot'].map((part) => part + ' · ' + side)),
];
export const bones = [
  [0, 1],
  [1, 2],
  [2, 3],
  [1, 4],
  [4, 5],
  [5, 6],
  [3, 7],
  [7, 8],
  [1, 9],
  [9, 10],
  [10, 11],
  [3, 12],
  [12, 13],
];
export const originalLayers = [
  'Ground shadow',
  'Left leg',
  'Left boot',
  'Right leg',
  'Right boot',
  'Torso',
  'Left arm',
  'Left hand',
  'Right arm',
  'Right hand',
  'Head',
].map(newLayer);

// Keep the native pixel grid for small sprites. Large illustrations are fitted
// once with nearest-neighbour sampling before any joint or angle is generated.
export function isolateSprite({ width, height, data }, targetHeight) {
  const box = poseBounds({ w: width, h: height, pixels: data });
  if (!box || box.area < 8) throw new Error('Choose a visible standing character.');
  if (box.w > box.h * 1.45) throw new Error('Choose one standing character. Crop extra poses or scenery first.');
  const h = clamp(round(targetHeight ?? box.h), 8, min(56, max(8, Math.floor((76 * box.h) / box.w))));
  const w = clamp(round((box.w * h) / box.h), 2, 76);
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sx = box.x + Math.floor(((x + 0.5) * box.w) / w),
        sy = box.y + Math.floor(((y + 0.5) * box.h) / h);
      const from = (sy * width + sx) * 4;
      pixels.set(data.subarray(from, from + 4), (y * w + x) * 4);
    }
  if (!poseBounds({ w, h, pixels })) throw new Error('Crop closer to the character before importing.');
  return { w, h, pixels };
}

// A broad, flat, near-black ground shadow should not swing with the boots.
function shadowColour({ w, h, pixels }) {
  const counts = new Map();
  for (let i = 0; i < w * h; i++) {
    const k = i * 4;
    if (pixels[k + 3] < 32 || max(pixels[k], pixels[k + 1], pixels[k + 2]) > 25) continue;
    const key = pixels[k] * 65536 + pixels[k + 1] * 256 + pixels[k + 2];
    const c = counts.get(key) ?? { low: 0, high: 0 };
    if (i >= w * Math.floor(h * 0.8)) c.low++;
    else c.high++;
    counts.set(key, c);
  }
  for (const [key, c] of counts) {
    if (c.low <= w || c.low <= c.high * 4) continue;
    // A pair of dark boots alone should never become a stationary shadow.
    // Require a solid horizontal band extending across the centre line.
    for (let y = Math.floor(h * 0.8); y < h; y++) {
      let run = 0;
      for (let x = 0; x < w; x++) {
        const k = 4 * (y * w + x);
        run = pixels[k + 3] >= 32 && pixels[k] * 65536 + pixels[k + 1] * 256 + pixels[k + 2] === key ? run + 1 : 0;
        if (run > w * 0.5 && x >= w * 0.5 && x - run < w * 0.5) return key;
      }
    }
  }
  return -1;
}
function shadow(pose, i, colour) {
  const p = pose.pixels,
    k = i * 4;
  return colour >= 0 && i >= pose.w * Math.floor(pose.h * 0.8) && p[k] * 65536 + p[k + 1] * 256 + p[k + 2] === colour;
}

export function detectJoints(pose) {
  const { w, h, pixels } = pose;
  const colour = shadowColour(pose);
  const rows = Array.from({ length: h }, () => []);
  for (let i = 0; i < w * h; i++)
    if (pixels[i * 4 + 3] >= 32 && !shadow(pose, i, colour)) rows[Math.floor(i / w)].push(i % w);
  const bottom = max(
    1,
    rows.findLastIndex((r) => r.length),
  );
  const at = (f) => round(f * bottom);
  function span(y) {
    const row = rows[y];
    return row?.length ? [row[0], row.at(-1)] : [0, w - 1];
  }
  function point(y, t = 0.5) {
    const [a, b] = span(y);
    return { x: round(lerp(a, b, t)), y };
  }
  // Look for the waist of the silhouette below the helmet.
  let neck = at(0.38);
  const score = (y) => span(y)[1] - span(y)[0] + abs(y - at(0.38)) * 0.6;
  for (let y = at(0.3); y <= at(0.44); y++) if (score(y) < score(neck)) neck = y;
  const joints = [point(round(neck * 0.48)), point(neck), point(at(0.5)), point(at(0.61))];
  for (const s of [-1, 1]) {
    const bootRows = rows.slice(at(0.78)).flat();
    const edge = bootRows.length ? (s < 0 ? min(...bootRows) : max(...bootRows)) : s < 0 ? 0 : w - 1;
    const x = clamp(edge - s * round(w * 0.12), 0, w - 1);
    const y = max(
      at(0.82),
      rows.findLastIndex((row) => row.some((v) => abs(v - x) < w * 0.13)) - round(bottom * 0.065),
    );
    joints.push(
      point(neck + 1, 0.5 + s * 0.32),
      point(at(0.5), 0.5 + s * 0.43),
      point(at(0.58), 0.5 + s * 0.42),
      point(at(0.72), 0.5 + s * 0.31),
      { x, y },
    );
  }
  return joints;
}

function distance(x, y, a, b) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return (x - a.x - dx * t) ** 2 + (y - a.y - dy * t) ** 2;
}

// Partition once in source space. Each visible pixel belongs to one layer,
// so putting the parts back at rest reconstructs the input, including alpha.
export function splitSprite(pose, joints) {
  const { w, h, pixels } = pose,
    [head, neck, chest, hips] = joints;
  const parts = new Int8Array(w * h).fill(-1);
  const colour = shadowColour(pose);
  const handRadius = max(1, h * 0.075);
  for (let i = 0; i < w * h; i++) {
    if (!pixels[i * 4 + 3]) continue;
    const x = i % w,
      y = Math.floor(i / w);
    if (shadow(pose, i, colour)) {
      parts[i] = 0;
      continue;
    }
    if (
      y < neck.y &&
      (y < neck.y - h * 0.12 ||
        (x < joints[4].x && joints[6].y > neck.y + h * 0.1) ||
        (x > joints[9].x && joints[11].y > neck.y + h * 0.1) ||
        distance(x, y, head, neck) <=
          min(...[4, 9].map((k) => distance(x, y, joints[k], joints[k + 1]))) + h * h * 0.022)
    ) {
      parts[i] = 10;
      continue;
    }
    const belt = y < hips.y + h * 0.125 && abs(x - hips.x) < h * 0.09;
    if (y >= hips.y && !belt) {
      const side = distance(x, y, joints[7], joints[8]) <= distance(x, y, joints[12], joints[13]) ? 0 : 1;
      const boot = y >= joints[8 + side * 5].y - h * 0.08;
      parts[i] = 1 + side * 2 + Number(boot);
    } else parts[i] = 5;
    if (y < neck.y - h * 0.1) continue;
    let best = min(distance(x, y, neck, chest), distance(x, y, chest, hips)) + h * h * 0.001;
    for (let s = 0; s < 2; s++) {
      const k = 4 + s * 5,
        a = joints[k],
        b = joints[k + 1],
        c = joints[k + 2];
      const d = min(distance(x, y, a, b), distance(x, y, b, c));
      if (d < best && (y < hips.y || (d < handRadius ** 2 && c.y >= hips.y))) {
        parts[i] = 6 + s * 2 + Number((x - c.x) ** 2 + (y - c.y) ** 2 <= handRadius ** 2);
        best = d;
      }
    }
  }
  return parts;
}

const mirror = (dir) => dir.replace(/[LR]/, (c) => (c === 'L' ? 'R' : 'L'));
const angle = (dir) => (directions.indexOf(dir) * Math.PI) / 4;
export function chooseReference(views, dir) {
  let best;
  for (const [key, rig] of views)
    for (const flip of [false, true]) {
      const facing = flip ? mirror(key) : key;
      const difference = abs(directions.indexOf(facing) - directions.indexOf(dir));
      const distance = min(difference, 8 - difference);
      const score = distance * 2 + Number(flip);
      if (!best || score < best.score)
        best = { rig, flip, facing, score, kind: distance ? 'Estimated' : flip ? 'Mirrored' : 'Drawn' };
    }
  return best;
}

function motion(rig, dir, flip, action, index, strength) {
  const { pose, joints } = rig;
  const idle = action === 'IDLE',
    run = action === 'RUN';
  const phase = (index * Math.PI) / 4,
    scale = pose.h / 46;
  const forward = Math.sin(angle(dir)) * (flip ? -1 : 1),
    depth = Math.cos(angle(dir));
  const rise = idle ? index : round(abs(Math.sin(phase)) * scale * (run ? 2 : 1));
  const lean = idle ? 0 : (run ? 3 : 1) * scale;
  const shift = joints.map(() => ({ x: 0, y: 0 }));
  const stride = (run ? 8 : 5) * scale * strength;
  for (let k = 0; k < 4; k++) {
    const weight = [1, 1, 0.65, 0.2][k];
    shift[k] = { x: lean * forward * weight, y: -rise * weight + lean * depth * weight * 0.4 };
  }
  for (let s = 0; s < 2; s++) {
    const k = 4 + s * 5,
      sign = s ? 1 : -1;
    const step = (index + 4 * s) % 8;
    // The planted foot travels backwards at a constant speed. The lifted
    // foot eases from the back of the stride to the next contact.
    const reach = idle ? 0 : stride * (step <= 4 ? 1 - step / 2 : Math.cos((step * Math.PI) / 4));
    const lift = idle ? 0 : max(0, Math.sin(phase) * sign) * stride * 0.73;
    const foot = joints[k + 4];
    const narrow = idle ? 0 : (joints[3].x - foot.x) * abs(forward);
    const contact = idle ? 0 : min(pose.h * 0.17, rig.floor - rig.soles[s]) * abs(forward);
    shift[k] = { x: shift[2].x, y: -rise };
    shift[k + 1] = { x: lean * forward - reach * forward * 0.42, y: -rise - reach * depth * 0.19 };
    shift[k + 2] = { x: lean * forward - reach * forward * 0.78, y: -rise - reach * depth * 0.32 - abs(reach) * 0.18 };
    shift[k + 3] = {
      x: (idle ? 0 : (joints[3].x - joints[k + 3].x) * abs(forward) * 0.96) + (reach * 0.47 + lift * 0.6) * forward,
      y: contact * 0.4 - lift * 0.57 + depth * reach * 0.2 - rise * 0.3,
    };
    shift[k + 4] = { x: narrow + reach * forward, y: contact - lift + reach * depth * 0.38 };
  }
  return shift;
}

function between(x, y, a, b, da, db) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return { x: lerp(da.x, db.x, t), y: lerp(da.y, db.y, t) };
}
function displacement(x, y, part, j, d) {
  if (!part) return { x: 0, y: 0 };
  if (part === 10) return d[0];
  if (part === 5 && y >= j[3].y) return d[3];
  if (part === 5) return y < j[2].y ? between(x, y, j[1], j[2], d[1], d[2]) : between(x, y, j[2], j[3], d[2], d[3]);
  const arm = part >= 6;
  const k = 4 + ((arm ? part - 6 : part - 1) >> 1) * 5;
  if (!arm) {
    const hip = j[3].y,
      ankle = max(hip + 2, j[k + 4].y - 2);
    const knee = clamp(j[k + 3].y, hip + 1, ankle - 1);
    const t = clamp(y < knee ? (0.5 * (y - hip)) / (knee - hip) : 0.5 + (0.5 * (y - knee)) / (ankle - knee), 0, 1);
    const start = t < 0.5 ? { x: lerp(d[3].x, d[k + 3].x, 0.26), y: d[3].y } : d[k + 3],
      end = t < 0.5 ? d[k + 3] : d[k + 4];
    return {
      x: lerp(start.x, end.x, t < 0.5 ? t * 2 : t * 2 - 1),
      y: lerp(start.y, end.y, t < 0.5 ? t * 2 : t * 2 - 1),
    };
  }
  if (part % 2 === 1) return d[k + 2];
  const a = k,
    b = k + 1,
    c = b + 1;
  return distance(x, y, j[a], j[b]) < distance(x, y, j[b], j[c])
    ? between(x, y, j[a], j[b], d[a], d[b])
    : between(x, y, j[b], j[c], d[b], d[c]);
}

// Turn the original cutouts towards missing views. The unseen back uses
// the trailing side of the helmet, never a different character template.
function projectView(rig, dir, flip, facing) {
  const { pose, parts, joints } = rig;
  const { w, h } = pose;
  const direct = dir === facing,
    sign = flip ? -1 : 1;
  const dx = Math.sin(angle(dir)) * sign,
    dy = Math.cos(angle(dir));
  const from = Math.cos(angle(facing)),
    side = Math.sin(angle(facing)) * sign;
  const rear = dy < -0.1 && from >= -0.1;
  const head = joints[0],
    neck = joints[1];
  const samples = [];
  const straight = abs(dx) < 0.1 && abs(side) > 0.9;
  const centre = rig.cx;
  // For a straight-on estimate from a side pose, pair the visible shoulder
  // and bent arm with a reflected copy. Reuse the longer leg for both boots.
  const legSign = rig.soles[0] >= rig.soles[1] ? -1 : 1;
  const armSign = abs(joints[6].x - centre) > abs(joints[11].x - centre) ? -1 : 1;
  for (let y = 0; y < h; y++) {
    let l = w,
      r = -1;
    for (let x = 0; x < w; x++)
      if (parts[y * w + x] === 10) {
        l = min(l, x);
        r = max(r, x);
      }
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        part = parts[i];
      if (part < 0) continue;
      let tx = x,
        ty = y,
        p = i;
      if (!direct) {
        if (straight) {
          if (part === 0) continue;
          const arm = part >= 6 && part <= 9;
          const torsoSign = rear && !arm ? -armSign : armSign;
          const pick = part === 10 ? Math.sign(side) : y < joints[3].y ? torsoSign : legSign;
          if ((x - centre) * pick < 0) continue;

          if (part === 10 && rear) {
            const sx = round(centre - (x - centre) * 0.88);
            if (parts[y * w + sx] === 10) p = y * w + sx;
          }
          let extent = (x - centre) * (part === 10 ? 0.93 : y >= joints[3].y ? 0.8 : 0.94);
          if (arm && rear) {
            ty += max(0, abs(extent) - w * 0.14) * 0.46;
            extent *= 0.77;
          }
          const opposite =
            part === 10 || part === 5 ? part : part <= 2 || part === 6 || part === 7 ? part + 2 : part - 2;
          samples.push({ x, y, tx: centre + extent, ty, p, part, side: 1 });
          if (extent !== 0) samples.push({ x, y, tx: centre - extent, ty, p, part: opposite, side: -1 });
          continue;
        }
        if (part === 10) {
          const t = (x - l) / max(1, r - l);
          if (abs(side) > 0.1 && abs(dy) > 0.1) {
            const u = side > 0 ? t : 1 - t;
            const curve = 1 - abs(u - 0.74) * 1.25;
            const sample = rear ? 0.06 + 0.45 * curve : 0.14 + 0.83 * curve;
            const sx = round(lerp(l, r, side > 0 ? sample : 1 - sample));
            if (parts[y * w + sx] === 10) p = y * w + sx;
          } else if (rear) {
            const sx = round(lerp(l, r, t < 0.5 ? t * 0.48 : 1 - (1 - t) * 0.48));
            if (parts[y * w + sx] === 10) p = y * w + sx;
          }
          tx = x + (x - head.x) * (-0.19 * abs(dy)) + clamp(neck.x - head.x, -3, 3) + (dx - side) * h * 0.065;
        } else if (part !== 0) {
          const turn = (dx - side) * h * 0.05;
          tx += turn * clamp((joints[3].y - y) / max(1, joints[3].y - neck.y), 0, 1);
          if (part < 5) ty += (dy - from) * (x - joints[3].x) * 0.15;
        }
      }
      samples.push({ x, y, tx, ty, p, part });
    }
  }
  return samples;
}

function animate(ref, dir, action, index, strength, layout) {
  const { rig, flip, samples } = ref;
  const { pose, joints } = rig;
  const { w, h, originx, originy } = layout;
  const shift = motion(rig, dir, flip, action, index, strength);
  const cels = originalLayers.map(() => null);
  const source = new Uint32Array(pose.pixels.buffer, pose.pixels.byteOffset, pose.w * pose.h);
  const dest = originalLayers.map(() => null);
  const positions = new Int32Array(2 * pose.w * pose.h).fill(-1);
  for (const { x, y, tx, ty, p, part, side } of samples) {
    if (part === 0 && (action !== 'IDLE' || dir !== ref.facing)) continue;
    const delta = displacement(x, y, part, joints, shift);
    const px = originx + (flip ? -1 : 1) * round(tx + delta.x - rig.cx);
    const py = originy + round(ty + delta.y - rig.floor);
    if (px < 0 || py < 0 || px >= w || py >= h) continue;
    const target = py * w + px,
      i = y * pose.w + x + (side === -1 ? pose.w * pose.h : 0);
    if (!dest[part]) {
      cels[part] = new Uint8ClampedArray(w * h * 4);
      dest[part] = new Uint32Array(cels[part].buffer);
    }
    const cell = dest[part];
    // Connect adjacent texels when a bending limb crosses a pixel boundary.
    for (const n of [x ? i - 1 : -1, y ? i - pose.w : -1]) {
      const other = positions[n];
      if (other >= 0 && rig.parts[n % (pose.w * pose.h)] > 0 && part > 0) {
        const ox = other % w,
          oy = Math.floor(other / w);
        const count = max(abs(px - ox), abs(py - oy));
        for (let k = 1; k < count && count <= 6; k++)
          cell[round(lerp(oy, py, k / count)) * w + round(lerp(ox, px, k / count))] = source[p];
      }
    }
    cell[target] = source[p];
    positions[i] = target;
  }
  return redraw(
    { ...layout, ticks: action === 'IDLE' ? 24 : action === 'RUN' ? 3 : 5, points: new Map(), cels },
    originalLayers,
  );
}

export function originalWalker(views, strength = 1) {
  const refs = new Map();
  let half = 0,
    height = 0;
  for (const [dir, { pose, joints }] of views) {
    const parts = splitSprite(pose, joints);
    const cx = clamp(round((joints[8].x + joints[13].x) / 2), Math.floor(pose.w * 0.35), Math.ceil(pose.w * 0.65));
    let floor = 0;
    const soles = [0, 0];
    for (let i = 0; i < parts.length; i++)
      if (parts[i] > 0) {
        floor = Math.floor(i / pose.w);
        if (parts[i] <= 4) soles[parts[i] <= 2 ? 0 : 1] = floor;
      }
    for (let i = 0; i < 2; i++) if (!soles[i]) soles[i] = floor;
    half = max(half, cx, pose.w - 1 - cx);
    height = max(height, pose.h);
    refs.set(dir, { pose, joints, parts, cx, floor, soles });
  }
  // Pad the grid for hand swing, foot lift and diagonal steps. Even a
  // 76 x 56 source with every layer populated fits the 64 MiB layer limit.
  const pad = 15;
  const layout = { w: 2 * (half + pad) + 1, h: height + 22, originx: half + pad, originy: height + 7 };
  const states = new Map();
  for (const dir of directions) {
    const ref = chooseReference(refs, dir);
    ref.samples = projectView(ref.rig, dir, ref.flip, ref.facing);
    for (const action of ['IDLE', 'WALK', 'RUN']) {
      const key = action + '_' + dir;
      states.set(
        key,
        Array.from({ length: action === 'IDLE' ? 2 : 8 }, (_, i) => animate(ref, dir, action, i, strength, layout)),
      );
    }
  }
  return new Map(overworldStates.map((key) => [key, states.get(key)]));
}

// The editable document keeps the small source cels. Game packages only
// contain the finished animation and atlas.
export function saveRig(views, base, strength) {
  return {
    base,
    strength,
    drawings: [...views].map(
      ([
        dir,
        {
          pose: { w, h, pixels },
          joints,
        },
      ]) => ({ dir, w, h, rgba: encodeExtraFile(pixels), joints: structuredClone(joints) }),
    ),
  };
}
export function restoreRig(saved) {
  if (
    !Array.isArray(saved?.drawings) ||
    saved.drawings.length > 8 ||
    !Number.isFinite(saved.strength) ||
    saved.strength < 0.6 ||
    saved.strength > 1.25
  )
    return;
  const views = new Map();
  try {
    for (const { dir, w, h, rgba, joints } of saved.drawings) {
      if (
        !directions.includes(dir) ||
        views.has(dir) ||
        !Number.isInteger(w) ||
        w < 2 ||
        w > 76 ||
        !Number.isInteger(h) ||
        h < 8 ||
        h > 56 ||
        typeof rgba !== 'string' ||
        rgba.length > 23000
      )
        return;
      if (
        !Array.isArray(joints) ||
        joints.length !== jointNames.length ||
        !joints.every(({ x, y }) => Number.isInteger(x) && x >= 0 && x < w && Number.isInteger(y) && y >= 0 && y < h)
      )
        return;
      const pixels = Uint8ClampedArray.from(atob(rgba), (c) => c.charCodeAt(0));
      if (pixels.length !== w * h * 4 || !poseBounds({ w, h, pixels })) return;
      views.set(dir, { pose: { w, h, pixels }, joints: structuredClone(joints) });
    }
    if (views.has(saved.base)) return views;
  } catch {
    return;
  }
}
