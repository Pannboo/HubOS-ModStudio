// Change a pose without drawing. Parts of a finished sprite are lifted, moved
// and turned like a paper puppet, then the whole body can lean, crouch or move.
// Every pixel keeps its original colour, so recolouring still works afterwards.
import { battleStates } from './animation.js';
import { groundShade } from './ground.js';
import { followed, follow, pointsOf } from './head-swap.js';
import { prepareClip } from './smart-sheet.js';
import { toLch, unpack } from './recolour.js';
import { redraw } from './sprite-layers.js';
import { buildFrames, cutPart, grow } from './sprite-parts.js';

// ticks stays null until someone changes how long a pose is held.
export const stillPose = from => ({ from, ticks: null, x: 0, y: 0, lean: 0, crouch: 0, parts: [] });
export const freshPart = area => ({ area, x: 0, y: 0, turn: 0, size: 100, flip: false, hidden: false, behind: false });

export const startPoses = (states, name) => states.get(name).map((_, index) => stillPose({ state: name, index }));
export const fewestPoses = base => battleStates[base]?.count ?? 1;

// The drawing behind an entry, before any posing.
export function sourcePose({ from }, states, character, name, base) {
  let pose;
  if (from.cell) {
    const { sheet, block } = character;
    const cell = block.rows[from.cell[0]][from.cell[1]];
    const over = block.overlay?.rows[from.cell[0]]?.[from.cell[1]];
    const entry = [cutPart(sheet, block, cell)];
    if (character.layers.length > 1) entry.push(over ? cutPart(sheet, block.overlay, over) : null);
    [pose] = buildFrames([entry], { state: base, ticks: 6 });
    const like = states.get(name)?.[0];
    pose = { ...pose, ticks: like?.ticks ?? 6, flipX: like?.flipX ?? false };
  } else {
    pose = states.get(from.state)[from.index];
    if (from.state !== name && !pose.blank) {
      // Another animation keeps its weapon somewhere else.
      const [fitted] = prepareClip([{ ...pose, height: pose.originy + 1 }], base, Math.max(1, pose.ticks));
      pose = { ...pose, points: fitted.points, flipX: states.get(name)?.[0]?.flipX ?? pose.flipX };
    }
  }
  return pose;
}

const spot = (x, y) => (y + 1024) * 4096 + x + 2048;
const unspot = id => [id % 4096 - 2048, Math.floor(id / 4096) - 1024];
const inked = (cel, p) => cel && cel[p * 4 + 3] > 0;

// Double the size without blurring, so a turned part keeps clean edges.
function double(at, w, h) {
  const out = new Int32Array(w * h * 4).fill(-1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const e = at(x, y), b = at(x, y - 1), d = at(x - 1, y), f = at(x + 1, y), g = at(x, y + 1);
      const rough = b !== g && d !== f;
      out[(y * 2) * w * 2 + x * 2] = rough && d === b ? d : e;
      out[(y * 2) * w * 2 + x * 2 + 1] = rough && b === f ? f : e;
      out[(y * 2 + 1) * w * 2 + x * 2] = rough && d === g ? d : e;
      out[(y * 2 + 1) * w * 2 + x * 2 + 1] = rough && g === f ? f : e;
    }
  }
  return out;
}

// The joint sits where the part touches the rest of the body.
function jointOf(pose, area) {
  const touching = [];
  for (const id of area) {
    const [x, y] = unspot(id);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const u = x + dx + pose.originx, v = y + dy + pose.originy;
      if (area.has(spot(x + dx, y + dy)) || u < 0 || v < 0 || u >= pose.w || v >= pose.h || !pose.pixels[(v * pose.w + u) * 4 + 3]) continue;
      touching.push([x, y]);
      break;
    }
  }
  const list = touching.length ? touching : [...area].map(unspot);
  const mean = i => list.reduce((sum, p) => sum + p[i], 0) / list.length;
  return [mean(0) + .5, mean(1) + .5];
}

