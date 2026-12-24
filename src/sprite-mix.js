// Turn a short list of choices into finished artwork. Every choice is applied
// to the original parts, so any of them can be changed or undone later.
import { findHead, headSpots, neckAt, swapHead } from './head-swap.js';
import { applyPose, areaFrom, areaWhere, sourcePose } from './pose-edit.js';
import { countColours, fromLch, groupColours, pack, recolourSheet, toLch, unpack } from './recolour.js';
import { groundShade } from './ground.js';
import { hasInk, reusePose } from './sprite-frames.js';
import { newLayer, redraw, redrawSheet } from './sprite-layers.js';
import { addLayer, applyPreset, findPreset, movePart, placePart } from './sprite-parts.js';

export const freshMix = base => ({
  base, cape: true, head: null, headX: 0, headY: 0, neck: 0,
  extra: null, extraX: 0, extraY: 0, extraFront: false,
  colours: { body: new Map(), head: new Map(), extra: new Map() },
  hue: 0, vivid: 0, light: 0, keepSkin: true,
  poses: {}, outline: null, outlineColour: '#ffffff', speed: 1,
});

const characters = new WeakMap();
export function characterFrom(sheet, slot) {
  if (!characters.has(sheet)) characters.set(sheet, new Map());
  const known = characters.get(sheet);
  if (!known.has(slot)) {
    const preset = findPreset(sheet, slot === 'enemy' ? 'battle' : slot);
    let made = null;
    if (preset) {
      made = { sheet, block: preset.block, name: sheet.name, ...applyPreset(preset, sheet, { states: new Map(), layers: [newLayer('Base')] }, sheet.name) };
      made.heads = new Map();
      // Every pose helps to find the head, even when only one is used.
      made.poses = made.states;
      if (slot === 'enemy') made.states = new Map([['CHARACTER_IDLE', made.states.get('CHARACTER_IDLE')]]);
      const idle = standing(made.states, slot === 'overworld' ? 'IDLE_D' : 'CHARACTER_IDLE');
      made.head = headIn(made, idle.name, 0);
      // An overlay that isn't the head is a cape or similar.
      made.cape = made.layers.length > 1 && made.head?.layer !== 1;
      made.idle = idle.pose;
    }
    known.set(slot, made);
  }
  return known.get(slot);
}

export function idleFor(name, formStates) {
  const form = formStates?.get(name)?.form;
  if (form) return [...formStates].find(([, item]) => item.form === form && item.base === 'CHARACTER_IDLE')?.[0] ?? 'CHARACTER_IDLE';
  const [move, way] = name.split('_');
  return ['IDLE', 'WALK', 'RUN'].includes(move) && way ? 'IDLE_' + way : 'CHARACTER_IDLE';
}
function standing(states, name) {
  const pose = states.get(name)?.find(p => !p.blank && hasInk(p));
  return { name, pose };
}

// Compare poses that face the same way when looking for the head.
function headIn(source, idleName, neck, formStates) {
  const id = idleName + ',' + neck;
  if (!source.heads.has(id)) {
    const { pose } = standing(source.poses, idleName);
    const group = new Map([...source.poses].filter(([name]) => idleFor(name, formStates) === idleName));
    source.heads.set(id, pose ? findHead(group, pose, neck) : null);
  }
  return source.heads.get(id);
}

export const rims = ['Outline', 'Glow'], headName = 'Head from ';
const attachments = ['BUSTER', 'BLADE', 'SHIELD'];

