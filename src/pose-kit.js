import { battleStates, mugStates, overworldStates } from './animation.js';
import { packFrames, rgba } from './sprite-frames.js';
import { newLayer, encodeLayers, redraw } from './sprite-layers.js';
import { fitRows, poseBounds, removeBackground } from './smart-sheet.js';
import { elementColours, elements } from './elements.js';
import { newBattleForm, newForm, newMove } from './navi-moves.js';
import { newProject } from './project.js';

export const timings = {
  CHARACTER_IDLE: [18, 10, 16, 10],
  CHARACTER_MOVE: [4, 4, 4, 4],
  CHARACTER_SHOOT: [4, 5, 4, 8],
  CHARACTER_SWING_HAND: [5, 4, 5, 9],
  CHARACTER_SWING_HILT: [5, 4, 5, 9],
  CHARACTER_THROW: [5, 4, 4, 5, 8],
  CHARACTER_HIT: [4, 6, 6],
  BUSTER: [4, 5, 4, 8],
};
export const defaults = {
  neck: 40,
  hips: 68,
  arm: 24,
  split: 50,
  energy: 100,
  shell: '#6271ed',
  accent: '#58edcf',
  hairColour: '#f58846',
  helmet: 'Falcon',
  hair: 'Sweep',
  armour: 'Core',
  weapon: 'Pulse',
  size: 48,
};

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').imageSmoothingEnabled = false;
  return c;
}
const pixels = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
function stamp(c, data) {
  c.getContext('2d').putImageData(new ImageData(data, c.width, c.height), 0, 0);
  return c;
}

// Trim the whole silhouette, including loose hair and disconnected accessories.
export function cutDrawing(source, key, tolerance, size, mode) {
  const image = removeBackground(source, key, tolerance);
  const box = poseBounds({ pixels: image.data, w: image.width, h: image.height });
  if (!box || box.area < 8) throw new Error('No character found. Lower the tolerance or keep the background.');
  if (box.w > box.h * 1.45) throw new Error('Use one standing character. Crop away scenery or extra poses first.');
  const [[pose]] = fitRows(image, [[box]], size, mode);
  const crop = poseBounds(pose);
  const original = stamp(canvas(pose.w, pose.h), pose.pixels);
  const out = canvas(crop.w, crop.h);
  out.getContext('2d').drawImage(original, -crop.x, -crop.y);
  return out;
}

export function landmarks(w, h, settings) {
  const at = (value, n) => Math.round((value * n) / 100);
  const edge = at(settings.arm, w);
  return {
    neck: at(settings.neck, h),
    hips: at(settings.hips, h),
    left: edge,
    right: w - edge,
    centre: at(settings.split, w),
  };
}

export function partAt(x, y, g) {
  if (y < g.neck) return 'head';
  if (y >= g.hips) return x < g.centre ? 'backLeg' : 'leg';
  if (x < g.left) return 'backArm';
  return x >= g.right ? 'arm' : 'body';
}

const ink = '#10152e',
  white = '#f2fbff',
  steel = '#495477';
function box(ctx, colour, x, y, w, h) {
  ctx.fillStyle = colour;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
}

// A small original pixel mannequin. All sizes are whole pixels at the design resolution.
export function mannequin() {
  const c = canvas(28, 48);
  const b = (...args) => box(c.getContext('2d'), ...args);
  b(ink, 6, 1, 16, 18);
  b(ink, 4, 5, 20, 11);
  b('#edab89', 8, 5, 14, 12);
  b('#ffdeb1', 10, 8, 12, 8);
  b(ink, 13, 9, 2, 4);
  b(ink, 20, 9, 2, 4);
  b(white, 13, 9, 1, 1);
  b(ink, 16, 14, 3, 1);
  b(steel, 5, 7, 3, 7);
  b(ink, 7, 19, 14, 14);
  b(steel, 9, 20, 10, 8);
  b(white, 10, 20, 8, 2);
  for (const [x, foot, hip] of [
    [0, 3, 7],
    [21, 17, 14],
  ]) {
    b(ink, x, 20, 7, 12);
    b(steel, x + 1, 21, 5, 5);
    b(white, x + 2, 21, 3, 1);
    b('#edab89', x + 2, 28, 4, 3);
    b(ink, hip, 33, 7, 8);
    b(steel, hip + 1, 33, 5, 5);
    b(ink, foot, 38, 8, 10);
    b(ink, foot, 44, 10, 4);
    b(steel, foot + 1, 39, 6, 6);
    b(white, foot + 2, 40, 4, 1);
  }
  return c;
}

