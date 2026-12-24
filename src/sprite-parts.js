// Cut parts from scanned sheets and place them on Navi frames. A part keeps its
// distance from an anchor near the feet, so parts from different sheets meet.
import { alignPose, poseBounds, prepareClip } from './smart-sheet.js';
import { resizeFrame } from './sprite-frames.js';
import { composite, newLayer, redraw, redrawSheet } from './sprite-layers.js';

const cellAt = (block, [row, column]) => block.rows[row]?.[column];

export function readCell({ image }, cell) {
  const { x, y, w, h, members } = cell;
  const pixels = new Uint8ClampedArray(w * h * 4);
  if (members) {
    // Skip neighbouring sprites that reach into the same rectangle.
    for (const i of members) {
      const u = i % image.width - x, v = Math.floor(i / image.width) - y;
      pixels.set(image.data.subarray(i * 4, i * 4 + 4), (v * w + u) * 4);
    }
  } else {
    for (let v = 0; v < h; v++) {
      const from = ((y + v) * image.width + x) * 4;
      pixels.set(image.data.subarray(from, from + w * 4), v * w * 4);
    }
  }
  return { w, h, pixels };
}

function feet(sheet, cell) {
  const pose = readCell(sheet, cell);
  const box = poseBounds(pose);
  const ink = resizeFrame({ ...pose, originx: 0, originy: 0 }, box.w, box.h, -box.x, -box.y);
  const { originx, originy } = alignPose(ink);
  return { x: box.x + originx, y: box.y + originy };
}

// Outlined boxes share one registration point. Loose poses each need their own.
export function anchorFor(sheet, block, cell) {
  if (!block || block.loose) return cell.ink === null ? { x: 0, y: 0 } : feet(sheet, cell);
  if (block.overlayOf) {
    const { x, y } = anchorFor(sheet, block.overlayOf);
    return { x: x - block.shift.x, y: y - block.shift.y };
  }
  if (!block.anchor) {
    const first = block.rows.flat().find(c => c.ink);
    block.anchor = first ? feet(sheet, first) : { x: 0, y: 0 };
  }
  return block.anchor;
}

export function insideOutline(points, x, y) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i], [bx, by] = points[j];
    if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

// The outline is in cell pixels. Keep what is inside it, or remove it.
export function cutPart(sheet, block, cell, { outline, remove = false } = {}) {
  if (!cell || cell.ink === null) return null;
  const pose = readCell(sheet, cell);
  if (outline?.length > 2) {
    for (let y = 0; y < pose.h; y++) {
      for (let x = 0; x < pose.w; x++) {
        if (insideOutline(outline, x + .5, y + .5) === remove) pose.pixels.fill(0, (y * pose.w + x) * 4, (y * pose.w + x) * 4 + 4);
      }
    }
  }
  const box = poseBounds(pose);
  if (!box) return null;
  const { pixels } = resizeFrame(pose, box.w, box.h, -box.x, -box.y);
  const anchor = anchorFor(sheet, block, cell);
  return { x: box.x - anchor.x, y: box.y - anchor.y, w: box.w, h: box.h, pixels };
}

export function movePart(part, { x = 0, y = 0, flip = false } = {}) {
  if (!part) return null;
  let { pixels } = part;
  if (flip) {
    pixels = new Uint8ClampedArray(pixels.length);
    for (let v = 0; v < part.h; v++) {
      for (let u = 0; u < part.w; u++) {
        const from = (v * part.w + u) * 4;
        pixels.set(part.pixels.subarray(from, from + 4), (v * part.w + part.w - 1 - u) * 4);
      }
    }
  }
  // Mirror around the anchor so a flipped helmet stays over the feet.
  return { ...part, pixels, x: (flip ? 1 - part.x - part.w : part.x) + x, y: part.y + y };
}

function stamp(part, w, h, originx, originy) {
  return resizeFrame({ ...part, originx: 0, originy: 0 }, w, h, part.x + originx, part.y + originy).pixels;
}

// Build new frames. Each entry lists a part, or null, for every layer.
export function buildFrames(entries, { state = '', ticks = 6, corner = false, flipX = false } = {}) {
  const parts = entries.flat().filter(Boolean);
  if (!parts.length) throw new Error('Choose at least one visible pose.');
  const left = Math.min(...parts.map(p => p.x), corner ? Infinity : 0) - (corner ? 0 : 1);
  const top = Math.min(...parts.map(p => p.y), corner ? Infinity : 0) - (corner ? 0 : 1);
  const w = Math.max(...parts.map(p => p.x + p.w), 1) - left + (corner ? 0 : 1);
  const h = Math.max(...parts.map(p => p.y + p.h), 1) - top + (corner ? 0 : 1);
  if (w > 512 || h > 512) throw new Error('A pose is larger than 512 pixels. Cut it down or move the part closer.');
  const flat = entries[0].map(() => newLayer(''));
  const cache = new Map();
  const poses = entries.map(entry => {
    const cels = entry.map(part => {
      if (!part) return null;
      if (!cache.has(part)) cache.set(part, stamp(part, w, h, -left, -top));
      return cache.get(part);
    });
    const pose = { w, h, cels, originx: corner ? 0 : -left, originy: corner ? 0 : -top };
    const pixels = composite(pose, flat);
    return { ...pose, pixels, height: poseBounds({ w, h, pixels })?.h ?? h };
  });
  return prepareClip(poses, state, ticks).map(pose => ({ ...pose, flipX }));
}

