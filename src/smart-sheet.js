import { battleStates } from './animation.js';

export const suggestedOrder = ['CHARACTER_IDLE', 'CHARACTER_MOVE', 'CHARACTER_SHOOT', 'CHARACTER_SWING_HAND', 'CHARACTER_HIT', 'CHARACTER_THROW'];
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
const clamp = (x, max) => Math.max(0, Math.min(max, x));

// The outer edge is usually empty. Use a median so a stray weapon or speck
// on the edge doesn't change the key colour for the whole sheet.
export function backgroundKey({ width, height, data }) {
  const channels = [[], [], []];
  let transparent = 0;
  function sample(x, y) {
    const i = (y * width + x) * 4;
    if (data[i + 3] < 32) transparent++;
    else channels.forEach((channel, c) => channel.push(data[i + c]));
  }
  for (let x = 0; x < width; x++) { sample(x, 0); sample(x, height - 1); }
  for (let y = 0; y < height; y++) { sample(0, y); sample(width - 1, y); }
  if (transparent > channels[0].length) return null;
  const key = channels.map(median);
  return channels.every((values, i) => values.filter(v => Math.abs(v - key[i]) < 25).length >= values.length * .7) ? key : null;
}

export function removeBackground(source, key, tolerance = 50) {
  const data = source.data.slice();
  if (key) {
    const green = key[1] - Math.max(key[0], key[2]) > 100;
    for (let p = 0; p < data.length; p += 4) {
      const distance = Math.max(Math.abs(data[p] - key[0]), Math.abs(data[p + 1] - key[1]), Math.abs(data[p + 2] - key[2]));
      const excess = data[p + 1] - Math.max(data[p], data[p + 2]);
      if (distance <= tolerance || (green && tolerance && excess > Math.max(40, 230 - tolerance * 2.6))) {
        data.fill(0, p, p + 4);
      } else if (green && tolerance && excess > 0 && distance < 220) {
        // Suppress green spill in the antialiased outline.
        data[p + 1] -= Math.min(tolerance * 2, excess);
      }
    }
  }
  return { width: source.width, height: source.height, data };
}

function runs(counts, gap) {
  const result = [];
  for (let i = 0; i < counts.length; i++) {
    if (!counts[i]) continue;
    const last = result.at(-1);
    if (last && i - last.end <= gap) last.end = i + 1;
    else result.push({ start: i, end: i + 1 });
  }
  return result;
}

function bounds(image, x0, y0, x1, y1) {
  let left = x1, right = -1, top = y1, bottom = -1, area = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (image.data[(y * image.width + x) * 4 + 3] < 32) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      area++;
    }
  }
  if (!area) return null;
  return { x: left, y: top, w: right - left + 1, h: bottom - top + 1, area };
}

export function poseBounds({ w, h, pixels }) {
  return bounds({ width: w, data: pixels }, 0, 0, w, h);
}

// A tap far outside the character can change the crop, scale and chin guide.
// Ignore only tiny groups beyond a wide empty strip, keeping nearby details
// and other full poses. The original PNG and all editable layers stay intact.
export function trimStrayPixels(image) {
  const { width, height, data } = image;
  const cols = new Uint32Array(width), rows = new Uint32Array(height);
  let area = 0;
  for (let i = 0; i < width * height; i++) {
    if (data[4*i + 3] < 32) continue;
    cols[i % width]++;
    rows[Math.floor(i / width)]++;
    area++;
  }
  const limit = Math.min(4, Math.floor(area / 100));
  if (!limit) return image;
  function margin(counts, reverse) {
    let count = 0, previous = -1;
    for (let i = 0; i < counts.length; i++) {
      const value = counts[reverse ? counts.length - 1 - i : i];
      if (!value) continue;
      if (count && i - previous > 12) return i;
      count += value;
      if (count > limit) return 0;
      previous = i;
    }
    return 0;
  }
  const left = margin(cols, false), right = width - margin(cols, true);
  const top = margin(rows, false), bottom = height - margin(rows, true);
  if (!left && !top && right === width && bottom === height) return image;
  const w = right - left, h = bottom - top;
  const out = new Uint8ClampedArray(w*h*4);
  for (let y = 0; y < h; y++) {
    const start = ((top+y)*width + left) * 4;
    out.set(data.subarray(start, start + w*4), y*w*4);
  }
  return { data: out, width: w, height: h };
}