export function tint(data, colour, strength = 0.65) {
  const target = rgba(colour);
  const out = data.slice();
  const brightness = Math.max(...target.slice(0, 3)) || 1;
  for (let i = 0; i < out.length; i += 4) {
    if (!out[i + 3]) continue;
    const light = Math.max(data[i], data[i + 1], data[i + 2]);
    const amount = strength * Math.min(1, light / 80);
    for (let j = 0; j < 3; j++) out[i + j] = data[i + j] * (1 - amount) + (amount * light * target[j]) / brightness;
  }
  return out;
}

export function rigDrawing(source, settings, colour) {
  const { width: w, height: h } = source;
  const g = landmarks(w, h, settings);
  const src = colour ? tint(pixels(source), colour) : pixels(source);
  const layers = {};
  for (const name of ['leg', 'backLeg', 'body', 'arm', 'backArm', 'head'])
    layers[name] = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const part = partAt((i / 4) % w, Math.floor(i / 4 / w), g);
    layers[part].set(src.subarray(i, i + 4), i);
  }
  for (const key of Object.keys(layers)) layers[key] = stamp(canvas(w, h), layers[key]);
  return { w, h, g, layers, settings: { ...settings, shell: colour || settings.shell } };
}

// Angles are in radians about the shoulder and hip joints. Motion and the
// workshop's trace guides use the same keyframes.
export function motion(state, i, energy = 100) {
  const n = energy / 100;
  let lift = 0,
    reach = 0,
    lean = 0,
    step = 0,
    turn = 0;
  switch (state) {
    case 'CHARACTER_IDLE':
      lift = [0, -1, -1, 0][i];
      lean = [0, 0, 1, 1][i];
      break;
    case 'CHARACTER_MOVE':
      step = [-1, 0, 1, 0][i];
      lift = [0, -2, 0, -2][i];
      lean = 2;
      turn = step * 0.6;
      break;
    case 'CHARACTER_HIT':
      lean = [-5, -3, -1][i];
      lift = [-2, 1, 0][i];
      turn = [0.78, 0.43, 0.1][i];
      break;
    case 'CHARACTER_SHOOT':
      turn = [0.6, 1.57, 1.57, 0.85][i];
      reach = [0, 4, 2, 0][i];
      lean = [0, 2, -1, 0][i];
      break;
    case 'CHARACTER_SWING_HAND':
    case 'CHARACTER_SWING_HILT':
      turn = [2.8, 2.1, 1.25, 0.48][i];
      lean = [-2, 1, 4, 1][i];
      reach = [0, 1, 3, 1][i];
      break;
    case 'CHARACTER_THROW':
      turn = [0, 3.35, 2.55, 1.5, 0.35][i];
      lean = [-1, -2, 1, 3, 0][i];
      break;
  }
  return {
    step: (step || 0) * n,
    lift: Math.round((lift || 0) * n),
    lean: Math.round((lean || 0) * n),
    turn: turn || 0,
    reach: Math.round((reach || 0) * n),
  };
}

