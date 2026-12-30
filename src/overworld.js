import { overworldStates } from './animation.js';
import { colorHex, rgba } from './sprite-frames.js';
import { newLayer, redraw } from './sprite-layers.js';
import { poseBounds } from './smart-sheet.js';

export const directions = ['D', 'DR', 'R', 'UR', 'U', 'UL', 'L', 'DL'];
export const walkerLayers = [newLayer('Suit and boots'), newLayer('Head')];
const ink = [18, 20, 43, 255],
  white = [233, 253, 255, 255];
const shade = (colour, amount) =>
  colour.map((c, i) => (i === 3 ? 255 : Math.round(amount < 1 ? c * amount : c + (255 - c) * (amount - 1))));
const clamp = (x, low, high) => Math.max(low, Math.min(x, high));
const round = Math.round;

// Sample a small set of midtones. Group near-identical shades from scaled art.
function dominant(pose, box, fallback) {
  const bins = new Map();
  for (let y = box.y; y < box.y + box.h; y++) {
    for (let x = box.x; x < box.x + box.w; x++) {
      const offset = (y * pose.w + x) * 4;
      const [r, g, b, a] = pose.pixels.subarray(offset, offset + 4);
      const max = Math.max(r, g, b),
        min = Math.min(r, g, b);
      if (a < 96 || max < 62 || min > 225) continue;
      const id = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
      if (!bins.has(id)) bins.set(id, { colour: colorHex([r, g, b]), weight: 0 });
      bins.get(id).weight += 1 + (max - min) / 70;
    }
  }
  return [...bins.values()].sort((a, b) => b.weight - a.weight)[0]?.colour ?? fallback;
}

export function walkerSource(pose, chin = 43) {
  const box = poseBounds(pose);
  if (!box || box.area < 8) throw new Error('Choose a visible standing pose with a head and feet.');
  const h = clamp(round((box.h * chin) / 100), 1, box.h);
  const top = (box.y + h) * pose.w * 4;
  const head = poseBounds({ ...pose, h: box.y + h, pixels: pose.pixels.subarray(0, top) });
  // Do not widen the head to include a disconnected weapon or stray specks.
  if (head.w > head.h * 1.6) {
    const centre = head.x + head.w / 2;
    head.w = Math.ceil(head.h * 1.6);
    head.x = round(centre - head.w / 2);
  }
  const shell = dominant(pose, head, '#5867cf');
  const suit = dominant(pose, { ...box, y: box.y + h, h: box.h - h }, '#36528b');
  const headPercent = clamp(round((100 * h) / box.h), 24, 48);
  return { pose, box, head, headPercent, shell, suit, light: '#70f7e1' };
}