export function typicalHeight(rows) {
  return median(rows.flat().map(box => box.h));
}

// Split horizontal bands first, then detect each band's own column gaps.
// All coordinates are measured on the original, unscaled source.
export function detectRows(image, grid) {
  const { width, height, data } = image;
  const rows = [];
  if (grid) {
    const { columns, lines } = grid;
    if (![columns, lines].every(n => Number.isInteger(n) && n >= 1 && n <= 128) || columns * lines > 128) {
      throw new Error('Use whole numbers and up to 128 cells.');
    }
    const x = i => Math.round(i * width / columns);
    const y = i => Math.round(i * height / lines);
    for (let r = 0; r < lines; r++) {
      const cells = [];
      for (let c = 0; c < columns; c++) {
        const box = bounds(image, x(c), y(r), x(c + 1), y(r + 1));
        if (box) cells.push(box);
      }
      if (cells.length) rows.push(cells);
    }
  } else {
    const lines = new Uint16Array(height);
    for (let p = 3; p < data.length; p += 4) if (data[p] >= 32) lines[Math.floor(p / (width * 4))]++;
    for (const { start, end } of runs(lines, Math.floor(height / 300))) {
      const columns = new Uint16Array(width);
      for (let y = start; y < end; y++) {
        for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3] >= 32) columns[x]++;
      }
      const cells = runs(columns, Math.floor((end - start) * .035))
        .map(col => bounds(image, col.start, start, col.end, end))
        .filter(box => box && box.area >= Math.max(2, (end - start) ** 2 * .001));
      if (cells.length) rows.push(cells);
    }
  }
  if (!rows.length) throw new Error('No sprites found. Lower the background tolerance or keep the original colours.');
  if (rows.flat().length > 128) throw new Error('More than 128 sprites found. Try the grid settings or adjust background removal.');
  return rows;
}

function scalePose(image, box, scale, mode) {
  const w = Math.max(1, Math.round(box.w * scale));
  const h = Math.max(1, Math.round(box.h * scale));
  if (w > 512 || h > 512) throw new Error('A pose is too large. Reduce the height or check the grid.');
  const pixels = new Uint8ClampedArray(w * h * 4);
  const sx = box.w / w, sy = box.h / h;
  const source = (x, y) => ((box.y + y) * image.width + box.x + x) * 4;
  const data = image.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dest = (y * w + x) * 4;
      if (mode === 'nearest' || scale >= 1) {
        const p = source(Math.floor((x + .5) * sx), Math.floor((y + .5) * sy));
        pixels.set(data.subarray(p, p + 4), dest);
        continue;
      }
      // Average a source pixel footprint in premultiplied colour space.
      let r = 0, g = 0, b = 0, a = 0, darkest = -1, light = Infinity, peak = 0;
      const x1 = Math.min(box.w, (x + 1) * sx), y1 = Math.min(box.h, (y + 1) * sy);
      for (let j = Math.floor(y * sy); j < y1; j++) {
        const dy = Math.min(j + 1, y1) - Math.max(j, y * sy);
        for (let i = Math.floor(x * sx); i < x1; i++) {
          const p = source(i, j);
          const alpha = data[p + 3] * dy * (Math.min(i + 1, x1) - Math.max(i, x * sx));
          a += alpha;
          r += data[p] * alpha;
          g += data[p + 1] * alpha;
          b += data[p + 2] * alpha;
          if (mode === 'pixel' && alpha >= 100) {
            const l = data[p] + 2 * data[p + 1] + data[p + 2];
            if (l < light) { light = l; darkest = p; }
            peak = Math.max(peak, l);
          }
        }
      }
      const coverage = a / (sx * sy);
      if (mode === 'pixel') {
        if (coverage < 90) continue;
        // Favour the ink along a partially covered edge, without drawing
        // a new black border on sprites that didn't have one.
        const edge = (1 - coverage / 255) * .85;
        // A dark stroke can cover less than half of a pixel. Retain it
        // where it contrasts strongly with the surrounding fill.
        const detail = clamp((peak - (r + 2 * g + b) / a - 120) / 330, .65);
        const ink = darkest < 0 ? 0 : Math.max(edge, detail);
        const mix = (sum, c) => sum / a * (1 - ink) + (ink ? data[darkest + c] * ink : 0);
        pixels.set([mix(r, 0), mix(g, 1), mix(b, 2), 255], dest);
      } else if (coverage >= 35) {
        pixels.set([r / a, g / a, b / a, Math.min(255, coverage * 1.25)], dest);
      }
    }
  }
  return { w, h, pixels };
}