// Cover the hole a part leaves inside the body with the colours around it.
// Holes at the edge stay open, because nothing was hidden there.
function fillGap(cel, pose, vacated) {
  const { w, h } = pose;
  const solid = p => inked(cel, p);
  let left = new Set([...vacated].filter(p => {
    if (solid(p)) return false;
    const x = p % w, y = Math.floor(p / w);
    const meets = (dx, dy) => {
      for (let u = x + dx, v = y + dy, n = 0; u >= 0 && v >= 0 && u < w && v < h && n < 14; u += dx, v += dy, n++) if (solid(v * w + u)) return true;
      return false;
    };
    return meets(1, 0) && meets(-1, 0) && meets(0, 1) && meets(0, -1);
  }));
  while (left.size) {
    const paint = [];
    for (const p of left) {
      const x = p % w, y = Math.floor(p / w), votes = new Map();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const u = x + dx, v = y + dy, q = (v * w + u) * 4;
        if (u < 0 || v < 0 || u >= w || v >= h || !cel[q + 3]) continue;
        const key = cel[q] << 16 | cel[q + 1] << 8 | cel[q + 2];
        // Outlines are dark. Prefer the colour they surround.
        votes.set(key, (votes.get(key) ?? 0) + (cel[q] + cel[q + 1] + cel[q + 2] < 150 ? .6 : 1));
      }
      if (votes.size) paint.push([p, [...votes].sort((a, b) => b[1] - a[1])[0][0]]);
    }
    if (!paint.length) break;
    for (const [p, colour] of paint) { cel.set([colour >> 16, colour >> 8 & 255, colour & 255, 255], p * 4); left.delete(p); }
  }
}

// Returns the changed pose and where the part ended up.
function movePiece(start, layers, part) {
  const area = new Set([...part.area].filter(id => {
    const [x, y] = unspot(id), u = x + start.originx, v = y + start.originy;
    return u >= 0 && v >= 0 && u < start.w && v < start.h && start.pixels[(v * start.w + u) * 4 + 3];
  }));
  if (!area.size) return { pose: start, landed: new Set(), joint: null };
  const joint = jointOf(start, area);
  const spots = [...area].map(unspot);
  const x0 = Math.min(...spots.map(p => p[0])), x1 = Math.max(...spots.map(p => p[0]));
  const y0 = Math.min(...spots.map(p => p[1])), y1 = Math.max(...spots.map(p => p[1]));
  const angle = part.turn * Math.PI / 180, scale = part.size / 100;
  const forward = (x, y) => {
    const a = (part.flip ? -(x - joint[0]) : x - joint[0]) * scale, b = (y - joint[1]) * scale;
    return [joint[0] + part.x + a * Math.cos(angle) - b * Math.sin(angle), joint[1] + part.y + a * Math.sin(angle) + b * Math.cos(angle)];
  };
  const corners = [[x0, y0], [x1 + 1, y0], [x0, y1 + 1], [x1 + 1, y1 + 1]].map(p => forward(...p));
  const l = Math.floor(Math.min(...corners.map(p => p[0]))), r = Math.ceil(Math.max(...corners.map(p => p[0])));
  const t = Math.floor(Math.min(...corners.map(p => p[1]))), b = Math.ceil(Math.max(...corners.map(p => p[1])));
  const pose = grow(start, Math.max(0, -l - start.originx), Math.max(0, -t - start.originy),
    Math.max(0, r + start.originx - start.w), Math.max(0, b + start.originy - start.h));
  const { w, h, originx, originy } = pose;
  const index = (x, y) => (y + originy) * w + x + originx;
  const vacated = new Set(spots.map(p => index(...p)));
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const plain = !part.turn && scale === 1;
  const landed = new Set();
  const cels = pose.cels.map(cel => cel?.slice() ?? null);
  const pieces = cels.map(cel => {
    if (!cel) return null;
    const box = new Int32Array(bw * bh).fill(-1);
    let any = false;
    for (const [x, y] of spots) {
      const p = index(x, y) * 4;
      if (!cel[p + 3]) continue;
      any = true;
      box[(y - y0) * bw + x - x0] = cel[p] << 16 | cel[p + 1] << 8 | cel[p + 2];
      cel.fill(0, p, p + 4);
    }
    if (!any) return null;
    let grid = box, gw = bw, gh = bh, zoom = 1;
    if (!plain) {
      for (let i = 0; i < 2; i++) {
        const from = grid, fw = gw, fh = gh;
        grid = double((x, y) => x < 0 || y < 0 || x >= fw || y >= fh ? -1 : from[y * fw + x], fw, fh);
        gw *= 2; gh *= 2; zoom *= 2;
      }
    }
    const moved = [];
    for (let y = t; y < b; y++) {
      for (let x = l; x < r; x++) {
        const dx = x + .5 - joint[0] - part.x, dy = y + .5 - joint[1] - part.y;
        let a = (dx * Math.cos(angle) + dy * Math.sin(angle)) / scale;
        const c = (-dx * Math.sin(angle) + dy * Math.cos(angle)) / scale;
        if (part.flip) a = -a;
        const u = Math.floor((a + joint[0] - x0) * zoom + 1e-6), v = Math.floor((c + joint[1] - y0) * zoom + 1e-6);
        if (u < 0 || v < 0 || u >= gw || v >= gh || grid[v * gw + u] < 0) continue;
        moved.push([index(x, y), grid[v * gw + u]]);
      }
    }
    return moved;
  });
  const lowest = cels.findIndex(Boolean);
  cels.forEach((cel, i) => { if (cel && (pieces[i] || i === lowest)) fillGap(cel, pose, vacated); });
  if (!part.hidden) {
    const body = part.behind ? new Set(Array.from({ length: w * h }, (_, p) => p).filter(p => cels.some((cel, i) => layers[i].visible && inked(cel, p)))) : null;
    pieces.forEach((piece, i) => {
      for (const [p, colour] of piece ?? []) {
        if (body?.has(p)) continue;
        cels[i].set([colour >> 16, colour >> 8 & 255, colour & 255, 255], p * 4);
        // A raised arm covers the head even though the head's layer is higher.
        if (!part.behind) for (let k = i + 1; k < cels.length; k++) if (cels[k] && !pieces[k]?.some(q => q[0] === p)) cels[k].fill(0, p * 4, p * 4 + 4);
        landed.add(spot(p % w - originx, Math.floor(p / w) - originy));
      }
    });
  }
  const points = new Map([...pose.points].map(([key, { x, y }]) => {
    if (part.hidden || !area.has(spot(x - originx, y - originy)) && !area.has(spot(x - originx - 1, y - originy))) return [key, { x, y }];
    const [u, v] = forward(x - originx + .5, y - originy + .5);
    return [key, { x: Math.floor(u) + originx, y: Math.floor(v) + originy }];
  }));
  return { pose: redraw({ ...pose, cels, points }, layers), landed, joint: [joint[0] + part.x, joint[1] + part.y] };
}