// Each row of the head wraps around an elliptical cross-section. Rotate its
// surface normal back into character space to choose face texture or rear armour.
function turnHead(src, sin, cos, height, visor, profile) {
  const { pose, head } = src;
  const shell = rgba(src.shell),
    light = rgba(src.light);
  const dark = shade(shell, 0.59),
    bright = shade(shell, 1.34);
  // Reserve the outer pixel on both sides for the outline. A side view
  // includes the depth of the helmet, which should narrow when facing us.
  const aspect = head.w / head.h;
  const breadth = profile ? Math.min(aspect, 1.04) : aspect;
  const ratio = profile ? breadth + (aspect - breadth) * sin * sin : aspect * (1 - 0.18 * Math.abs(sin));
  const width = clamp(round(((height + 2) * ratio - 3) / 2), 2, 12);
  const dots = [];
  const sample = (u, v) => {
    const sx = head.x + clamp(Math.floor((u + 1) * 0.5 * head.w), 0, head.w - 1);
    const sy = head.y + Math.floor(v * head.h);
    const offset = (sy * pose.w + sx) * 4;
    if (pose.pixels[offset + 3] >= 54) return [...pose.pixels.subarray(offset, offset + 3), 255];
  };
  // Reserve more surface for the eyes at tiny resolutions. Only the near
  // hemisphere carries facial pixels. The back is always opaque armour.
  const yaw = Math.atan2(sin, cos) * 0.73;
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    const contour = Math.sqrt(1 - Math.abs(2 * v - 1) ** 3);
    for (let x = -width; x <= width; x++) {
      const u = x / (width + 0.5);
      const depth = Math.sqrt(1 - u * u);
      const side = u * cos - depth * sin,
        front = depth * cos + u * sin;
      // A profile already contains the side silhouette. Mirror it for the
      // opposite direction and bring the leading half forward on turns.
      if (profile && cos > -0.1) {
        if (cos > 0.1 && Math.abs(u) > contour) continue;
        const along = u * Math.sign(sin);
        const facing = cos === 1 ? 0.8 - 1.1 * Math.abs(u) : cos > 0.1 ? 0.88 - Math.abs(along - 0.58) * 1.12 : along;
        const pixel = sample(facing * profile, v);
        if (pixel) dots.push([x, y, pixel]);
        if (pixel || cos < 0.1) continue;
      }
      const local = Math.asin(u) - yaw;
      const face = !profile && !visor && cos > -0.1 && Math.abs(local) < 1.54 && sample(Math.sin(local), v);
      if (face && (cos === 1 || Math.abs(u) < contour + 0.09)) {
        dots.push([x, y, face]);
        continue;
      }
      if (Math.abs(u) > contour || (!profile && !visor && cos === 1)) continue;
      let colour = v > 0.78 || u > 0.65 ? dark : v < 0.23 && u < 0.5 ? bright : shell;
      if (front < -0.4 && v > 0.38 && v < 0.7 && Math.abs(side) < 0.4) {
        colour = v < 0.5 ? ink : v < 0.59 ? light : dark;
      }
      if (visor && front > 0.38 && v > 0.39 && v < 0.76) {
        colour = v < 0.48 || v > 0.67 ? ink : Math.abs(side) < 0.16 ? dark : light;
      }
      dots.push([x, y, colour]);
    }
  }
  // Keep outer hair / helmet decorations attached to their respective sides.
  // A side-on view hides the far decoration behind the head.
  if (!visor && cos !== 1 && (!profile || cos < -0.1)) {
    for (const sign of [-1, 1]) {
      if (sign * sin > 0.1) continue;
      for (let i = 0; i < 4; i++)
        for (let y = 2; y < height - 1; y++) {
          const colour = sample(sign * (0.95 - i * 0.09), (y + 0.5) / height);
          if (!colour || (Math.abs(cos) > 0.1 && Math.abs(sin) > 0.1 && y < height * 0.25)) continue;
          const x = sign * (width + 1 - i) * cos - sin * (width * 0.65 + 1 - i);
          dots.push([round(x), y, colour]);
        }
    }
  }
  return dots;
}

// Pixel primitives in depth order, with a one-pixel silhouette at joins.
function painter(pixels, w, h) {
  function dot(x, y, colour) {
    x = round(x);
    y = round(y);
    if (x >= 0 && y >= 0 && x < w && y < h) pixels.set(colour, (y * w + x) * 4);
  }
  function disk(x, y, rx, ry, colour) {
    for (let j = -ry; j <= ry; j++)
      for (let i = -rx; i <= rx; i++) {
        if ((i / (rx + 0.4)) ** 2 + (j / (ry + 0.4)) ** 2 <= 1) dot(x + i, y + j, colour);
      }
  }
  function link(a, b, radius, colour) {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
    for (const [r, fill] of [
      [radius, ink],
      [radius - 1, colour],
    ]) {
      for (let i = 0; i <= n; i++) disk(a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n, r, r, fill);
    }
  }
  return { dot, disk, link };
}

