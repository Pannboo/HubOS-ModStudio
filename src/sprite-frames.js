import { animationTemplate, parseAnimation, writeAnimation } from './animation.js';

export const poseNames = {
  CHARACTER_IDLE: 'Idle',
  CHARACTER_HIT: 'Hit reaction',
  CHARACTER_MOVE: 'Move',
  CHARACTER_SHOOT: 'Shoot',
  BUSTER: 'Buster attachment',
  CHARACTER_SWING_HAND: 'Swing weapon',
  CHARACTER_SWING_HILT: 'Swing sword',
  CHARACTER_THROW: 'Throw',
  IDLE: 'Idle portrait',
  TALK: 'Talking portrait',
};

export function poseLabel(state) {
  const [move, direction] = state.split('_');
  const movement = { IDLE: 'Stand', WALK: 'Walk', RUN: 'Run' }[move];
  const compass = { U: 'up', UR: 'up-right', R: 'right', DR: 'down-right', D: 'down', DL: 'down-left', L: 'left', UL: 'up-left' }[direction];
  return poseNames[state] ?? (movement && compass ? movement + ' ' + compass : state.replaceAll('_', ' '));
}

export function frameFromTemplate(slot) {
  const [w, h] = { battle: [40, 40], overworld: [32, 36], mug: [40, 48], emotions: [40, 16], tile: [40, 30], enemy: [40, 40], background: [240, 160] }[slot];
  return { w, h, source: animationTemplate(slot, w, h) };
}

export function makeFrames(source, readPixels) {
  const { states, errors } = parseAnimation(source);
  if (errors.length) throw new Error('Fix the animation text before drawing. ' + errors[0]);
  const pixelCache = new Map();
  let pixelsUsed = 0;
  for (const [state, frames] of states) {
    states.set(state, frames.map((frame) => {
      const { x, y, blank } = frame;
      const w = blank ? 16 : frame.w;
      const h = blank ? 12 : frame.h;
      if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > 2048 || h > 2048 ||
          (!blank && (!Number.isInteger(x) || !Number.isInteger(y)))) {
        throw new Error('The sprite editor needs whole-pixel frame positions and sizes.');
      }
      const key = blank ? 'blank' : [x, y, w, h].join(',');
      if (!pixelCache.has(key)) {
        pixelsUsed += w * h;
        if (pixelsUsed > 2048 * 2048) throw new Error('This animation uses too many unique pixels to edit together.');
        pixelCache.set(key, !blank && readPixels ? readPixels(x, y, w, h) : new Uint8ClampedArray(w * h * 4));
      }
      return { ...frame, w, h, pixels: pixelCache.get(key) };
    }));
  }
  return states;
}

export const pixelIndex = (frame, x, y) => (y * frame.w + x) * 4;
export const hasInk = (frame) => frame.pixels.some((value, index) => index % 4 === 3 && value !== 0);
export const readColor = (frame, x, y) => frame.pixels.slice(pixelIndex(frame, x, y), pixelIndex(frame, x, y) + 4);

export function colorHex(color) {
  return '#' + Array.from(color.slice(0, 3), (value) => value.toString(16).padStart(2, '0')).join('');
}

export function rgba(hex) {
  return Uint8ClampedArray.of(...[1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16)), 255);
}

export function drawLine(frame, from, to, color) {
  let { x, y } = from;
  const dx = Math.abs(to.x - x);
  const dy = -Math.abs(to.y - y);
  const sx = Math.sign(to.x - x);
  const sy = Math.sign(to.y - y);
  let error = dx + dy;
  for (;;) {
    frame.pixels.set(color, pixelIndex(frame, x, y));
    if (x === to.x && y === to.y) return;
    const twice = error * 2;
    if (twice >= dy) { error += dy; x += sx; }
    if (twice <= dx) { error += dx; y += sy; }
  }
}

export function fillRegion(frame, x, y, color) {
  const original = readColor(frame, x, y);
  if (original.every((channel, index) => channel === color[index])) return;
  const stack = [];
  function visit(pixel) {
    const start = pixel * 4;
    if (!original.every((channel, index) => channel === frame.pixels[start + index])) return;
    frame.pixels.set(color, start);
    stack.push(pixel);
  }
  visit(y * frame.w + x);
  while (stack.length) {
    const pixel = stack.pop();
    if (pixel % frame.w > 0) visit(pixel - 1);
    if (pixel % frame.w < frame.w - 1) visit(pixel + 1);
    if (pixel >= frame.w) visit(pixel - frame.w);
    if (pixel < frame.w * (frame.h - 1)) visit(pixel + frame.w);
  }
}