// How a row moves when the body leans or crouches. The feet stay put and the
// knees take the whole crouch, so the head and chest keep their shape.
function bend({ lean, crouch }, tall) {
  const hip = Math.round(-tall * .46), ankle = Math.round(-tall * .2);
  const from = y => {
    if (!crouch || y >= ankle) return y;
    if (y < hip + crouch) return y - crouch;
    return Math.round(ankle - (ankle - y) * (ankle - hip) / (ankle - hip - crouch));
  };
  const shift = y => Math.round(lean * Math.max(0, ankle - y) / (tall + ankle));
  return { from, shift };
}

export const tallness = pose => {
  for (let i = 3; i < pose.pixels.length; i += 4) if (pose.pixels[i]) return Math.max(8, pose.originy - Math.floor(i / 4 / pose.w));
  return 8;
};

// The pixel of the upright pose that is shown at a position.
export function upright(entry, pose, x, y) {
  const { from, shift } = bend(entry, tallness(pose));
  x -= entry.x; y -= entry.y;
  return [x - shift(y), from(y)];
}

// Where a position on the upright pose is shown.
export function leaning(entry, pose, x, y) {
  const tall = tallness(pose), { from, shift } = bend(entry, tall);
  let row = Math.round(y);
  for (let v = -tall - 24; v <= 24; v++) if (from(v) === Math.round(y)) { row = v; break; }
  return [x + shift(row) + entry.x, row + entry.y];
}

