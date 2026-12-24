// Recolour pixel art without flattening its shading. Colours are grouped into
// ramps by hue in OKLCH, where equal steps look equal.
import { mapPoses, redrawSheet } from './sprite-layers.js';

const linear = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
const encoded = v => 255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055);

export function toLch([r, g, b]) {
  [r, g, b] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
  const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
  const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s;
  const c = .0259040371 * l + .7827717662 * m - .808675766 * s;
  return { l: .2104542553 * l + .793617785 * m - .0040720468 * s, c: Math.hypot(a, c), h: (Math.atan2(c, a) * 180 / Math.PI + 360) % 360 };
}

function toLinear({ l, c, h }) {
  const a = c * Math.cos(h * Math.PI / 180), b = c * Math.sin(h * Math.PI / 180);
  const L = (l + .3963377774 * a + .2158037573 * b) ** 3;
  const M = (l - .1055613458 * a - .0638541728 * b) ** 3;
  const S = (l - .0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * L - 3.3077115913 * M + .2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - .3413193965 * S, -.0041960863 * L - .7034186147 * M + 1.707614701 * S];
}

// Lower the chroma until the colour fits on screen, keeping hue and lightness.
export function fromLch({ l, c, h }) {
  l = Math.max(0, Math.min(1, l));
  let rgb;
  for (let i = 0; i <= 24; i++) {
    rgb = toLinear({ l, c: c * (1 - i / 24), h });
    if (rgb.every(v => v >= -.0005 && v <= 1.0005)) break;
  }
  return rgb.map(v => Math.round(Math.max(0, Math.min(255, encoded(Math.max(0, Math.min(1, v)))))));
}

export const pack = ([r, g, b]) => r << 16 | g << 8 | b;
export const unpack = value => [value >> 16 & 255, value >> 8 & 255, value & 255];
const turn = (a, b) => ((a - b + 540) % 360) - 180;

// Count every colour in the chosen animations and layers.
export function countColours(states, includes) {
  const counts = new Map();
  const seen = new Set();
  for (const [name, frames] of states) {
    for (const frame of frames) {
      for (const [i, pixels] of frame.cels.entries()) {
        if (!pixels || seen.has(pixels) || !includes(name, i)) continue;
        seen.add(pixels);
        for (let p = 0; p < pixels.length; p += 4) {
          if (!pixels[p + 3]) continue;
          const value = pack([pixels[p], pixels[p + 1], pixels[p + 2]]);
          counts.set(value, (counts.get(value) ?? 0) + 1);
        }
      }
    }
  }
  return counts;
}

const hueNames = [[22, 'Red'], [68, 'Orange'], [112, 'Yellow'], [165, 'Green'], [215, 'Teal'], [285, 'Blue'], [325, 'Purple'], [350, 'Pink'], [361, 'Red']];

const weight = c => Math.sqrt(c.count) * (c.c + .02) * (1 - Math.abs(c.l - .6));
// Cloth and leather can share a hue with bright armour but stay muted.
const vivid = c => c.c / Math.max(.25, c.l);

function finish(colours, kind) {
  const count = colours.reduce((sum, c) => sum + c.count, 0);
  colours.sort((a, b) => a.l - b.l);
  // The colour people would name: common, and not a deep shadow or highlight.
  const base = colours.toSorted((a, b) => weight(b) - weight(a))[0];
  const light = colours.at(-1);
  const skin = kind !== 'grey' && base.h > 25 && base.h < 78 && base.c > .03 && base.c < .125 && light.l > .72;
  const brown = base.h > 35 && base.h < 112 && vivid(base) < .17;
  const name = kind === 'grey' ? 'Black, grey and white' : skin ? 'Skin tones' : brown ? 'Brown' : hueNames.find(([end]) => base.h < end)[1];
  const dark = kind !== 'grey' && base.l < .3;
  return { colours, count, base, name: dark ? 'Dark ' + name.toLowerCase() : name, kind: skin ? 'skin' : kind };
}

export function groupColours(counts) {
  const all = [...counts].map(([value, count]) => ({ value, count, ...toLch(unpack(value)) }));
  const grey = all.filter(c => c.c < .013 || c.l < .2 && c.c < .03);
  const hues = all.filter(c => !grey.includes(c)).sort((a, b) => a.h - b.h);
  const groups = [];
  if (hues.length) {
    // Start after the widest gap, so reds on both sides of zero stay together.
    let start = 0, widest = -1;
    hues.forEach((c, i) => {
      const gap = i ? c.h - hues[i - 1].h : c.h + 360 - hues.at(-1).h;
      if (gap > widest) { widest = gap; start = i; }
    });
    const ring = [...hues.slice(start), ...hues.slice(0, start)];
    // Browns and skin sit between pink-red and yellow. Other hues lose saturation
    // naturally as they get lighter, so leave those ramps whole.
    const splitVivid = run => {
      if (!run.every(c => c.h < 118 || c.h > 345)) { groups.push(finish(run, 'hue')); return; }
      const order = run.filter(c => c.l < .82).sort((a, b) => vivid(a) - vivid(b));
      let at = 0, gap = .035;
      for (let i = 1; i < order.length; i++) {
        const step = vivid(order[i]) - vivid(order[i - 1]);
        if (step > gap) { gap = step; at = i; }
      }
      if (!at || vivid(order.at(-1)) - vivid(order[0]) < .1) { groups.push(finish(run, 'hue')); return; }
      const muted = new Set(order.slice(0, at));
      groups.push(finish([...muted], 'hue'), finish(run.filter(c => !muted.has(c)), 'hue'));
    };
    const split = run => {
      const span = (run.at(-1).h - run[0].h + 360) % 360;
      let at = 0, gap = 0;
      for (let i = 1; i < run.length; i++) {
        const step = (run[i].h - run[i - 1].h + 360) % 360;
        if (step > gap) { gap = step; at = i; }
      }
      if (at && (gap > 20 || span > 62 && gap > 5)) { split(run.slice(0, at)); split(run.slice(at)); } else splitVivid(run);
    };
    split(ring);
  }
  groups.sort((a, b) => b.count - a.count);
  if (grey.length) groups.push(finish(grey, 'grey'));
  return groups;
}