// Restore local contrast after averaging. Only sample visible neighbours so
// the colour of transparent padding cannot bleed into the sprite.
function sharpen({ pixels, w, h }) {
  const original = pixels.slice();
  for (let p = 0; p < pixels.length; p += 4) {
    if (!pixels[p + 3]) continue;
    const x = p / 4 % w;
    const neighbours = [p - w * 4, p + w * 4];
    if (x > 0) neighbours.push(p - 4);
    if (x < w - 1) neighbours.push(p + 4);
    const visible = neighbours.filter(i => original[i + 3]);
    if (!visible.length) continue;
    for (let c = p; c < p + 3; c++) {
      let sum = 0;
      for (const i of visible) sum += original[i + c - p];
      pixels[c] += (original[c] - sum / visible.length) * .55;
    }
  }
}

// Median cut over a bounded histogram. Map all poses together so a colour
// doesn't change shade when switching frames or moves.
function limitColours(poses) {
  const bins = new Map();
  const key = (a, i) => (a[i] >> 3) << 10 | (a[i + 1] >> 3) << 5 | a[i + 2] >> 3;
  for (const { pixels } of poses) {
    for (let i = 0; i < pixels.length; i += 4) {
      if (!pixels[i + 3]) continue;
      const id = key(pixels, i);
      if (!bins.has(id)) bins.set(id, { rgb: [0, 0, 0], count: 0 });
      const bin = bins.get(id);
      bin.count++;
      for (let c = 0; c < 3; c++) bin.rgb[c] += pixels[i + c];
    }
  }
  for (const bin of bins.values()) bin.rgb = bin.rgb.map(v => v / bin.count);
  function group(entries) {
    const min = [255, 255, 255], max = [0, 0, 0];
    let count = 0;
    for (const { rgb, count: n } of entries) {
      count += n;
      for (let c = 0; c < 3; c++) {
        min[c] = Math.min(min[c], rgb[c]);
        max[c] = Math.max(max[c], rgb[c]);
      }
    }
    const ranges = max.map((v, i) => v - min[i]);
    const range = Math.max(...ranges);
    return { entries, count, axis: ranges.indexOf(range), score: range * Math.sqrt(count) };
  }
  const groups = [group([...bins.values()])];
  while (groups.length < 32) {
    groups.sort((a, b) => b.score - a.score);
    if (!groups[0].score) break;
    const { entries, count, axis } = groups.shift();
    entries.sort((a, b) => a.rgb[axis] - b.rgb[axis]);
    let split = 0, weight = 0;
    while (split < entries.length - 1 && weight < count / 2) weight += entries[split++].count;
    groups.push(group(entries.slice(0, split)), group(entries.slice(split)));
  }
  for (const { entries, count } of groups) {
    const rgb = [0, 1, 2].map(c => entries.reduce((s, e) => s + e.rgb[c] * e.count, 0) / count);
    for (const bin of entries) bin.rgb = rgb;
  }
  for (const { pixels } of poses) {
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3]) pixels.set(bins.get(key(pixels, i)).rgb, i);
    }
  }
}