export function recolorFrames(states, original, replacement) {
  const changed = new WeakMap();
  return new Map([...states].map(([state, frames]) => [state, frames.map((frame) => {
    let pixels = changed.get(frame.pixels);
    if (!pixels) {
      pixels = frame.pixels.slice();
      const [red, green, blue] = original;
      const ink = replacement.slice(0, 3);
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index + 3] && pixels[index] === red && pixels[index + 1] === green && pixels[index + 2] === blue) {
          pixels.set(ink, index);
        }
      }
      changed.set(frame.pixels, pixels);
    }
    return { ...frame, pixels };
  })]));
}

export function resizeFrame(frame, w, h, dx = 0, dy = 0) {
  const pixels = new Uint8ClampedArray(w * h * 4);
  const startX = Math.max(-dx, 0);
  const endX = Math.min(w - dx, frame.w);
  if (endX > startX) {
    for (let y = Math.max(-dy, 0); y < Math.min(h - dy, frame.h); y++) {
      pixels.set(frame.pixels.subarray(pixelIndex(frame, startX, y), pixelIndex(frame, endX, y)), ((y + dy) * w + startX + dx) * 4);
    }
  }
  return { ...frame, w, h, pixels };
}

export function reusePose(source, target) {
  const dx = source.originx - target.originx;
  const dy = source.originy - target.originy;
  const points = new Map([...target.points].map(([key, point]) => [key, { x: point.x + dx, y: point.y + dy }]));
  return { ...source, ticks: target.ticks, points, flipX: target.flipX, flipY: target.flipY };
}

export function fillEmptyPoses(states, idle) {
  const drawn = new WeakMap();
  return new Map([...states].map(([state, frames]) => [state, frames.map((frame) => {
    if (frame.blank || ['BUSTER', 'BLADE', 'SHIELD'].includes(state)) return frame;
    if (!drawn.has(frame.pixels)) drawn.set(frame.pixels, hasInk(frame));
    return drawn.get(frame.pixels) ? frame : reusePose(idle, frame);
  })]));
}

export function packFrames(states, maxSide = 2048) {
  const sprites = new Map();
  for (const frames of states.values()) {
    for (const frame of frames) {
      if (!frame.blank && !sprites.has(frame.pixels)) {
        if (frame.w > maxSide || frame.h > maxSide) throw new Error('A pose is too large for a HubOS sprite sheet.');
        sprites.set(frame.pixels, { w: frame.w, h: frame.h, pixels: frame.pixels });
      }
    }
  }
  const sorted = [...sprites.values()].sort((a, b) => b.h - a.h || b.w - a.w);
  const widest = sorted.reduce((width, frame) => Math.max(width, frame.w), 1);
  let width = 1;
  let height = 1;
  for (const wrap of [...new Set([Math.min(256, maxSide), Math.min(512, maxSide), Math.min(1024, maxSide), maxSide])]) {
    if (wrap < widest) continue;
    width = 1;
    height = 1;
    let x = 0;
    let y = 0;
    let rowHeight = 0;
    for (const sprite of sorted) {
      if (x + sprite.w > wrap) { x = 0; y += rowHeight + 1; rowHeight = 0; }
      sprite.x = x;
      sprite.y = y;
      width = Math.max(width, x + sprite.w);
      height = Math.max(height, y + sprite.h);
      x += sprite.w + 1;
      rowHeight = Math.max(rowHeight, sprite.h);
    }
    if (height <= maxSide) break;
  }
  if (height > maxSide) throw new Error('The poses do not fit in a 2048 × 2048 sprite sheet. Try fewer or smaller poses.');
  const packed = new Map([...states].map(([name, frames]) => [name, frames.map((frame) => {
    if (frame.blank) return frame;
    const { x, y } = sprites.get(frame.pixels);
    return { ...frame, x, y };
  })]));
  return { sprites: sorted, width, height, animation: writeAnimation(packed) };
}