// Move a whole ramp to a new colour. Its base shade lands on the target and the
// other shades keep their order between black and white.
export function shiftGroup({ colours, base }, target, blend = 1) {
  const goal = toLch(target);
  if (blend < 1 && base.l < .3) {
    // A theme tints a dark bodysuit. It shouldn't light it up.
    blend = .1;
    goal.c = Math.min(goal.c, base.c * 1.6 + .02);
  }
  // Highlights lean towards yellow and shadows away from it. Keep that lean
  // when the hue changes, so a cyan glint on blue becomes orange on red.
  const lean = hue => Math.sign(turn(100, hue)) || 1;
  const l = base.l + (goal.l - base.l) * blend;
  return new Map(colours.map(colour => {
    const light = colour.l >= base.l
      ? l + (colour.l - base.l) * (1 - l) / Math.max(.001, 1 - base.l)
      : l * colour.l / Math.max(.001, base.l);
    const chroma = base.c > .03 ? goal.c * Math.min(1.35, colour.c / base.c) : goal.c * Math.min(1, 4 * light * (1 - light));
    let h = goal.h + (base.c > .03 ? lean(base.h) * lean(goal.h) * Math.max(-25, Math.min(25, turn(colour.h, base.h))) : 0);
    // Don't let a highlight pass yellow and turn green, or the reverse.
    if (goal.h <= 100) h = Math.min(100, h); else if (goal.h < 200) h = Math.max(100, h);
    return [colour.value, pack(fromLch({ l: light, c: chroma, h }))];
  }));
}

export const themes = [
  ['Fire', '#e2402f', '#f59a23', '#ffd75e'], ['Aqua', '#2f8fe8', '#58d3ea', '#d5f4ff'],
  ['Elec', '#f2c41d', '#4a4fa8', '#fff3a0'], ['Wood', '#3fa648', '#8a6238', '#c7e36b'],
  ['Shadow', '#6b45b8', '#3b3550', '#e0457b'], ['Rose', '#ec6fa8', '#8f4f9e', '#ffd0de'],
  ['Ice', '#8fd6e8', '#6d8fc9', '#f2fcff'], ['Gold', '#d9a62e', '#7c5525', '#fff0b8'],
];

// The largest group is normally the armour, then the bodysuit, then trim.
export function applyTheme(groups, colours, keepSkin = true) {
  const targets = colours.map(hexRgb);
  const swaps = new Map();
  let position = 0;
  // A big muted cape shouldn't take the armour's colour.
  const rank = g => g.count * (g.base.l < .3 || g.name === 'Brown' ? .4 : 1);
  for (const group of groups.toSorted((a, b) => rank(b) - rank(a))) {
    if (group.kind === 'grey' || group.kind === 'skin' && keepSkin) continue;
    for (const [from, to] of shiftGroup(group, targets[Math.min(position, targets.length - 1)], .45)) swaps.set(from, to);
    position++;
  }
  return swaps;
}

export function hexRgb(hex) {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}

// Use another palette's look. Rank its groups the same way as the sprite's.
export function themeFrom(colours) {
  const groups = groupColours(new Map(colours.filter(Boolean).map(rgb => [pack(rgb), 1]))).filter(g => g.kind === 'hue');
  return groups.slice(0, 3).map(g => '#' + g.base.value.toString(16).padStart(6, '0'));
}

// Palettes from a game list matching shades in the same positions.
export function swapPalette(from, to) {
  const swaps = new Map();
  from.forEach((rgb, i) => {
    if (rgb && to[i] && !swaps.has(pack(rgb))) swaps.set(pack(rgb), pack(to[i]));
  });
  return swaps;
}

export function paletteCoverage(counts, palette) {
  const known = new Set(palette.filter(Boolean).map(pack));
  let hit = 0, total = 0, shades = 0;
  for (const [value, count] of counts) {
    total += count;
    if (known.has(value)) { hit += count; shades++; }
  }
  return { share: total ? hit / total : 0, shades };
}

export function recolourPixels(pixels, swaps) {
  const output = pixels.slice();
  for (let p = 0; p < output.length; p += 4) {
    if (!output[p + 3]) continue;
    const next = swaps.get(output[p] << 16 | output[p + 1] << 8 | output[p + 2]);
    if (next === undefined) continue;
    output[p] = next >> 16;
    output[p + 1] = next >> 8 & 255;
    output[p + 2] = next & 255;
  }
  return output;
}

export function recolourSheet(states, layers, swaps, includes) {
  const cache = new Map();
  const change = pixels => {
    if (!cache.has(pixels)) cache.set(pixels, recolourPixels(pixels, swaps));
    return cache.get(pixels);
  };
  const chosen = new Map();
  for (const [name, frames] of states) {
    if (!layers.some((_, i) => includes(name, i))) continue;
    for (const [key, updated] of mapPoses(new Map([[name, frames]]), pose => ({
      ...pose, cels: pose.cels.map((pixels, i) => pixels && includes(name, i) ? change(pixels) : pixels),
    }))) chosen.set(key, updated);
  }
  return new Map([...states, ...redrawSheet(chosen, layers)]);
}
