import { pack } from './recolour.js';

// The flat dark colour of the shadow under the feet, or -1 without one.
export function groundShade(pose) {
  const counts = new Map();
  let total = 0;
  const from = Math.max(0, Math.round(pose.originy - pose.h * .12));
  for (let i = from * pose.w; i < pose.w * pose.h; i++) {
    const p = i * 4;
    if (pose.pixels[p + 3] < 32) continue;
    total++;
    if (pose.pixels[p] + pose.pixels[p + 1] + pose.pixels[p + 2] > 90) continue;
    const value = pack([pose.pixels[p], pose.pixels[p + 1], pose.pixels[p + 2]]);
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const [most] = [...counts].sort((a, b) => b[1] - a[1]);
  return most && most[1] > total * .3 ? most[0] : -1;
}
