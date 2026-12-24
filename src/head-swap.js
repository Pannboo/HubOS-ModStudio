// Find a character's head and follow it through every animation. Game sprites
// usually redraw the body and move the same head, so the pixels that travel
// together are the head.
import { placePart } from './sprite-parts.js';
import { redraw } from './sprite-layers.js';
import { hasInk, reusePose } from './sprite-frames.js';

const colourAt = (pose, x, y) => {
  if (x < 0 || y < 0 || x >= pose.w || y >= pose.h) return -1;
  const p = (y * pose.w + x) * 4, { pixels } = pose;
  return pixels[p + 3] < 32 ? -1 : pixels[p] << 16 | pixels[p + 1] << 8 | pixels[p + 2];
};

export function pointsOf(pose, keep) {
  const points = [];
  for (let y = 0; y < pose.h; y++) {
    for (let x = 0; x < pose.w; x++) {
      const colour = colourAt(pose, x, y);
      if (colour >= 0 && (!keep || keep(x - pose.originx, y - pose.originy))) points.push({ x: x - pose.originx, y: y - pose.originy, colour });
    }
  }
  return points;
}

function mirrored(pose) {
  const pixels = new Uint8ClampedArray(pose.pixels.length);
  for (let y = 0; y < pose.h; y++) {
    for (let x = 0; x < pose.w; x++) {
      const p = (y * pose.w + x) * 4;
      pixels.set(pose.pixels.subarray(p, p + 4), (y * pose.w + pose.w - 1 - x) * 4);
    }
  }
  return { ...pose, pixels, originx: pose.w - 1 - pose.originx };
}

// Exact shades count fully. Nearby shades count a little, so a hit flash or a
// slightly redrawn head can still be followed.
function likeness(a, b) {
  if (a === b) return 1;
  if (b < 0) return 0;
  const far = Math.abs((a >> 16) - (b >> 16)) + Math.abs((a >> 8 & 255) - (b >> 8 & 255)) + Math.abs((a & 255) - (b & 255));
  return far > 150 ? 0 : .5 * (1 - far / 150);
}

const reach = 24;
function search(points, pose) {
  let best = { score: 0, dx: 0, dy: 0 };
  if (!points.length) return best;
  // Try a sample first and measure only the promising places in full.
  const step = Math.max(1, Math.floor(points.length / 60));
  const sample = points.filter((_, i) => i % step === 0);
  const measure = (list, dx, dy) => {
    let total = 0;
    for (const { x, y, colour } of list) total += likeness(colour, colourAt(pose, x + dx + pose.originx, y + dy + pose.originy));
    return total / list.length;
  };
  const places = [];
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach; dx++) places.push({ dx, dy, score: measure(sample, dx, dy) - (Math.abs(dx) + Math.abs(dy)) * .001 });
  }
  for (const { dx, dy } of places.sort((a, b) => b.score - a.score).slice(0, 12)) {
    const score = measure(points, dx, dy);
    if (score > best.score) best = { score, dx, dy };
  }
  return best;
}

export const followed = .28;
export function follow(points, pose) {
  const plain = search(points, pose);
  if (plain.score > .6) return plain;
  const other = search(points, mirrored(pose));
  return other.score > plain.score + .12 ? { ...other, flip: true } : plain;
}

// Poses share one drawing in many animations. Look at each drawing once.
function drawings(states) {
  const seen = new Map();
  for (const frames of states.values()) for (const pose of frames) if (!pose.blank && !seen.has(pose.pixels)) seen.set(pose.pixels, pose);
  return [...seen.values()];
}

// Collect the largest connected piece from points keyed by position.
function largest(points, id) {
  let kept = [];
  const left = new Map(points.map(p => [id(p.x, p.y), p]));
  while (left.size) {
    const [first] = left.values();
    const piece = [first];
    left.delete(id(first.x, first.y));
    for (let i = 0; i < piece.length; i++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const key = id(piece[i].x + dx, piece[i].y + dy);
          if (left.has(key)) { piece.push(left.get(key)); left.delete(key); }
        }
      }
    }
    if (piece.length > kept.length) kept = piece;
  }
  return kept;
}

function partFrom(points) {
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x + 1, h = Math.max(...ys) - y + 1;
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (const p of points) pixels.set([p.colour >> 16, p.colour >> 8 & 255, p.colour & 255, 255], ((p.y - y) * w + p.x - x) * 4);
  return { x, y, w, h, pixels };
}

