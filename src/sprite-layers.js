import { deflateSync, inflateSync } from 'fflate';
import { encodeExtraFile } from './package-files.js';
import { colorHex, drawLine, pixelIndex, resizeFrame } from './sprite-frames.js';

export const newLayer = (name) => ({ name, visible: true, locked: false, opacity: 100 });
export const maxLayers = 16;
const maxBytes = 64 * 1024 * 1024;

export function mapPoses(states, change) {
  const cache = new Map();
  return new Map([...states].map(([name, poses]) => [name, poses.map((pose) => {
    if (!cache.has(pose)) cache.set(pose, change(pose));
    return cache.get(pose);
  })]));
}

// Each animation frame has a cell per layer. Empty cells cost no bitmap memory.
export function composite(pose, layers) {
  const indices = layers.flatMap((layer, i) => layer.visible && layer.opacity && pose.cels[i] ? [i] : []);
  if (indices.length === 1 && layers[indices[0]].opacity === 100) return pose.cels[indices[0]];
  const output = new Uint8ClampedArray(pose.w * pose.h * 4);
  for (const i of indices) {
    const pixels = pose.cels[i];
    const opacity = layers[i].opacity / 100;
    for (let p = 0; p < pixels.length; p += 4) {
      if (!pixels[p + 3]) continue;
      const alpha = pixels[p + 3] / 255 * opacity;
      const background = output[p + 3] / 255 * (1 - alpha);
      for (let c = p; c < p + 3; c++) {
        output[c] = (pixels[c] * alpha + output[c] * background) / (alpha + background);
      }
      output[p + 3] = (alpha + background) * 255;
    }
  }
  return output;
}

export function redraw(pose, layers) {
  return { ...pose, pixels: composite(pose, layers) };
}

// Many HubOS poses reference the same atlas cell. Keep sharing that bitmap when
// compositing the entire sheet, even if their timings or attachment points differ.
export function redrawSheet(states, layers, order) {
  const ids = new Map();
  const cache = new Map();
  const keyFor = pixels => {
    if (!ids.has(pixels)) ids.set(pixels, ids.size);
    return ids.get(pixels);
  };
  return mapPoses(states, pose => {
    const cels = order ? order.map(i => pose.cels[i] ?? null) : pose.cels;
    const key = [pose.w, pose.h, ...cels.map(keyFor)].join(',');
    if (!cache.has(key)) cache.set(key, composite({ ...pose, cels }, layers));
    return { ...pose, cels, pixels: cache.get(key) };
  });
}

export function resizeLayers(pose, layers, w, h) {
  const cels = pose.cels.map((pixels) => pixels && resizeFrame({ ...pose, pixels }, w, h).pixels);
  return redraw({ ...pose, cels, w, h }, layers);
}

export function encodeLayers(states, layers, palette) {
  const bitmaps = [];
  const cache = new Map();
  let total = 0;
  function encode(pixels) {
    if (!pixels) return null;
    if (!cache.has(pixels)) {
      total += pixels.byteLength;
      if (total > maxBytes) throw new Error('This sheet has over 64 MiB of layered pixels. Remove unused layers or reduce frame sizes.');
      cache.set(pixels, bitmaps.length);
      bitmaps.push(encodeExtraFile(deflateSync(new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength))));
    }
    return cache.get(pixels);
  }
  const frames = [...states.values()].flat().map((pose) => pose.cels.map(encode));
  return { layers, palette, frames, bitmaps };
}