function bendBody(pose, layers, entry) {
  if (!entry.lean && !entry.crouch && !entry.x && !entry.y) return pose;
  const tall = tallness(pose), { from, shift } = bend(entry, tall);
  const side = Math.abs(entry.lean) + 1;
  // A shadow stays on the ground while the body moves above it.
  const shade = groundShade(pose), shadow = new Set();
  if (shade >= 0) {
    for (let y = Math.max(0, Math.round(pose.originy - tall * .24)); y < pose.h; y++) {
      for (let x = 0; x < pose.w; x++) {
        const p = (y * pose.w + x) * 4;
        if (pose.pixels[p + 3] && (pose.pixels[p] << 16 | pose.pixels[p + 1] << 8 | pose.pixels[p + 2]) === shade) shadow.add(y * pose.w + x);
      }
    }
  }
  const wide = grow(pose, side + Math.max(0, -entry.x), Math.max(0, -entry.crouch) + Math.max(0, -entry.y), side + Math.max(0, entry.x), Math.max(0, entry.y));
  const dx = wide.originx - pose.originx, dy = wide.originy - pose.originy;
  const place = (x, y) => [x + entry.x, y + entry.y];
  const base = pose.cels.findIndex(Boolean);
  const cels = pose.cels.map((cel, i) => {
    if (!cel) return null;
    const out = new Uint8ClampedArray(wide.w * wide.h * 4);
    if (i === base) {
      for (const p of shadow) {
        const q = ((Math.floor(p / pose.w) + dy) * wide.w + p % pose.w + dx + (entry.y ? entry.x : 0)) * 4;
        out.set([shade >> 16, shade >> 8 & 255, shade & 255, 255], q);
      }
      if (entry.y < 0) joinShadow(out, wide.w, wide.h, shade);
    }
    for (let v = 0; v < wide.h; v++) {
      const y = v - wide.originy, sy = from(y) + pose.originy, by = shift(y);
      if (sy < 0 || sy >= pose.h) continue;
      for (let sx = 0; sx < pose.w; sx++) {
        const p = sy * pose.w + sx;
        if (!cel[p * 4 + 3] || shadow.has(p) && (entry.y || entry.x)) continue;
        const [x, ny] = place(sx - pose.originx + by, y);
        const u = x + wide.originx, w = ny + wide.originy;
        if (u >= 0 && w >= 0 && u < wide.w && w < wide.h) out.set(cel.subarray(p * 4, p * 4 + 4), (w * wide.w + u) * 4);
      }
    }
    return out;
  });
  const points = new Map([...pose.points].map(([key, p]) => {
    const y = p.y - pose.originy;
    // Find the row this point moved to.
    let row = y;
    for (let v = -tall - 24; v <= 24; v++) if (from(v) === y) { row = v; break; }
    const [x, ny] = place(p.x - pose.originx + shift(row), row);
    return [key, { x: x + wide.originx, y: ny + wide.originy }];
  }));
  return redraw({ ...wide, cels, points }, layers);
}

// Feet used to cover the middle of the shadow. Close it once they lift off.
function joinShadow(out, w, h, shade) {
  for (let y = 0; y < h; y++) {
    let first = -1, last = -1;
    for (let x = 0; x < w; x++) if (out[(y * w + x) * 4 + 3]) { if (first < 0) first = x; last = x; }
    for (let x = first; x >= 0 && x <= last; x++) out.set([shade >> 16, shade >> 8 & 255, shade & 255, 255], (y * w + x) * 4);
  }
}

export function applyPose(pose, layers, entry, watch = -1) {
  if (pose.blank) return { pose };
  let landed, joint;
  entry.parts.forEach((part, i) => {
    const made = movePiece(pose, layers, part);
    pose = made.pose;
    if (i === watch) ({ landed, joint } = made);
  });
  return { pose: bendBody(pose, layers, entry), landed, joint, before: pose };
}

// One connected patch of the same kind of colour.
function patchAt(pose, x, y, sameKind) {
  const start = [x + pose.originx, y + pose.originy];
  const colour = (u, v) => {
    const p = (v * pose.w + u) * 4;
    return u < 0 || v < 0 || u >= pose.w || v >= pose.h || !pose.pixels[p + 3] ? -1 : pose.pixels[p] << 16 | pose.pixels[p + 1] << 8 | pose.pixels[p + 2];
  };
  const first = colour(...start);
  if (first < 0) return new Set();
  const seen = new Set([start.join()]), found = [start];
  for (let i = 0; i < found.length; i++) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = [found[i][0] + dx, found[i][1] + dy], key = next.join();
      const c = colour(...next);
      if (seen.has(key) || c < 0 || !sameKind(first, c)) continue;
      seen.add(key);
      found.push(next);
    }
  }
  return new Set(found.map(([u, v]) => spot(u - pose.originx, v - pose.originy)));
}

// What a tap picks up. On a sprite that is mostly one colour, narrow the match
// until it is a part instead of the whole body.
export function partAt(pose, x, y, sameKind) {
  const all = pointsOf(pose).length;
  let area = patchAt(pose, x, y, sameKind);
  const lab = value => { const { l, c, h } = toLch(unpack(value)); return [l, c * Math.cos(h * Math.PI / 180), c * Math.sin(h * Math.PI / 180)]; };
  const known = new Map();
  const seen = value => { if (!known.has(value)) known.set(value, lab(value)); return known.get(value); };
  for (const limit of [.34, .28, .23, .19, .15, .12, .09, .06]) {
    if (area.size <= all * .3) break;
    area = patchAt(pose, x, y, (first, next) => Math.hypot(...seen(first).map((v, i) => v - seen(next)[i])) < limit);
  }
  return enclosed(pose, area);
}

