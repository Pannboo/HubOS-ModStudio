// Read ripped game sheets at their original size. Two layouts are common:
// outlined boxes, where every box shares one registration point, and loose
// poses on a flat colour. Everything here works on plain RGBA so it can be
// tested without a canvas.
export const sheetLimits = { side: 8192, pixels: 32 * 1024 * 1024, bytes: 24 * 1024 * 1024, poses: 2000 };

const opaque = 32;

function words({ data }) {
  return new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4);
}

const visible = value => value >>> 24 >= opaque;

// Exact flat colour covering most of the outer edge, or null when transparent.
export function flatBackground(image) {
  const { width, height } = image;
  const px = words(image);
  const counts = new Map();
  const add = i => counts.set(px[i], (counts.get(px[i]) ?? 0) + 1);
  for (let x = 0; x < width; x++) { add(x); add((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { add(y * width); add(y * width + width - 1); }
  const [[value, count]] = [...counts].sort((a, b) => b[1] - a[1]);
  return visible(value) && count >= (width + height) * 2 * .6 ? value : null;
}

// Clear only exact matches. Game sheets have flat backdrops, and pale armour
// can sit within a few shades of one.
export function clearColour(image, value) {
  if (value === null) return image;
  const data = image.data.slice();
  const px = words({ data });
  for (let i = 0; i < px.length; i++) if (px[i] === value) px[i] = 0;
  return { width: image.width, height: image.height, data };
}

function boxesFor(px, width, height, colour) {
  const across = new Uint16Array(px.length);
  const down = new Uint16Array(px.length);
  // Distance the line continues to the right and downwards from each pixel.
  for (let i = px.length - 1; i >= 0; i--) {
    if (px[i] !== colour) continue;
    across[i] = (i + 1) % width ? across[i + 1] + 1 : 1;
    down[i] = i + width < px.length ? down[i + width] + 1 : 1;
  }
  const boxes = [];
  const min = 12;
  for (let i = 0; i < px.length; i++) {
    if (across[i] < min || down[i] < min) continue;
    const x = i % width, y = Math.floor(i / width);
    // The nearest line leading down from the top edge closes the box.
    let w = 0, h = 0;
    for (let dx = min - 1; dx < across[i] && !w; dx++) if (down[i + dx] >= min) w = dx;
    if (!w) continue;
    for (let dy = min - 1; dy < Math.min(down[i], down[i + w]) && !h; dy++) if (across[i + dy * width] > w) h = dy;
    if (h) boxes.push({ x: x + 1, y: y + 1, w: w - 1, h: h - 1 });
  }
  return boxes;
}

// Outlines are thin. Text panels and solid artwork also contain rectangles of
// one colour, but the pixels on both sides of an edge match it there.
function outlined(px, width, height, { x, y, w, h }, colour) {
  let same = 0, total = 0;
  const check = (u, v) => {
    if (u < 0 || v < 0 || u >= width || v >= height) return;
    total++;
    if (px[v * width + u] === colour) same++;
  };
  for (let i = 0; i < w; i++) for (const v of [y - 2, y, y + h - 1, y + h + 1]) check(x + i, v);
  for (let i = 0; i < h; i++) for (const u of [x - 2, x, x + w - 1, x + w + 1]) check(u, y + i);
  return same <= total * .06;
}

// A box outline is one exact colour that forms at least a few closed boxes.
function findBoxes(image) {
  const { width, height } = image;
  const px = words(image);
  const runs = new Map();
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 1, start = 0; x <= width; x++) {
      if (x < width && px[row + x] === px[row + start]) continue;
      const value = px[row + start];
      if (x - start >= 14 && visible(value)) runs.set(value, Math.max(runs.get(value) ?? 0, x - start));
      start = x;
    }
  }
  const candidates = [...runs].sort((a, b) => b[1] - a[1]).slice(0, 12);
  let best = { boxes: [] };
  for (const [colour] of candidates) {
    const boxes = boxesFor(px, width, height, colour).filter(box => outlined(px, width, height, box, colour));
    if (boxes.length >= 3 && boxes.length > best.boxes.length) best = { colour, boxes };
  }
  return best.boxes.length ? best : null;
}

function inkBounds(px, width, { x, y, w, h }) {
  let left = x + w, right = -1, top = y + h, bottom = -1, area = 0;
  for (let j = y; j < y + h; j++) {
    for (let i = x; i < x + w; i++) {
      if (!visible(px[j * width + i])) continue;
      if (i < left) left = i;
      if (i > right) right = i;
      if (j < top) top = j;
      bottom = j;
      area++;
    }
  }
  return area ? { x: left, y: top, w: right - left + 1, h: bottom - top + 1, area } : null;
}

// Swatches are equal solid squares in a strip. Read each strip left to right.
// Returns them with their position so they are not mistaken for poses.
export function findPalettes(image, skip = []) {
  const { width, height } = image;
  const px = words(image);
  const used = new Uint8Array(px.length);
  for (const box of skip) {
    for (let y = box.y - 1; y <= box.y + box.h; y++) used.fill(1, y * width + Math.max(0, box.x - 1), y * width + box.x + box.w + 1);
  }
  const palettes = [];
  const solid = (x, y, size) => {
    if (x + size > width || y + size > height) return false;
    const value = px[y * width + x];
    if (!visible(value)) return false;
    for (let j = y; j < y + size; j++) {
      for (let i = x; i < x + size; i++) if (px[j * width + i] !== value || used[j * width + i]) return false;
    }
    return true;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      // Start only at a corner that has clear space above and to the left.
      if (!visible(px[i]) || used[i] || (x && visible(px[i - 1])) || (y && visible(px[i - width]))) continue;
      let size = 0;
      while (y + size < height && size < 33 && px[(y + size) * width + x] === px[i]) size++;
      if (size < 4 || size > 32) continue;
      const colours = [];
      let at = x, blanks = 0;
      while (colours.length < 64) {
        if (solid(at, y, size)) { colours.push(px[y * width + at]); blanks = 0; }
        // A missing entry can leave a hole in the strip. Keep its position.
        else if (at + size < width && !visible(px[y * width + at]) && solid(at + size, y, size) && !blanks) { colours.push(null); blanks = 1; }
        else break;
        at += size;
      }
      const w = colours.length * size;
      if (colours.length < 8 || new Set(colours).size < 4) continue;
      // The strip must end cleanly underneath, unlike a slice of a picture.
      let below = 0;
      for (let a = x; a < x + w; a++) if (y + size < height && visible(px[(y + size) * width + a])) below++;
      if (below > w * .1) continue;
      for (let j = y; j < y + size; j++) used.fill(1, j * width + x, j * width + x + w);
      palettes.push({ x, y, w, h: size, colours: colours.map(value => value === null ? null : [value & 255, value >>> 8 & 255, value >>> 16 & 255]) });
    }
  }
  return palettes;
}