export const kitLayers = ['Body', 'Equipment', 'Effects'].map(newLayer);
export function poseFor(rig, state, i) {
  const { w, h, layers, g, settings: s } = rig;
  const { step, lift, lean, turn, reach } = motion(state, i, s.energy);
  const originx = Math.ceil(w / 2) + 14,
    originy = h + 14;
  const width = w + 62,
    height = h + 19;
  const x = originx - Math.floor(w / 2),
    y = originy - h + 1;
  const sheets = kitLayers.map(() => canvas(width, height));
  const [ctx, gear, fx] = sheets.map((c) => c.getContext('2d'));
  const points = new Map();
  const ticks = timings[state][i];
  const base = { w: width, h: height, originx, originy, points, ticks, blank: false };
  if (state === 'BUSTER') {
    points.set('ENDPOINT', { x: 0, y: 0 });
    return redraw(
      { ...base, w: 1, h: 1, originx: 0, originy: 0, cels: [new Uint8ClampedArray(4), null, null] },
      kitLayers,
    );
  }
  const torsoX = x + lean,
    torsoY = y + lift;
  function joint(part, px, py, angle, dx, dy) {
    ctx.save();
    ctx.translate(x + px + dx, y + py + dy);
    ctx.rotate(angle);
    ctx.drawImage(layers[part], -px, -py);
    ctx.restore();
  }
  const shoulder = g.neck + 2;
  const swinging = state.includes('SWING');
  const firing = state === 'CHARACTER_SHOOT';
  const attacking = swinging || firing || state === 'CHARACTER_THROW';
  const armX = g.right + Math.floor((w - g.right) / 2);
  const armLength = Math.max(2, g.hips - shoulder - 2);
  const handX = torsoX + armX + reach + Math.round(Math.sin(turn) * armLength);
  const handY = torsoY + shoulder + Math.round(Math.cos(turn) * armLength);
  const hX = originx + lean;
  const chest = torsoY + g.neck;
  const radius = Math.max(3, Math.min(8, Math.round(w * 0.26)));
  const core = (col, ...args) => box(gear, col, ...args);
  const shell = s.shell,
    trim = s.accent;
  if (step || lift || lean) {
    // Fill small seams where articulated pieces meet.
    box(ctx, ink, originx - w * 0.17 + lean / 2, y + g.hips - 4, w * 0.34, 6);
    box(ctx, ink, torsoX + g.left, chest + 1, g.right - g.left, 4);
  }
  joint('backLeg', g.centre - 3, g.hips, step * 0.55, Math.round(lean * 0.45), step < 0 ? -2 : 0);
  joint('leg', g.centre + 3, g.hips, -step * 0.55, Math.round(lean * 0.45), step > 0 ? -2 : 0);
  joint('backArm', g.left - 2, shoulder, attacking ? -0.42 : -turn, lean, lift);
  ctx.drawImage(layers.body, torsoX, torsoY);
  ctx.drawImage(layers.head, torsoX, torsoY);
  if (s.hair !== 'None') {
    const hair = s.hairColour;
    core(ink, hX - radius - 2, torsoY - 1, radius * 2 + 3, 5);
    core(hair, hX - radius - 1, torsoY, radius * 2 + 1, 3);
    for (let j = 0; j < 4; j++) {
      const length = s.hair === 'Twin tails' ? 8 + j * 2 : 4 + j;
      core(hair, hX - radius - 2 - j, torsoY + j + 1, 4, length);
      if (s.hair === 'Twin tails') core(hair, hX + radius + j, torsoY + j + 1, 3, length);
      if (s.hair === 'Sweep') core(hair, hX - j * 2, torsoY + 2, 3, j + 2);
    }
  }
  if (s.helmet !== 'None') {
    core(ink, hX - radius - 2, torsoY - 2, radius * 2 + 4, 6);
    core(shell, hX - radius - 1, torsoY - 1, radius * 2 + 2, 4);
    core(trim, hX - 3, torsoY, 6, 1);
    core(ink, hX - radius - 3, torsoY + 3, 5, 9);
    core(shell, hX - radius - 2, torsoY + 4, 3, 7);
    core(trim, hX - radius - 1, torsoY + 5, 1, 4);
    if (s.helmet === 'Falcon')
      for (let k = 0; k < 6; k++) core(k === 5 ? trim : shell, hX - radius - k, torsoY - k, 4, 3);
    if (s.helmet === 'Crown') for (const offset of [-5, 0, 5]) core(trim, hX + offset, torsoY - 5, 2, 5);
    if (s.helmet === 'Visor') {
      core(ink, hX - 3, torsoY + 7, radius + 5, 5);
      core(trim, hX - 2, torsoY + 8, radius + 3, 2);
    }
  }
  if (s.armour !== 'None') {
    core(ink, hX - radius, chest, radius * 2, 9);
    core(shell, hX - radius + 1, chest + 1, radius * 2 - 2, 6);
    core(white, hX - radius + 2, chest + 1, radius, 1);
    core(ink, hX - 1, chest + 2, 5, 5);
    core(trim, hX, chest + 3, 3, 3);
    if (s.armour === 'Wing')
      for (let k = 0; k < 8; k++) core(k % 3 ? shell : trim, hX - radius - 3 - k, chest + 3 - k, 4, 7);
    if (s.armour === 'Guard') for (const side of [-1, 1]) core(shell, hX + side * radius - 2, chest - 2, 6, 7);
  }
  if (attacking) {
    // A bent arm in the reference may end before the estimated wrist. Join
    // the shoulder to the grip underneath the rotated sleeve.
    const ax = torsoX + g.right - 2,
      ay = chest + 3;
    const steps = Math.max(1, Math.abs(handX - ax), Math.abs(handY - ay));
    for (const [radius, colour] of [
      [2, ink],
      [1, steel],
    ]) {
      for (let t = 0; t <= steps; t++) {
        box(
          ctx,
          colour,
          ax + ((handX - ax) * t) / steps - radius,
          ay + ((handY - ay) * t) / steps - radius,
          2 * radius + 1,
          2 * radius + 1,
        );
      }
    }
  }
  joint('arm', armX, shoulder, turn, lean + reach, lift);
  if (firing && s.weapon !== 'Bare') {
    core(ink, handX - 6, handY - 4, 13, 9);
    core(shell, handX - 5, handY - 3, 9, 7);
    core(trim, handX + 4, handY - 2, 2, 5);
    core(white, handX - 3, handY - 2, 5, 1);
    if (s.weapon === 'Rail') {
      core(trim, handX + 3, handY - 3, 10, 2);
      core(trim, handX + 3, handY + 2, 10, 2);
    }
    if (i === 1 || i === 2) {
      const muzzle = handX + (s.weapon === 'Rail' ? 12 : 6);
      box(fx, trim, muzzle, handY - 1, i === 1 ? 8 : 4, 3);
      box(fx, white, muzzle + 1, handY - 3, 2, 7);
    }
  }
  if (swinging && s.weapon !== 'Bare') {
    const theta = [-1.95, -0.77, 0.05, 0.88][i];
    for (let k = 0; k < 16; k++) {
      const u = handX + k * Math.cos(theta),
        v = handY + k * Math.sin(theta);
      core(k < 3 ? ink : trim, u - 1, v - 1, 3, 3);
      if (k > 3) box(fx, white, u, v, 1, 1);
    }
    if (i === 2) for (let k = 0; k < 24; k++) box(fx, trim, handX + 12 - k, handY + 1 - Math.round((k * k) / 60), 2, 2);
  }
  if (state === 'CHARACTER_MOVE') for (let k = 0; k < 3; k++) box(fx, trim, x - 6 + k, chest + 2 + k * 4, 4 + k, 1);
  const point = battleStates[state].point;
  if (point)
    points.set(point, { x: handX + (firing && s.weapon !== 'Bare' ? (s.weapon === 'Rail' ? 12 : 6) : 0), y: handY });
  return redraw({ ...base, cels: sheets.map(pixels) }, kitLayers);
}