// Include eyes, highlights and badges that sit inside the part.
function enclosed(pose, area) {
  if (!area.size) return area;
  const spots = [...area].map(unspot), xs = spots.map(p => p[0]), ys = spots.map(p => p[1]);
  const l = Math.min(...xs) - 1, r = Math.max(...xs) + 1, t = Math.min(...ys) - 1, b = Math.max(...ys) + 1;
  const outside = new Set([spot(l, t)]), queue = [[l, t]];
  for (let i = 0; i < queue.length; i++) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = queue[i][0] + dx, y = queue[i][1] + dy, id = spot(x, y);
      if (x < l || x > r || y < t || y > b || outside.has(id) || area.has(id)) continue;
      outside.add(id);
      queue.push([x, y]);
    }
  }
  return new Set([...area, ...areaWhere(pose, (x, y) => x > l && x < r && y > t && y < b && !outside.has(spot(x, y)))]);
}

export function areaWhere(pose, keep) {
  return new Set(pointsOf(pose, keep).map(p => spot(p.x, p.y)));
}

// Find the same part in another pose of the animation.
export function sameArea(area, pose, other) {
  const points = [...area].map(id => {
    const [x, y] = unspot(id), p = ((y + pose.originy) * pose.w + x + pose.originx) * 4;
    return { x, y, colour: pose.pixels[p] << 16 | pose.pixels[p + 1] << 8 | pose.pixels[p + 2] };
  });
  const at = follow(points, other);
  if (at.flip || at.score < Math.max(.5, followed)) return null;
  return new Set(points.map(p => spot(p.x + at.dx, p.y + at.dy)));
}

export const areaFrom = spots => new Set(spots.map(p => spot(...p)));
export const spotsOf = area => [...area].map(unspot);
export const inArea = (area, x, y) => area.has(spot(x, y));

// Ready-made moves. Each step is [across, up, lean, crouch].
export const motions = [
  ['Breathe', 14, [[0, 0, 0, 0], [0, 0, 0, 1], [0, 0, 0, 1], [0, 0, 0, 0]]],
  ['Bounce', 5, [[0, 0, 0, 2], [0, 0, 0, 0], [0, 3, 0, 0], [0, 5, 0, 0], [0, 3, 0, 0], [0, 0, 0, 0]]],
  ['Float', 9, [[0, 5, 0, 0], [0, 6, 0, 0], [0, 7, 0, 0], [0, 8, 0, 0], [0, 7, 0, 0], [0, 6, 0, 0]]],
  ['Sway', 9, [[0, 0, -2, 0], [0, 0, 0, 0], [0, 0, 2, 0], [0, 0, 0, 0]]],
  ['Shake', 3, [[-1, 0, 0, 0], [1, 0, 0, 0], [-1, 0, 0, 0], [1, 0, 0, 0]]],
  ['Jump', 5, [[0, 0, 0, 4], [0, 8, 0, -1], [0, 14, 0, 0], [0, 14, 0, 0], [0, 8, 0, 0], [0, 0, 0, 3]]],
  ['Dash', 4, [[-2, 0, -3, 2], [4, 0, 6, 2], [8, 0, 8, 2], [6, 0, 5, 1], [2, 0, 2, 0]]],
  ['Recoil', 4, [[0, 0, 0, 0], [-3, 0, -6, 0], [-4, 0, -8, 1], [-2, 0, -4, 0], [0, 0, 0, 0]]],
];

export function applyMotion(entries, [, ticks, steps], frames, looping) {
  // A single pose needs copies to move at all. Longer animations keep their
  // length, because attacks are timed by it.
  const n = entries.length < 2 ? steps.length : entries.length;
  const total = frames.reduce((sum, pose) => sum + pose.ticks, 0);
  return Array.from({ length: n }, (_, i) => {
    const entry = entries[Math.min(i, entries.length - 1)];
    const [x, up, lean, crouch] = steps[n >= steps.length ? i % steps.length : Math.round(i * (steps.length - 1) / Math.max(1, n - 1))];
    return { ...entry, x, y: up ? -up : 0, lean, crouch, ticks: n === entries.length ? entry.ticks : looping ? ticks : Math.max(1, Math.round(total / n)) };
  });
}
