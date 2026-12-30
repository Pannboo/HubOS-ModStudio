import { directions } from './overworld.js';
import { bitmap } from './frame-player.js';
import { poseLabel } from './sprite-frames.js';
import { button, element } from './ui.js';

const width = 288,
  height = 176;
const pad = [
  [-1, -1, '↖'],
  [0, -1, '↑'],
  [1, -1, '↗'],
  [-1, 0, '←'],
  [0, 0, '◎'],
  [1, 0, '→'],
  [-1, 1, '↙'],
  [0, 1, '↓'],
  [1, 1, '↘'],
];
const keys = { ArrowLeft: 'a', ArrowRight: 'd', ArrowUp: 'w', ArrowDown: 's', Shift: 'shift' };
const spawn = () => ({ x: 144, y: 102, state: 'IDLE_D', elapsed: 0 });

export function moveWalker(player, dx, dy, running, dt, bounds = {}) {
  const length = Math.hypot(dx, dy);
  const face = length
    ? directions[(Math.round((Math.atan2(dx, dy) * 4) / Math.PI) + 8) % 8]
    : player.state.split('_')[1];
  // One grounded step covers 8 pixels in 20 ticks or 12 pixels in 12 ticks.
  const distance = ((running ? 60 : 24) * dt) / (length || 1);
  const edge = bounds.edge ?? 22;
  const x = Math.max(edge, Math.min(width - edge, player.x + dx * distance));
  const y = Math.max(bounds.top ?? 46, Math.min(height - 19, player.y + dy * distance));
  const state = (x === player.x && y === player.y ? 'IDLE' : running ? 'RUN' : 'WALK') + '_' + face;
  return { x, y, state, elapsed: state === player.state ? player.elapsed + dt * 60 : 0 };
}

export function animationFrame(frames, elapsed) {
  const duration = (f) => Math.max(f.ticks, 1);
  let time = elapsed % frames.reduce((sum, f) => sum + duration(f), 0);
  return frames.find((f) => (time -= duration(f)) < 0) ?? frames[0];
}

// Draw once at game resolution so the grid stays crisp at browser zoom levels.
function plaza() {
  const tile = Object.assign(element('canvas'), { width, height });
  const ctx = tile.getContext('2d');
  function rect(fill, ...bounds) {
    ctx.fillStyle = fill;
    ctx.fillRect(...bounds);
  }
  rect('#0b1632', 0, 0, width, height);
  for (let i = 0; i < 120; i++) rect(i % 3 ? '#2e4377' : '#5773a2', (i * 67) % width, (i * i * 17) % height, 1, 1);
  rect('#152448', 9, 29, 270, 145);
  rect('#26446c', 9, 25, 270, 141);
  rect('#68d6db', 9, 25, 270, 2);
  for (let y = 28; y < 164; y++) {
    for (let x = 11; x < 277; x++) {
      const u = (x + 2 * y) % 48,
        v = (x - 2 * y + 384) % 48;
      const dist = Math.abs(x - 144) + Math.abs(y - 96) * 2;
      const path = Math.abs(x - 144) < 25 || Math.abs(y - 96) < 13;
      const fill = dist < 42 ? '#36758b' : path ? '#375578' : '#304968';
      rect(
        dist >= 42 && dist < 45 ? '#72e4d4' : u < 2 || v < 2 ? '#233957' : u === 2 || v === 2 ? '#456888' : fill,
        x,
        y,
        1,
        1,
      );
    }
  }
  for (const x of [15, 65, 215, 265]) {
    for (const y of [27, 165]) {
      rect('#101b36', x - 5, y - 16, 13, 20);
      rect('#476292', x - 4, y - 15, 11, 13);
      rect('#294368', x + 2, y - 14, 5, 12);
      rect('#45cfc7', x - 4, y - 13, 11, 3);
      rect('#befff4', x - 4, y - 13, 6, 2);
    }
  }
  for (const x of [28, 230])
    for (const y of [36, 154]) {
      for (let n = 0; n < 4; n++) rect('#61acbf', x + n * 8, y, 5, 2);
    }
  return tile;
}