// The artwork before colours, outline and speed.
export function mixParts(mix, artwork, slot, formStates) {
  const notes = [];
  const character = mix.base && characterFrom(mix.base, slot);
  let { states, layers } = artwork;
  const roles = new Map();
  let touched;
  if (character) {
    touched = new Set(character.states.keys());
    if (layers.length > 1) notes.push('Other animations keep their look but become one layer.');
    layers = character.layers.map(l => ({ ...l }));
    states = new Map([...states].map(([name, frames]) => [name, frames.map(pose => ({ ...pose, cels: layers.map((_, i) => i ? null : pose.pixels) }))]));
    for (const [name, frames] of character.states) states.set(name, frames);
    states = chosenPoses(mix, states, character, formStates);
    if (character.cape && !mix.cape) {
      ({ states, layers } = removeLayer(states, layers, 1));
      // Some poses are drawn almost entirely as cape. Stand still in those.
      const { pose: idle } = standing(states, idleFor([...touched][0]));
      const size = inkIn(idle);
      for (const name of touched) states.set(name, states.get(name).map(pose => inkIn(pose) < size * .65 ? reusePose(idle, pose) : pose));
    }
  } else {
    touched = new Set([...states.keys()].filter(name => !attachments.includes(formStates?.get(name)?.base ?? name)));
    states = chosenPoses(mix, new Map(states), null, formStates);
  }
  // Layers from an earlier mix keep their part.
  for (const { name } of artwork.layers) if (!character && mix.outline !== 'keep' && rims.includes(name)) ({ states, layers } = removeLayer(states, layers, layers.findIndex(l => l.name === name)));
  for (const layer of layers) roles.set(layer, rims.includes(layer.name) ? 'rim' : layer.name.startsWith(headName) ? 'head' : / (cape|overlay)$/.test(layer.name) ? 'extra' : 'body');
  if (character && layers.length > 1) roles.set(layers[1], character.cape ? 'extra' : 'head');
  const own = character ?? { poses: artwork.states, heads: artwork.heads ??= new Map() };
  const groups = new Map();
  for (const name of touched) {
    const idle = idleFor(name, formStates);
    groups.set(idle, [...(groups.get(idle) ?? []), name]);
  }

  if (mix.extra) {
    const from = characterFrom(mix.extra, slot);
    let index;
    ({ states, layers, index } = addLayer(states, layers, from.name + ' cape', !mix.extraFront));
    roles.set(layers[index], 'extra');
    for (const [idle, names] of groups) {
      const donorIdle = from.states.has(idle) ? idle : 'CHARACTER_IDLE';
      const mine = headIn(own, idle, 0, formStates), theirs = headIn(from, donorIdle, 0);
      for (const name of names) {
        const frames = states.get(name);
        if (!frames.some(p => !p.blank && hasInk(p))) continue;
        const base = formStates?.get(name)?.base ?? name;
        const still = from.poses.get(donorIdle);
        const poses = base === 'CHARACTER_HIT' ? still : from.poses.get(base) ?? still;
        const rest = mine && neckAt(mine, mine.idle);
        states.set(name, frames.map((pose, i) => {
          if (pose.blank || !hasInk(pose)) return pose;
          const found = mine && neckAt(mine, pose);
          // The streaks of a warp have no neck to hang a cape from.
          if (mine && !found && base.endsWith('MOVE')) return pose;
          const a = found || rest;
          let other = poses[i % poses.length], b = theirs && neckAt(theirs, other);
          if (theirs && (!b || b.flip)) { [other] = still; b = neckAt(theirs, other); }
          const flip = Boolean(a?.flip) !== (pose.flipX !== other.flipX);
          const part = hanging(other, flip, a && b ? { x: a.x - (flip ? -b.x : b.x), y: a.y - b.y } : { x: 0, y: 0 }, mix);
          return part ? placePart(pose, layers, index, part) : pose;
        }));
      }
    }
  }

  if (mix.head) {
    const from = characterFrom(mix.head, slot);
    let index;
    ({ states, layers, index } = addLayer(states, layers, headName + from.name));
    roles.set(layers[index], 'head');
    let found = false;
    const reused = [];
    for (const [idle, names] of groups) {
      const donor = headIn(from, from.states.has(idle) ? idle : 'CHARACTER_IDLE', 0);
      const mine = headIn(own, idle, mix.neck, formStates);
      if (!donor || !mine) continue;
      found = true;
      const group = new Map(names.map(name => [name, states.get(name)]));
      // An extra behind the body moves the other layers up by one.
      const layer = mine.layer > 0 ? mine.layer + (mix.extra && !mix.extraFront ? 1 : 0) : -1;
      const made = swapHead(group, layers, index, { ...mine, layer }, donor, { idle: standing(states, idle).pose, x: mix.headX, y: mix.headY });
      for (const [name, frames] of made.states) states.set(name, frames);
      reused.push(...made.reused);
    }
    if (!found) throw new Error('No head was found on this sprite. Choose another character, or place the head by hand.');
    if (reused.length) notes.push('The head is hidden or turned in ' + reused.length + (reused.length === 1 ? ' animation' : ' animations') + ', so the standing pose is used there.');
    // A head that came with the character is now empty.
    for (let i = layers.length - 2; i > 0; i--) {
      if (roles.get(layers[i]) === 'head' && ![...states.values()].flat().some(p => p.cels[i]?.some((v, n) => n % 4 === 3 && v))) ({ states, layers } = removeLayer(states, layers, i));
    }
  }
  const kinds = layers.map(layer => roles.get(layer));
  const counts = {};
  const groupsOf = {};
  for (const kind of ['body', 'head', 'extra']) {
    counts[kind] = countColours(states, (name, i) => touched.has(name) && kinds[i] === kind);
    groupsOf[kind] = groupColours(counts[kind]);
  }
  // The head in a pose, whether it was swapped or came with the body.
  const headArea = (name, pose) => {
    const mine = !mix.head && headIn(own, idleFor(name, formStates), mix.neck, formStates);
    const area = areaFrom(mine ? headSpots(mine, pose) : []);
    kinds.forEach((kind, i) => { if (kind === 'head' && pose.cels[i]) for (const id of areaWhere({ ...pose, pixels: pose.cels[i] })) area.add(id); });
    return area;
  };
  return { states, layers, kinds, touched, notes, counts, groups: groupsOf, headArea };
}