export function alignPose(pose) {
  const { w, h, pixels } = pose;
  const body = [];
  let floor = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (pixels[(y * w + x) * 4 + 3] < 32) continue;
      floor = y;
      // Weight the hips, not the full silhouette of a sword or muzzle flash.
      if (y >= h * .58 && y <= h * .78) body.push(x);
    }
  }
  if (floor < 0) throw new Error('A sprite vanished at this size. Increase the height or use Smooth resizing.');
  return { ...pose, originx: body.length ? median(body) : Math.floor(w / 2), originy: floor };
}

export function fitRows(image, rows, height = 40, mode = 'smooth') {
  if (!Number.isInteger(height) || height < 8 || height > 192) throw new Error('Choose a height between 8 and 192 pixels.');
  if (typeof mode === 'boolean') mode = mode ? 'smooth' : 'nearest';
  if (!['smooth', 'nearest', 'pixel'].includes(mode)) throw new Error('Choose a resizing style.');
  const scale = height / typicalHeight(rows);
  const fitted = rows.map(row => row.map(box => alignPose(scalePose(image, box, scale, mode))));
  const poses = fitted.flat();
  // A shared canvas leaves room to edit, including the full weapon reach.
  const originx = Math.max(...poses.map(p => p.originx)) + 2;
  const originy = Math.max(...poses.map(p => p.originy)) + 2;
  const w = originx + Math.max(...poses.map(p => p.w - p.originx)) + 2;
  const h = originy + Math.max(...poses.map(p => p.h - p.originy)) + 2;
  if (w * h * poses.length > 2048 ** 2) throw new Error('The packed sheet would be too large. Reduce the height.');
  if (mode === 'pixel' && scale < 1) {
    poses.forEach(sharpen);
    limitColours(poses);
  }
  return fitted.map(row => row.map(pose => {
    const pixels = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < pose.h; y++) {
      const offset = ((originy - pose.originy + y) * w + originx - pose.originx) * 4;
      pixels.set(pose.pixels.subarray(y * pose.w * 4, (y + 1) * pose.w * 4), offset);
    }
    return { w, h, pixels, originx, originy, height: pose.h };
  }));
}

// Inspect the forward silhouette near the hands. Cap the buster's reach to
// avoid placing it at the far end of a beam already drawn in the pose.
function weaponPoint(pose, state) {
  const { w, h, originx, originy, height, pixels } = pose;
  const buster = state === 'CHARACTER_SHOOT';
  const reach = buster ? .48 : 1;
  const right = clamp(originx + Math.round(height * reach), w - 1);
  let x = originx, y = Math.max(0, originy - Math.round(height * .5));
  let score = -Infinity;
  for (let row = Math.max(0, originy - Math.round(height * .66)); row < Math.min(h, originy - height * .24); row++) {
    for (let col = right; col >= originx; col--) {
      if (pixels[(row * w + col) * 4 + 3] < 90) continue;
      const value = col - Math.abs(row - (originy - height * .54)) * .55;
      if (value > score) { score = value; x = col; y = row; }
      break;
    }
  }
  return { x, y };
}

export function prepareClip(poses, state, ticks) {
  if (!Number.isInteger(ticks) || ticks < 1 || ticks > 600) throw new Error('Use 1 to 600 game frames per pose.');
  const spec = battleStates[state];
  const point = spec?.point ?? (state === 'CHARACTER_SWING_HAND' ? 'ENDPOINT' : undefined);
  const count = Math.max(poses.length, spec?.count ?? 1);
  return Array.from({ length: count }, (_, i) => {
    const pose = poses[Math.min(i, poses.length - 1)];
    const points = new Map();
    if (point) points.set(point, weaponPoint(pose, state));
    return { ...pose, ticks, points, blank: false, flipX: false, flipY: false };
  });
}