export function atlas(states, slot, layers, palette = []) {
  const packed = packFrames(states);
  const c = canvas(packed.width, packed.height);
  for (const p of packed.sprites) c.getContext('2d').putImageData(new ImageData(p.pixels, p.w, p.h), p.x, p.y);
  const asset = { name: slot + '.png', data: c.toDataURL() };
  if (layers) asset.studio = encodeLayers(states, layers, palette);
  return { asset, animation: packed.animation };
}

export function frameCanvas(pose) {
  return stamp(canvas(pose.w, pose.h), pose.pixels);
}

function portraits(project, states) {
  const idle = states.get('CHARACTER_IDLE')[0];
  const bounds = poseBounds(idle);
  const image = frameCanvas(idle);
  const preview = canvas(80, 80);
  const size = Math.min(2, 74 / Math.max(bounds.w, bounds.h));
  preview
    .getContext('2d')
    .drawImage(
      image,
      bounds.x,
      bounds.y,
      bounds.w,
      bounds.h,
      Math.round(40 - (bounds.w * size) / 2),
      Math.round(40 - (bounds.h * size) / 2),
      Math.round(bounds.w * size),
      Math.round(bounds.h * size),
    );
  project.assets.preview = { name: 'preview.png', data: preview.toDataURL() };
  const mug = new Map();
  for (const name of mugStates) {
    mug.set(
      name,
      [0, 1].map((i) => {
        const c = canvas(40, 48);
        const ctx = c.getContext('2d');
        const rise = name === 'TALK' ? i * 2 : i;
        ctx.drawImage(image, idle.originx - 14, bounds.y, 28, 33, 0, -rise, 40, 48);
        if (name === 'TALK' && i) box(ctx, ink, 22, Math.round((idle.h - 19) * 0.43) + 4, 4, 2);
        return {
          w: 40,
          h: 48,
          originx: 0,
          originy: 0,
          ticks: name === 'TALK' ? 6 : 24,
          points: new Map(),
          pixels: pixels(c),
        };
      }),
    );
  }
  const walk = new Map();
  for (const name of overworldStates) {
    const standing = name.startsWith('IDLE');
    const clips = states.get(standing ? 'CHARACTER_IDLE' : 'CHARACTER_MOVE');
    walk.set(
      name,
      clips.map((pose) => {
        const c = canvas(48, 46);
        const half = Math.max(32, Math.ceil((pose.originy + 4) * 0.54), Math.ceil((pose.w - 62) / 2) + 10);
        c.getContext('2d').drawImage(
          frameCanvas(pose),
          pose.originx - half,
          pose.originy - Math.floor(half * 1.75),
          half * 2,
          Math.round(half * 1.875),
          0,
          0,
          48,
          45,
        );
        return {
          w: 48,
          h: 46,
          originx: 24,
          originy: 42,
          flipX: name.endsWith('L'),
          ticks: standing ? pose.ticks : name.startsWith('RUN') ? 4 : 8,
          points: new Map(),
          pixels: pixels(c),
        };
      }),
    );
  }
  for (const [slot, clips] of [
    ['overworld', walk],
    ['mug', mug],
  ]) {
    const { asset, animation } = atlas(clips, slot);
    project.assets[slot] = asset;
    project.animations[slot] = animation;
  }
}