function chosenPoses(mix, states, character, formStates) {
  const original = new Map(states);
  for (const [name, entries] of Object.entries(mix.poses)) {
    if (states.has(name)) states.set(name, entries.map(entry => sourcePose(entry, original, character, name, formStates?.get(name)?.base ?? name)));
  }
  return states;
}

// Move, bend and hold the chosen poses. This comes after heads and capes, so
// everything the character wears moves with it.
const made = new WeakMap();
export function posed(mix, parts) {
  const names = Object.keys(mix.poses).filter(name => parts.touched.has(name));
  if (!names.length) return parts;
  const states = new Map(parts.states);
  for (const name of names) {
    states.set(name, parts.states.get(name).map((pose, i) => {
      const entry = mix.poses[name][i];
      // Only the pose being dragged needs work.
      let done = made.get(entry);
      if (done?.pose !== pose) made.set(entry, done = { pose, result: applyPose(pose, parts.layers, entry).pose });
      return entry.ticks === null ? done.result : { ...done.result, ticks: entry.ticks };
    }));
  }
  return { ...parts, states };
}

// How much is drawn, leaving out the ground shadow.
function inkIn(pose) {
  const shade = groundShade(pose);
  let n = 0;
  for (let p = 0; p < pose.pixels.length; p += 4) if (pose.pixels[p + 3] && pack([pose.pixels[p], pose.pixels[p + 1], pose.pixels[p + 2]]) !== shade) n++;
  return n;
}

// A tall character's cape would hang below a shorter one, so trim it at the feet.
function hanging(pose, flip, { x, y }, mix) {
  const cel = pose.cels[1];
  if (!cel) return null;
  const top = y - pose.originy + mix.extraY;
  const h = Math.min(pose.h, 1 - top);
  if (h < 1) return null;
  const part = movePart({ x: -pose.originx, y: 0, w: pose.w, h, pixels: cel.slice(0, pose.w * h * 4) }, { flip });
  return { ...part, x: part.x + x + mix.extraX, y: top };
}

function removeLayer(states, layers, index) {
  const order = layers.map((_, i) => i).filter(i => i !== index);
  const kept = order.map(i => layers[i]);
  return { states: redrawSheet(states, kept, order), layers: kept };
}