// neck moves the lower edge of the head up or down in pixels.
export function findHead(states, idle, neck = 0) {
  const all = pointsOf(idle);
  if (!all.length) return null;
  const top = Math.min(...all.map(p => p.y));
  const height = Math.max(1, -top);
  const seed = all.filter(p => p.y < top + height * .36);
  const others = drawings(states).filter(pose => pose.pixels !== idle.pixels)
    .map(pose => ({ pose, ...follow(seed, pose) })).filter(({ score, flip }) => score > .5 && !flip);
  // Without other poses to compare, cut straight across.
  const steady = all.filter(p => p.y < top + height * .6 && (others.length < 3 || others.filter(({ pose, dx, dy }) =>
    colourAt(pose, p.x + dx + pose.originx, p.y + dy + pose.originy) === p.colour).length >= others.length * .35));
  const rows = new Map();
  for (const p of steady) rows.set(p.y, (rows.get(p.y) ?? 0) + 1);
  // The neck is the thinnest steady row below the face.
  let line = Math.round(top + height * .42), thin = Infinity;
  for (let y = Math.round(top + height * .27); y <= top + height * .46; y++) {
    const n = rows.get(y) ?? 0;
    if (n < thin) { thin = n; line = y; }
  }
  line += neck;
  const id = (x, y) => (y - top) * 1024 + x + 512;
  const allowed = (neck > 0 ? all : steady).filter(p => p.y <= line);
  // Leave specks from the body behind.
  const kept = largest(allowed, id);
  // Fill gaps, such as eyes that blink in other poses.
  const spans = new Map();
  for (const { x, y } of kept) {
    const span = spans.get(y) ?? [x, x];
    spans.set(y, [Math.min(span[0], x), Math.max(span[1], x)]);
  }
  const points = all.filter(({ x, y }) => { const span = spans.get(y); return span && x >= span[0] && x <= span[1]; });
  if (points.length < 12) return null;
  const bottom = Math.max(...points.map(p => p.y));
  // Heads meet at the middle of the neck. Hair can hang to one side of it.
  const base = points.filter(p => p.y > bottom - 4).map(p => p.x).sort((a, b) => a - b);
  // Some sheets keep the whole head, with its hair or scarf, on a second layer.
  const at = idle.cels?.findIndex((cel, i) => {
    if (!i || !cel) return false;
    const ink = pointsOf({ ...idle, pixels: cel });
    return ink.length > points.length * .5 && ink.filter(p => p.y <= bottom).length > ink.length * .6;
  }) ?? -1;
  const extra = at > 0 ? largest(pointsOf({ ...idle, pixels: idle.cels[at] }), id) : [];
  const whole = new Map([...points, ...extra].map(p => [id(p.x, p.y), p]));
  const inHead = new Set(points.map(p => id(p.x, p.y)));
  const body = new Set(all.filter(p => !inHead.has(id(p.x, p.y))).map(p => p.colour));
  const own = new Set(points.map(p => p.colour).filter(colour => !body.has(colour)));
  return { idle, points, own, part: partFrom([...whole.values()]), neck: { x: base[base.length >> 1], y: bottom }, layer: at, flipX: idle.flipX };
}

const mirrorPart = part => {
  const { pixels } = mirrored({ ...part, originx: 0, originy: 0 });
  return { ...part, pixels, x: -part.x - part.w + 1 };
};