export function grow(pose, left, top, right, bottom) {
  if (!left && !top && !right && !bottom) return pose;
  const w = pose.w + left + right, h = pose.h + top + bottom;
  if (w > 512 || h > 512) throw new Error('A pose would grow past 512 pixels. Move the part closer.');
  const fit = pixels => pixels && resizeFrame({ ...pose, pixels }, w, h, left, top).pixels;
  return {
    ...pose, w, h, cels: pose.cels.map(fit), pixels: fit(pose.pixels),
    originx: pose.originx + left, originy: pose.originy + top,
    points: new Map([...pose.points].map(([key, p]) => [key, { x: p.x + left, y: p.y + top }])),
  };
}

// Put one part on one layer, enlarging the canvas where the part sticks out.
export function placePart(pose, layers, index, part) {
  if (!part) return redraw({ ...pose, cels: pose.cels.with(index, null) }, layers);
  const x = pose.originx + part.x, y = pose.originy + part.y;
  const bigger = grow(pose, Math.max(0, -x), Math.max(0, -y), Math.max(0, x + part.w - pose.w), Math.max(0, y + part.h - pose.h));
  return redraw({ ...bigger, blank: false, cels: bigger.cels.with(index, stamp(part, bigger.w, bigger.h, bigger.originx, bigger.originy)) }, layers);
}

export function addLayer(states, layers, name, behind = false) {
  if (layers.length >= 16) throw new Error('This sheet already has 16 layers. Delete one or replace an existing layer.');
  const order = layers.map((_, i) => i);
  const next = behind ? [newLayer(name), ...layers] : [...layers, newLayer(name)];
  return { layers: next, states: redrawSheet(states, next, behind ? [-1, ...order] : [...order, -1]), index: behind ? 0 : layers.length };
}

// Repeat a short animation so a longer part, such as a waving cape, can play.
export function stretchFrames(frames, count) {
  return Array.from({ length: Math.max(count, frames.length) }, (_, i) => frames[i % frames.length]);
}

// A shorter part sequence repeats, so one helmet can cover a whole animation.
export function layerParts(frames, layers, index, parts) {
  return frames.map((pose, i) => placePart(pose, layers, index, parts[i % parts.length]));
}

const battle = 'battle', overworld = 'overworld';
const compass = ['U', 'UR', 'R', 'DR', 'D'];
const row = (r, n, from = 0) => Array.from({ length: n }, (_, i) => [r, from + i]);

function directions(idle, walk, frames) {
  const moves = {};
  for (const [i, way] of compass.entries()) {
    for (const [action, r, n] of [['IDLE', idle, 1], ['WALK', walk, frames], ['RUN', walk, frames]]) {
      moves[action + '_' + way] = { cells: row(r + i, n) };
      if (way.includes('R')) moves[action + '_' + way.replace('R', 'L')] = { cells: row(r + i, n), flipX: true };
    }
  }
  return moves;
}

// Known row orders. Sheets ripped from the same game share these layouts, so
// match the number of poses per row instead of the picture itself.
const presets = [
  {
    slot: battle, rows: '1,9,1,2,2,4,8,4,8,4,1,4,4,2,4,1,4', name: 'Battle Network 5 Navi',
    moves: {
      CHARACTER_IDLE: { cells: [[0, 0]] }, CHARACTER_HIT: { cells: [[15, 0]], ticks: 16 },
      CHARACTER_MOVE: { cells: [[4, 0], [4, 1], [3, 0], [3, 1]], ticks: 3 },
      CHARACTER_SHOOT: { cells: row(11, 4), ticks: 5 }, CHARACTER_SWING_HAND: { cells: row(12, 4), ticks: 5 },
      CHARACTER_SWING_HILT: { cells: row(5, 4), ticks: 5 }, CHARACTER_THROW: { cells: row(6, 8), ticks: 5 },
    },
  },
  {
    slot: battle, rows: '6,4,1,5,2,2,3,2,1,1,2,1,2,1,2,2', name: 'Battle Network 5 caped Navi',
    moves: {
      CHARACTER_IDLE: { cells: row(0, 6) }, CHARACTER_HIT: { cells: [[2, 0]], ticks: 16 },
      CHARACTER_MOVE: { cells: [[8, 0], [8, 0], [8, 0], [8, 0]], ticks: 3 },
      CHARACTER_SHOOT: { cells: row(3, 4, 1), ticks: 5 }, CHARACTER_SWING_HAND: { cells: [...row(6, 3), [6, 2]], ticks: 5 },
      CHARACTER_SWING_HILT: { cells: [...row(6, 3), [6, 2]], ticks: 5 }, CHARACTER_THROW: { cells: [...row(6, 3), ...row(7, 2)], ticks: 5 },
    },
  },
  {
    slot: battle, loose: true, rows: '17,13,14,14,14,11', name: 'Battle Network 6 MegaMan',
    moves: {
      CHARACTER_IDLE: { cells: [[0, 0]] }, CHARACTER_HIT: { cells: [[0, 15]], ticks: 16 },
      CHARACTER_MOVE: { cells: [[0, 0], [0, 2], [0, 3], [0, 0]], ticks: 3 },
      CHARACTER_SHOOT: { cells: [[0, 4], [0, 5], [0, 4], [0, 4]], ticks: 5 },
      CHARACTER_SWING_HAND: { cells: row(0, 4, 11), ticks: 5 }, CHARACTER_SWING_HILT: { cells: row(0, 4, 11), ticks: 5 },
      CHARACTER_THROW: { cells: [...row(1, 4, 7), [1, 10]], ticks: 5 },
    },
  },
  { slot: overworld, rows: '1,1,1,1,1,6,6,6,6,6', name: 'Battle Network walking Navi', moves: directions(0, 5, 6) },
];