function rowsOf(boxes) {
  // Boxes in one animation touch and share a height.
  const rows = [];
  const waiting = new Map(boxes.map(box => [box.x + ',' + box.y + ',' + box.h, box]));
  const starts = new Set(boxes);
  for (const box of boxes) {
    const next = waiting.get((box.x + box.w + 1) + ',' + box.y + ',' + box.h);
    if (next) starts.delete(next);
  }
  for (let box of boxes) {
    if (!starts.has(box)) continue;
    const row = [];
    while (box) {
      row.push(box);
      box = waiting.get((box.x + box.w + 1) + ',' + box.y + ',' + box.h);
    }
    rows.push(row);
  }
  return rows;
}

// Consecutive rows with one box size and left edge are one set of drawings.
function blocksOf(rows) {
  const blocks = [];
  for (const row of rows) {
    const { x, y, w, h } = row[0];
    const block = blocks.find(b => b.w === w && b.h === h && b.x === x && y - b.bottom <= 2);
    if (block) { block.rows.push(row); block.bottom = y + h; }
    else blocks.push({ x, y, w, h, bottom: y + h, rows: [row] });
  }
  return blocks;
}

function matches(px, width, body, part, dx, dy) {
  // An overlay repeats details from the body, such as an ear or collar. The
  // right shift puts those same-coloured pixels on top of each other.
  let hits = 0;
  for (let y = part.ink.y; y < part.ink.y + part.ink.h; y++) {
    for (let x = part.ink.x; x < part.ink.x + part.ink.w; x++) {
      const value = px[y * width + x];
      if (!visible(value)) continue;
      const u = x - part.x + dx, v = y - part.y + dy;
      if (u >= 0 && v >= 0 && u < body.w && v < body.h && px[(body.y + v) * width + body.x + u] === value) hits++;
    }
  }
  return hits;
}

function pairBlocks(blocks, px, width) {
  for (const part of blocks) {
    const signature = part.rows.map(row => row.length).join();
    const body = blocks.find(b => b !== part && !b.overlayOf && b.x < part.x && b.rows.length > 1 &&
      b.rows.map(row => row.length).join() === signature && Math.abs(b.y - part.y) < b.h);
    if (!body) continue;
    // Matching boxes line up already. Otherwise find the constant shift that
    // keeps the overlay on the body across every pose.
    // Boxes are usually centred on each other, so that is the starting guess.
    let shift = { x: Math.round((body.w - part.w) / 2), y: Math.round((body.h - part.h) / 2) };
    const rangeX = Math.abs(body.w - part.w), rangeY = Math.abs(body.h - part.h);
    if (rangeX || rangeY) {
      const pairs = part.rows.flatMap((row, r) => row.map((cell, c) => [body.rows[r][c], cell])).filter(([a, b]) => a.ink && b.ink);
      let best = pairs.reduce((sum, [a, b]) => sum + matches(px, width, a, b, shift.x, shift.y), 0);
      for (let y = -rangeY; y <= rangeY; y++) {
        for (let x = -rangeX; x <= rangeX; x++) {
          const score = pairs.reduce((sum, [a, b]) => sum + matches(px, width, a, b, x, y), 0);
          if (score > best) { best = score; shift = { x, y }; }
        }
      }
    }
    part.overlayOf = body;
    part.shift = shift;
    body.overlay = part;
  }
}