// Sliders run from -100 to 100. Black outlines stay black.
function adjust(value, { hue, vivid, light }) {
  const colour = toLch(unpack(value));
  const l = light > 0 ? colour.l + (1 - colour.l) * light / 100 * Math.min(1, colour.l * 1.4) : colour.l * (1 + light / 160);
  return pack(fromLch({ l, c: colour.c * (vivid > 0 ? 1 + vivid / 70 : 1 + vivid / 100), h: (colour.h + hue + 360) % 360 }));
}

// The colour each original shade ends up as.
export function finalColours(mix, parts, kind) {
  const chosen = mix.colours[kind];
  const skin = new Set(mix.keepSkin ? parts.groups[kind].filter(g => g.kind === 'skin').flatMap(g => g.colours.map(c => c.value)) : []);
  const plain = !mix.hue && !mix.vivid && !mix.light;
  const result = new Map();
  for (const value of parts.counts[kind].keys()) {
    const next = chosen.get(value) ?? value;
    const to = plain || skin.has(value) ? next : adjust(next, mix);
    if (to !== value) result.set(value, to);
  }
  return result;
}

export function finishMix(mix, parts) {
  let { states, layers } = parts;
  const { kinds, touched, notes } = parts;
  for (const kind of new Set(kinds.filter(kind => parts.groups[kind]))) {
    const swaps = finalColours(mix, parts, kind);
    if (swaps.size) states = recolourSheet(states, layers, swaps, (name, i) => touched.has(name) && kinds[i] === kind);
  }
  if (mix.outline && mix.outline !== 'keep') {
    let index;
    ({ states, layers, index } = addLayer(states, layers, mix.outline === 'glow' ? 'Glow' : 'Outline', true));
    const cache = new Map();
    const colour = unpack(parseInt(mix.outlineColour.slice(1), 16));
    for (const name of touched) {
      states.set(name, states.get(name).map(pose => {
        if (pose.blank || !hasInk(pose)) return pose;
        const key = pose.pixels;
        if (!cache.has(key)) cache.set(key, rim(pose, colour, mix.outline));
        const { part, originx, originy } = cache.get(key);
        return placePart(pose, layers, index, { ...part, x: part.x + originx - pose.originx, y: part.y + originy - pose.originy });
      }));
    }
  }
  if (mix.speed !== 1) {
    states = new Map([...states].map(([name, frames]) => [name, touched.has(name)
      ? frames.map(pose => ({ ...pose, ticks: Math.max(1, Math.min(600, Math.round(pose.ticks / mix.speed))) })) : frames]));
  }
  return { states, layers, notes };
}

// Draw around the silhouette. Ground shadows are a flat dark shape at the feet
// and don't get an edge of their own.
function rim(pose, colour, style) {
  const pad = style === 'glow' ? 3 : 1;
  const w = pose.w + pad * 2, h = pose.h + pad * 2;
  const solid = new Uint8Array(w * h);
  const shade = groundShade(pose);
  for (let y = 0; y < pose.h; y++) {
    for (let x = 0; x < pose.w; x++) {
      const p = (y * pose.w + x) * 4;
      const value = pack([pose.pixels[p], pose.pixels[p + 1], pose.pixels[p + 2]]);
      if (pose.pixels[p + 3] >= 32 && value !== shade) solid[(y + pad) * w + x + pad] = 1;
    }
  }
  const pixels = new Uint8ClampedArray(w * h * 4);
  let edge = solid;
  for (let ring = 0; ring < pad; ring++) {
    const next = edge.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (edge[i] || !(x && edge[i - 1] || x < w - 1 && edge[i + 1] || y && edge[i - w] || y < h - 1 && edge[i + w])) continue;
        next[i] = 1;
        pixels.set([...colour, style === 'glow' ? [170, 100, 45][ring] : 255], i * 4);
      }
    }
    edge = next;
  }
  return { part: { x: -pose.originx - pad, y: -pose.originy - pad, w, h, pixels }, originx: pose.originx, originy: pose.originy };
}
