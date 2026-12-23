import { element } from './ui.js';

export function bitmap({ w, h, pixels }) {
  const canvas = element('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').putImageData(new ImageData(pixels, w, h), 0, 0);
  return canvas;
}

// Play frames lined up on their anchors at a whole-number zoom.
export function framePainter(canvas, { size = 200, onFrame } = {}) {
  let frames = [], images = [], box, zoom = 1, index = 0, timer, playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const anchorOf = pose => [pose.flipX ? pose.w - 1 - pose.originx : pose.originx, pose.flipY ? pose.h - 1 - pose.originy : pose.originy];
  function draw() {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const pose = frames[index];
    if (!pose) return;
    ctx.imageSmoothingEnabled = false;
    if (!pose.blank) {
      const [x, y] = anchorOf(pose);
      ctx.save();
      ctx.scale(zoom, zoom);
      ctx.translate(-box.left - x + (pose.flipX ? pose.w : 0), -box.top - y + (pose.flipY ? pose.h : 0));
      ctx.scale(pose.flipX ? -1 : 1, pose.flipY ? -1 : 1);
      ctx.drawImage(images[index], 0, 0);
      ctx.restore();
    }
    onFrame?.(index, { ctx, zoom, box });
  }
  function next() {
    clearTimeout(timer);
    if (!canvas.isConnected || !playing || frames.length < 2) return;
    timer = setTimeout(() => { index = (index + 1) % frames.length; draw(); next(); }, Math.max(50, (frames[index]?.ticks || 6) * 1000 / 60));
  }
  return {
    show(list) {
      frames = list;
      const made = new Map();
      images = list.map(pose => {
        if (!made.has(pose.pixels)) made.set(pose.pixels, bitmap(pose));
        return made.get(pose.pixels);
      });
      box = list.reduce((b, pose) => {
        const [x, y] = anchorOf(pose);
        return { left: Math.min(b.left, -x), top: Math.min(b.top, -y), right: Math.max(b.right, pose.w - x), bottom: Math.max(b.bottom, pose.h - y) };
      }, { left: 0, top: 0, right: 1, bottom: 1 });
      const w = box.right - box.left, h = box.bottom - box.top;
      zoom = Math.max(1, Math.min(5, Math.floor(size / Math.max(w, h))));
      canvas.width = w * zoom;
      canvas.height = h * zoom;
      index = Math.min(index, Math.max(0, list.length - 1));
      draw();
      next();
    },
    go(i) { index = Math.max(0, Math.min(frames.length - 1, i)); draw(); next(); },
    play(on) { playing = on; next(); },
    get playing() { return playing; },
    get index() { return index; },
    get zoom() { return zoom; },
    redraw: draw,
    stop() { clearTimeout(timer); playing = false; },
  };
}