export function walkingMap(dialog, panel, stage, states) {
  const idle = states.get('IDLE_D')[0];
  const bounds = { edge: Math.min(66, Math.max(22, idle.w / 2)), top: Math.min(82, Math.max(46, idle.originy)) };
  const move = (...args) => moveWalker(...args, bounds);
  const screen = Object.assign(element('canvas', undefined, 'walk-map'), { width, height });
  screen.setAttribute('aria-label', 'Walking test map');
  const ctx = screen.getContext('2d'),
    background = plaza();
  const cache = new WeakMap(),
    held = new Set();
  let player = spawn(),
    fast = false,
    touch,
    last,
    request;
  const status = element('strong');
  const controls = element('div', undefined, 'walk-pad');
  const run = button('Run', () => {
    fast = !fast;
    run.setAttribute('aria-pressed', String(fast));
  });
  run.setAttribute('aria-pressed', 'false');
  const reset = () => {
    held.clear();
    touch = null;
  };
  for (const [dx, dy, label] of pad) {
    const centre = !dx && !dy;
    const arrow = button(label, (event) => {
      if (centre) {
        reset();
        player = spawn();
      } else if (!event.detail) player = move(player, dx, dy, fast, 0.08);
    });
    arrow.setAttribute(
      'aria-label',
      centre ? 'Reset position' : poseLabel(moveWalker(spawn(), dx, dy, false, 0.1).state),
    );
    if (!centre) {
      arrow.addEventListener('pointerdown', (event) => {
        arrow.setPointerCapture(event.pointerId);
        touch = { dx, dy, id: event.pointerId };
        player = move(player, dx, dy, fast, 0.035);
      });
      arrow.addEventListener('lostpointercapture', (event) => {
        if (touch?.id === event.pointerId) touch = null;
      });
    }
    controls.append(arrow);
  }
  const help = element(
    'p',
    'Move with WASD, arrow keys or the pad. Hold Shift or toggle Run. Try diagonals, then stop to check the idle pose.',
    'muted',
  );
  panel.append(help, controls, run);
  stage.append(screen, status, element('small', 'Watch the feet against the tiles. Use ◎ to return to the centre.'));
  const controller = new AbortController();
  const options = { signal: controller.signal };
  for (const type of ['keydown', 'keyup'])
    dialog.addEventListener(
      type,
      (e) => {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        const key = keys[e.key] ?? e.key.toLowerCase();
        if (!['a', 's', 'd', 'w', 'shift'].includes(key)) return;
        if (key !== 'shift') e.preventDefault();
        if (type === 'keydown') held.add(key);
        else held.delete(key);
      },
      options,
    );
  window.addEventListener('blur', reset, options);
  document.addEventListener('visibilitychange', reset, options);
  function draw(now) {
    const dx = touch?.dx ?? Number(held.has('d')) - Number(held.has('a'));
    const dy = touch?.dy ?? Number(held.has('s')) - Number(held.has('w'));
    player = move(player, dx, dy, fast || held.has('shift'), Math.min(0.06, (now - (last ?? now)) / 1000));
    last = now;
    const { state, elapsed } = player;
    const x = Math.round(player.x),
      y = Math.round(player.y);
    const frames = states.get(state);
    const frame = animationFrame(frames, elapsed);
    ctx.drawImage(background, 0, 0);
    ctx.fillStyle = '#08132980';
    ctx.beginPath();
    ctx.ellipse(x, y, 10, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    if (!frame.blank) {
      if (!cache.has(frame.pixels)) cache.set(frame.pixels, bitmap(frame));
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(frame.flipX ? -1 : 1, frame.flipY ? -1 : 1);
      ctx.drawImage(cache.get(frame.pixels), -frame.originx, -frame.originy);
      ctx.restore();
    }
    const text = poseLabel(state) + '  ·  ' + (frames.indexOf(frame) + 1) + ' / ' + frames.length;
    if (text !== status.textContent) status.textContent = text;
    request = requestAnimationFrame(draw);
  }
  draw(performance.now());
  return () => {
    controller.abort();
    cancelAnimationFrame(request);
  };
}