export function openLayers(states, data) {
  if (!data) {
    return {
      layers: [newLayer('Base')], palette: [],
      states: mapPoses(states, (pose) => ({ ...pose, cels: [pose.pixels] })),
    };
  }
  const { layers, palette, frames, bitmaps } = data;
  const invalid = () => { throw new Error('Layer data does not match the artwork. Check the editable project file.'); };
  if (!Array.isArray(layers) || !layers.length || layers.length > maxLayers ||
      !Array.isArray(palette) || palette.length > 64 || palette.some((value) => !/^#[a-f0-9]{6}$/i.test(value)) ||
      !Array.isArray(frames) || !Array.isArray(bitmaps) ||
      layers.some((layer) => !layer || typeof layer.name !== 'string' || layer.name.length > 48 ||
        typeof layer.visible !== 'boolean' || typeof layer.locked !== 'boolean' ||
        !Number.isInteger(layer.opacity) || layer.opacity < 0 || layer.opacity > 100)) invalid();
  let total = 0;
  let position = 0;
  const cache = new Map();
  function decode(pose) {
    const refs = frames[position++];
    if (!Array.isArray(refs) || refs.length !== layers.length) invalid();
    const size = pose.w * pose.h * 4;
    const cels = refs.map((id) => {
      if (id === null) return null;
      if (!Number.isInteger(id) || id < 0 || typeof bitmaps[id] !== 'string') invalid();
      if (!cache.has(id)) {
        total += size;
        if (total > maxBytes) invalid();
        const compressed = Uint8Array.from(atob(bitmaps[id]), (char) => char.charCodeAt(0));
        const bytes = inflateSync(compressed, { out: new Uint8Array(size + 1) });
        if (bytes.length !== size) invalid();
        cache.set(id, new Uint8ClampedArray(bytes.buffer, 0, size));
      }
      if (cache.get(id).length !== size) invalid();
      return cache.get(id);
    });
    return { ...pose, cels };
  }
  const decoded = new Map([...states].map(([name, poses]) => [name, poses.map(decode)]));
  if (position !== frames.length) invalid();
  return { layers: structuredClone(layers), palette: [...palette], states: decoded };
}

export function paletteFrom(frame, limit = 24) {
  const counts = new Map();
  for (let i = 0; i < frame.pixels.length; i += 4) {
    if (!frame.pixels[i + 3]) continue;
    const rgb = (frame.pixels[i] << 16) + (frame.pixels[i + 1] << 8) + frame.pixels[i + 2];
    counts.set(rgb, (counts.get(rgb) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit)
    .map(([rgb]) => colorHex([rgb >> 16, (rgb >> 8) & 255, rgb & 255]));
}

export function stroke(pose, from, to, color, tool, size, mirrorX, mirrorY) {
  const plot = (a, b) => {
    const start = -Math.floor((size - 1) / 2);
    for (let y = start; y < start + size; y++) {
      for (let x = start; x < start + size; x++) {
        const clamp = (point) => ({
          x: Math.max(0, Math.min(pose.w - 1, point.x + x)),
          y: Math.max(0, Math.min(pose.h - 1, point.y + y)),
        });
        const p = clamp(a);
        const q = clamp(b);
        drawLine(pose, p, q, color);
        const horizontal = ({ x, y }) => ({ x: pose.w - 1 - x, y });
        const vertical = ({ x, y }) => ({ x, y: pose.h - 1 - y });
        if (mirrorX) drawLine(pose, horizontal(p), horizontal(q), color);
        if (mirrorY) drawLine(pose, vertical(p), vertical(q), color);
        if (mirrorX && mirrorY) drawLine(pose, vertical(horizontal(p)), vertical(horizontal(q)), color);
      }
    }
  };
  if (tool === 'rectangle') {
    const cornerA = { x: from.x, y: to.y };
    const cornerB = { x: to.x, y: from.y };
    plot(from, cornerA);
    plot(cornerA, to);
    plot(to, cornerB);
    plot(cornerB, from);
  } else if (tool === 'ellipse') {
    const cx = (from.x + to.x) / 2;
    const cy = (from.y + to.y) / 2;
    const rx = Math.abs(from.x - cx);
    const ry = Math.abs(from.y - cy);
    const steps = Math.ceil(2 * Math.PI * Math.max(1, rx, ry));
    let last;
    for (let i = 0; i <= steps; i++) {
      const angle = 2 * Math.PI * i / steps;
      const point = { x: Math.round(cx + rx * Math.cos(angle)), y: Math.round(cy + ry * Math.sin(angle)) };
      plot(last ?? point, point);
      last = point;
    }
  } else plot(from, to);
}

export function selectionPixels(frame, box, dx, dy, copy) {
  const pixels = frame.pixels.slice();
  if (!copy) {
    for (let y = box.top; y <= box.bottom; y++) {
      pixels.fill(0, pixelIndex(frame, box.left, y), pixelIndex(frame, box.right + 1, y));
    }
  }
  for (let y = box.top; y <= box.bottom; y++) {
    for (let x = box.left; x <= box.right; x++) {
      const src = pixelIndex(frame, x, y);
      if (!frame.pixels[src + 3] || x + dx < 0 || y + dy < 0 || x + dx >= frame.w || y + dy >= frame.h) continue;
      pixels.set(frame.pixels.subarray(src, src + 4), pixelIndex(frame, x + dx, y + dy));
    }
  }
  return pixels;
}