export function createNavi(source, settings, key, name, element, attack, count) {
  const project = newProject('player', key);
  project.id =
    'studio.player.' +
    (name
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 30) || 'navi') +
    '-' +
    key.slice(0, 8);
  project.name = name;
  project.height = source.height;
  project.element = element;
  project.description = 'A custom Navi with a ' + attack + ' charged move.';
  project.moves.normal = { ...newMove('shot'), frame: 2, power: 10 };
  project.moves.charged = { ...newMove(attack), frame: 2, power: 40 };
  project.moves.special = { ...newMove('wide'), frame: 3, power: 25 };
  const states = new Map();
  const choices = elements.slice(1).filter((e) => e !== element);
  for (let row = 0; row <= count; row++) {
    let form, colour;
    if (row) {
      form = row <= 5 ? newForm() : newBattleForm(['health', 'timer', 'special'][row - 6]);
      form.element = choices[row - 1];
      form.name = form.element[0].toUpperCase() + form.element.slice(1) + ' Shift';
      form.moves.charged = { ...newMove(row % 2 ? 'blast' : 'wide'), frame: 2, power: 40 + row * 5 };
      colour = elementColours[elements.indexOf(form.element)];
      (row <= 5 ? project.forms : project.battleForms).push(form);
    }
    const rig = rigDrawing(source, settings, colour);
    for (const [state, durations] of Object.entries(timings)) {
      const id = form ? 'SHIFT_' + row + '_' + state : state;
      if (form) form.states[state] = id;
      states.set(
        id,
        durations.map((_, i) => poseFor(rig, state, i)),
      );
    }
  }
  const { asset, animation } = atlas(states, 'battle', kitLayers);
  project.assets.battle = asset;
  project.animations.battle = animation;
  portraits(project, states);
  return project;
}