export function findPreset(sheet, slot) {
  for (const preset of presets) {
    if (preset.slot !== slot) continue;
    const block = sheet.blocks.find(b => !b.overlayOf && Boolean(b.loose) === Boolean(preset.loose) &&
      (b.rows.map(r => r.length).join() + ',').startsWith(preset.rows + ','));
    if (block && Object.values(preset.moves).every(({ cells }) => cells.every(cell => cellAt(block, cell)?.ink !== undefined))) return { ...preset, block };
  }
  return null;
}

// Import every known move at once. The matching helmet or cape block goes on a
// layer of its own so it can be hidden, recoloured or swapped later.
export function applyPreset(preset, sheet, { states, layers }, name) {
  const { block } = preset;
  let index = 1;
  if (block.overlay) {
    if (layers.length === 1) ({ states, layers, index } = addLayer(states, layers, name + ' overlay'));
    else index = layers.length - 1;
  }
  const updated = new Map(states);
  const cache = new Map();
  const cut = (from, cell) => {
    if (!cache.has(cell)) cache.set(cell, cutPart(sheet, from, cell));
    return cache.get(cell);
  };
  for (const [state, { cells, ticks, flipX }] of Object.entries(preset.moves)) {
    const entries = cells.map(at => {
      const entry = Array(layers.length).fill(null);
      entry[0] = cut(block, cellAt(block, at));
      if (block.overlay) entry[index] = cut(block.overlay, cellAt(block.overlay, at));
      return entry;
    });
    const speed = ticks ?? (state.startsWith('RUN') ? 5 : 8);
    updated.set(state, buildFrames(entries, { state, ticks: speed, flipX }).map(pose => redraw(pose, layers)));
  }
  return { states: updated, layers, index: 0 };
}

// Some sheets show the same pose again in other colours. Learn the swap from
// poses with an identical silhouette.
export function findVariants(sheet) {
  const shapes = new Map();
  const found = [];
  const seen = new Set();
  for (const block of sheet.blocks) {
    for (const [r, cells] of block.rows.entries()) {
      for (const [c, cell] of cells.entries()) {
        if (!cell.ink || cell.ink.area < 150 || cell.w * cell.h > 128 * 128) continue;
        const pose = readCell(sheet, cell);
        let mask = pose.w + 'x' + pose.h + ':';
        let bits = 0;
        for (let i = 0; i < pose.w * pose.h; i++) {
          bits = bits << 1 | (pose.pixels[i * 4 + 3] ? 1 : 0);
          if (i % 16 === 15) { mask += String.fromCharCode(bits); bits = 0; }
        }
        const base = shapes.get(mask);
        if (!base) { shapes.set(mask, pose); continue; }
        const swaps = new Map();
        let steady = 0, total = 0;
        for (let p = 0; p < pose.pixels.length; p += 4) {
          if (!pose.pixels[p + 3]) continue;
          const key = base.pixels.slice(p, p + 3).join();
          const value = pose.pixels.slice(p, p + 3).join();
          if (!swaps.has(key)) swaps.set(key, value);
          total++;
          if (swaps.get(key) === value) steady++;
        }
        const changed = [...swaps].filter(([a, b]) => a !== b);
        const id = JSON.stringify([...swaps].sort());
        if (steady < total * .97 || changed.length < 5 || new Set(changed.map(s => s[1])).size < 5 || seen.has(id)) continue;
        seen.add(id);
        found.push({ row: r, column: c, cell, from: [...swaps.keys()].map(k => k.split(',').map(Number)), to: [...swaps.values()].map(k => k.split(',').map(Number)) });
      }
    }
  }
  return found;
}