// Join pixels separated by small gaps, such as a sliced warp effect.
function components(px, width, height, gap) {
  const seen = new Uint8Array(px.length);
  const parts = [];
  const stack = [];
  for (let start = 0; start < px.length; start++) {
    if (seen[start] || !visible(px[start])) continue;
    let left = width, right = 0, top = height, bottom = 0, area = 0;
    const colours = new Map();
    const members = [];
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop();
      const x = i % width, y = (i - x) / width;
      members.push(i);
      area++;
      colours.set(px[i], (colours.get(px[i]) ?? 0) + 1);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (let v = Math.max(0, y - gap); v <= Math.min(height - 1, y + gap); v++) {
        for (let u = Math.max(0, x - gap); u <= Math.min(width - 1, x + gap); u++) {
          const j = v * width + u;
          if (seen[j] || !visible(px[j])) continue;
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    parts.push({ x: left, y: top, w: right - left + 1, h: bottom - top + 1, area, common: Math.max(...colours.values()), members });
  }
  return parts;
}

function looseRows(image, gap) {
  const { width, height } = image;
  const px = words(image);
  // A photo or uneven backdrop has no clear space between poses.
  if (px.reduce((n, value) => n + !visible(value), 0) < px.length * .05) return [];
  const poses = components(px, width, height, gap).filter(p => {
    if (p.area < 12 || p.h < 5) return false;
    // Credits are large flat panels of one colour.
    return !(p.w > 110 && p.h > 45 && p.area > p.w * p.h * .35 && p.common > p.area * .5);
  });
  if (!poses.length) return [];
  const heights = poses.map(p => p.h).sort((a, b) => a - b);
  const typical = heights[Math.floor(heights.length / 2)];
  const rows = [];
  // Place full-size poses first. Loose sparks then join the row they sit in.
  const isLarge = pose => pose.h >= typical * .7;
  for (const pose of poses.toSorted((a, b) => isLarge(b) - isLarge(a) || a.y + a.h - b.y - b.h)) {
    const bottom = pose.y + pose.h;
    const shared = r => Math.min(r.bottom, bottom) - Math.max(r.top, pose.y);
    const row = rows.filter(r => shared(r) > Math.min(pose.h, r.bottom - r.top) * .5).sort((a, b) => shared(b) - shared(a))[0];
    if (row) {
      row.cells.push(pose);
      if (isLarge(pose)) { row.top = Math.min(row.top, pose.y); row.bottom = Math.max(row.bottom, bottom); }
    } else rows.push({ top: pose.y, bottom, cells: [pose] });
  }
  return rows.sort((a, b) => a.bottom - b.bottom).map(row => row.cells.sort((a, b) => a.x - b.x));
}

export function scanSheet(source, { gap = 3 } = {}) {
  const { width, height } = source;
  if (width > sheetLimits.side || height > sheetLimits.side || width * height > sheetLimits.pixels) {
    throw new Error('Use a sheet up to 8192 pixels on each side and 32 megapixels in total.');
  }
  const background = flatBackground(source);
  const image = clearColour(source, background);
  const px = words(image);
  let framed = findBoxes(image);
  if (framed) {
    let inside = 0, total = 0;
    for (const box of framed.boxes) {
      box.ink = inkBounds(px, width, box);
      inside += box.ink?.area ?? 0;
    }
    for (const value of px) if (visible(value) && value !== framed.colour) total++;
    // A few framed icons on a loose sheet don't describe its layout.
    if (inside < total * .5) framed = null;
  }
  const blocks = framed ? blocksOf(rowsOf(framed.boxes)) : [];
  if (framed) pairBlocks(blocks, px, width);
  const palettes = findPalettes(image, framed?.boxes);
  // Whatever is left has no boxes. Clear the parts already read, then join
  // nearby pixels into poses.
  const rest = { width, height, data: image.data.slice() };
  const restPx = words(rest);
  const clear = (x, y, w, h) => {
    for (let j = Math.max(0, y); j < Math.min(height, y + h); j++) restPx.fill(0, j * width + Math.max(0, x), j * width + Math.min(width, x + w));
  };
  for (const { x, y, w, h } of palettes) clear(x, y, w, h);
  for (const { x, y, w, h } of framed?.boxes ?? []) clear(x - 1, y - 1, w + 2, h + 2);
  const rows = looseRows(rest, gap).map(cells => cells.map(({ x, y, w, h, area, members }) => ({ x, y, w, h, members, ink: { x, y, w, h, area } })));
  if (rows.length) blocks.push({ x: 0, y: 0, w: 0, h: 0, rows, loose: true });
  const count = blocks.reduce((n, b) => n + b.rows.flat().length, 0);
  if (!count) throw new Error('No separate sprites found. A sheet with an uneven background works better in the Smart Sprite Sheet Importer.');
  if (count > sheetLimits.poses) throw new Error('This sheet has more than ' + sheetLimits.poses + ' separate pieces. Crop it into sections first.');
  return { image, boxed: Boolean(framed), background, blocks, palettes, count };
}