// Lift the old head out of every frame and put the new one in the same place.
// Something drawn in front of the old head, like a raised hand, stays in front.
// A pose that hides or turns its head can't be matched, so it uses the idle pose.
// The streaks of a warp have no head and stay as they are.
// The idle pose must come from the same states, so that it has every layer.
export function swapHead(states, layers, index, head, donor, { idle, x = 0, y = 0 }) {
  const located = new Map(), moved = new Map(), reused = new Set();
  // Animations can share a drawing but stand it on a different anchor.
  const once = (cache, pose, make) => {
    const list = cache.get(pose.pixels) ?? cache.set(pose.pixels, []).get(pose.pixels);
    let found = list.find(([x, y]) => x === pose.originx && y === pose.originy);
    if (!found) list.push(found = [pose.originx, pose.originy, make(pose)]);
    return found[2];
  };
  const locate = pose => once(located, pose, () => follow(head.points, pose));
  const whole = pose => once(moved, pose, change);
  const updated = new Map([...states].map(([name, frames]) => [name, frames.map(pose => {
    if (pose.blank || !hasInk(pose)) return pose;
    if (locate(pose).score >= followed) return reusePose(whole(pose), pose);
    if (name.endsWith('MOVE') || locate(idle).score < followed) return pose;
    reused.add(name);
    return reusePose(whole(idle), pose);
  })]));
  return { states: updated, reused: [...reused] };

  function change(pose) {
    const at = locate(pose);
    const covered = new Set();
    const front = [];
    const cels = pose.cels.map(cel => cel?.slice());
    for (const p of head.points) {
      const px = (at.flip ? -(p.x + at.dx) : p.x + at.dx) + pose.originx, py = p.y + at.dy + pose.originy;
      const colour = colourAt(pose, px, py);
      if (colour < 0) continue;
      if (at.score > .6 && likeness(p.colour, colour) < .1) { front.push([px, py]); continue; }
      covered.add(py * pose.w + px);
    }
    const blocked = new Set(clumps(front, 7).map(([px, py]) => py * pose.w + px));
    for (const [px, py] of front) if (!blocked.has(py * pose.w + px)) covered.add(py * pose.w + px);
    for (const p of scraps(pose, covered, head, at)) covered.add(p);
    cels.forEach((cel, i) => {
      if (i === head.layer) cel?.fill(0);
      else if (cel) for (const p of covered) cel.fill(0, p * 4, p * 4 + 4);
    });
    const turn = Boolean(at.flip) !== (Boolean(donor.flipX) !== Boolean(head.flipX));
    const part = turn ? mirrorPart(donor.part) : { ...donor.part, pixels: donor.part.pixels.slice() };
    const side = turn ? -donor.neck.x : donor.neck.x;
    const neckX = at.flip ? -(head.neck.x + at.dx) : head.neck.x + at.dx;
    part.x += neckX - side + (at.flip ? -x : x);
    part.y += head.neck.y + at.dy - donor.neck.y + y;
    for (const p of blocked) {
      const u = p % pose.w - pose.originx - part.x, v = Math.floor(p / pose.w) - pose.originy - part.y;
      if (u >= 0 && v >= 0 && u < part.w && v < part.h) part.pixels.fill(0, (v * part.w + u) * 4, (v * part.w + u) * 4 + 4);
    }
    return placePart(redraw({ ...pose, cels }, layers), layers, index, part);
  }
}

// Lifting a head that was drawn slightly larger leaves bits of its edge behind.
const pad = 10;
function scraps(pose, covered, { part, own }, { dx, dy, flip }) {
  const x0 = (flip ? -(part.x + dx + part.w - 1) : part.x + dx) + pose.originx - pad, y0 = part.y + dy + pose.originy - pad;
  const seen = new Set(covered), found = [];
  const ink = p => pose.pixels[p * 4 + 3] >= 32;
  for (let y = Math.max(0, y0); y < Math.min(pose.h, y0 + part.h + 2 * pad); y++) {
    for (let x = Math.max(0, x0); x < Math.min(pose.w, x0 + part.w + 2 * pad); x++) {
      const start = y * pose.w + x;
      if (seen.has(start) || !ink(start)) continue;
      const piece = [start];
      seen.add(start);
      for (let i = 0; i < piece.length; i++) {
        const px = piece[i] % pose.w, py = Math.floor(piece[i] / pose.w);
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const next = (py + b) * pose.w + px + a;
          if (px + a < 0 || py + b < 0 || px + a >= pose.w || py + b >= pose.h || seen.has(next) || !ink(next)) continue;
          seen.add(next);
          piece.push(next);
        }
      }
      const hair = piece.filter(p => own.has(colourAt(pose, p % pose.w, Math.floor(p / pose.w)))).length;
      if (piece.length < 16 || piece.length < 200 && hair > piece.length * .6) found.push(...piece);
    }
  }
  return found;
}

function clumps(points, size) {
  const left = new Map(points.map(p => [p.join(), p]));
  const found = [];
  while (left.size) {
    const [first] = left.values();
    const piece = [first];
    left.delete(first.join());
    for (let i = 0; i < piece.length; i++) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = [piece[i][0] + dx, piece[i][1] + dy].join();
        if (left.has(key)) { piece.push(left.get(key)); left.delete(key); }
      }
    }
    if (piece.length >= size) found.push(...piece);
  }
  return found;
}

// The neck position in a pose, or null when the head can't be found.
export function neckAt(head, pose) {
  const at = follow(head.points, pose);
  if (at.score < followed) return null;
  const x = head.neck.x + at.dx;
  return { x: at.flip ? -x : x, y: head.neck.y + at.dy, flip: Boolean(at.flip) };
}

// The pixels a head covers in a pose, measured from the anchor.
export function headSpots(head, pose) {
  const at = follow(head.points, pose);
  if (at.score < followed) return [];
  return head.points.map(p => [at.flip ? -(p.x + at.dx) : p.x + at.dx, p.y + at.dy]);
}