function view(src, direction, { size, visor, facing, headPercent }) {
  const angle = (directions.indexOf(direction) * Math.PI) / 4;
  const sin = Math.sin(angle),
    cos = Math.cos(angle);
  // Head size includes the outline. Keep the crown and feet fixed,
  // and distribute the remaining height between torso and legs.
  const headHeight = Math.max(6, round((size * clamp(headPercent, 24, 48)) / 100) - 2);
  const profile = !visor && (facing === 'right' ? 1 : facing === 'left' ? -1 : 0);
  const texture = turnHead(src, sin, cos, headHeight, visor, profile);
  const shell = rgba(src.shell),
    suit = rgba(src.suit),
    light = rgba(src.light);
  const shadow = shade(suit, 0.58),
    rim = shade(shell, 1.36);
  // Body axes rotate together. Depth projects slightly down towards the camera.
  const project = (side, forward, up) => ({
    x: 22 + side * cos + forward * sin,
    y: 40 - up + 0.32 * (forward * cos - side * sin),
    depth: forward * cos - side * sin,
  });
  return (action, i) => {
    const idle = action === 'IDLE',
      run = action === 'RUN';
    const phase = (i * Math.PI) / 4;
    const stride = idle ? 0 : run ? 6 : 4;
    const bob = idle ? i : round(Math.abs(Math.sin(phase)) * (run ? 2 : 1));
    const lean = run ? 3 : idle ? 0 : 1;
    const chest = size - headHeight - 2 + bob;
    const hips = round(chest * 0.56);
    const armLength = round(chest * 0.43);
    const w = 45,
      h = 46,
      cels = [0, 1].map(() => new Uint8ClampedArray(w * h * 4));
    const body = painter(cels[0], w, h);
    const legs = [],
      arms = [];
    for (const sign of [-1, 1]) {
      // Keep the planted foot moving back at a steady rate. Lift the other
      // foot as it swings forward, then exchange roles at half a cycle.
      const step = (i + (sign > 0 ? 0 : 4)) % 8;
      const reach = idle ? sign * size * 0.08 : stride * (step <= 4 ? 1 - step / 2 : -Math.cos((step * Math.PI) / 4));
      const lift = idle ? 0 : Math.max(0, -sign * Math.sin(phase)) * (run ? 4 : 2);
      const hip = project(sign * 2, 0, hips);
      const stance = idle ? 4 : 3;
      const foot = project(sign * stance, reach, 2 + lift);
      const toe = project(sign * stance, reach + 2, 2 + lift);
      const knee = project(sign * 3, reach * 0.55 + lift * 0.7, hips * 0.55 + lift * 0.5);
      legs.push({
        depth: foot.depth,
        draw() {
          body.link(hip, knee, 2, shadow);
          body.link(knee, foot, 2, suit);
          body.link(foot, toe, 2, shell);
          body.disk(toe.x, toe.y, 2, 1, shell);
          body.dot(toe.x, toe.y - 1, rim);
          body.dot(knee.x, knee.y, light);
        },
      });
      const shoulder = project(sign * 5, lean, chest - 1);
      const hand = project(sign * 6, lean - reach * 0.85, chest - armLength + Math.abs(reach) * 0.45);
      arms.push({
        depth: shoulder.depth,
        draw() {
          body.link(shoulder, hand, 2, shadow);
          body.disk(shoulder.x, shoulder.y, 3, 3, ink);
          body.disk(shoulder.x, shoulder.y, 2, 2, shell);
          body.disk(shoulder.x, shoulder.y - 1, 1, 0, rim);
          body.disk(hand.x, hand.y, 2, 2, ink);
          body.disk(hand.x, hand.y, 1, 1, suit);
          body.dot(hand.x, hand.y - 1, light);
        },
      });
    }
    legs.sort((a, b) => a.depth - b.depth).forEach((part) => part.draw());
    arms.filter((arm) => arm.depth < -0.1).forEach((arm) => arm.draw());
    body.link(project(0, 0, hips), project(0, lean, chest), 3, suit);
    body.link(project(0, lean * 0.6, chest - 4), project(0, lean, chest - 1), 4, suit);
    const badge = project(0, lean + (cos > 0 ? 3 : -3), chest - round(armLength * 0.36));
    if (Math.abs(cos) > 0.1) {
      body.disk(badge.x, badge.y, 2, 2, ink);
      body.disk(badge.x, badge.y, cos > 0 ? 1 : 0, 1, light);
      body.dot(badge.x, badge.y - 1, white);
    }
    arms.filter((arm) => arm.depth >= -0.1).forEach((arm) => arm.draw());
    const head = painter(cels[1], w, h);
    const anchor = project(0, lean, chest + headHeight);
    for (const [x, y] of texture) head.disk(anchor.x + x, anchor.y + y, 1, 1, ink);
    for (const [x, y, c] of texture) head.dot(anchor.x + x, anchor.y + y, c);
    if (Math.abs(sin) > 0.1 && (!profile || cos < -0.1)) {
      const radius = clamp(round(headHeight * 0.19), 1, 3);
      const offset = round(headHeight * (Math.abs(cos) > 0.1 ? 0.29 : 0.12));
      const x = anchor.x - Math.sign(sin) * offset;
      const y = anchor.y + round(headHeight * 0.65);
      head.disk(x, y, radius, radius, ink);
      head.disk(x, y, radius - 1, radius - 1, shade(shell, 0.62));
      head.disk(x, y, Math.max(0, radius - 2), Math.max(0, radius - 2), light);
      if (radius > 1) head.dot(x, y - 1, white);
    }
    return redraw(
      { w, h, originx: 22, originy: 42, ticks: idle ? 24 : run ? 3 : 5, points: new Map(), cels },
      walkerLayers,
    );
  };
}

export function generateWalker(src, { size = 34, visor = false, facing = 'front', headPercent = src.headPercent } = {}) {
  const views = new Map(directions.map((dir) => [dir, view(src, dir, { size, visor, facing, headPercent })]));
  return new Map(
    overworldStates.map((name) => {
      const [action, dir] = name.split('_');
      return [name, Array.from({ length: action === 'IDLE' ? 2 : 8 }, (_, i) => views.get(dir)(action, i))];
    }),
  );
}
