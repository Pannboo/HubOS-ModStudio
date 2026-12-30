import { button, element } from './ui.js';
import { field, input, select } from './creation-ui.js';
import { bitmap } from './frame-player.js';
import { directions } from './overworld.js';
import { acceptedImages, loadRaster } from './image-import.js';
import { backgroundKey, removeBackground, trimStrayPixels } from './smart-sheet.js';
import { jointNames, bones, isolateSprite, detectJoints, splitSprite } from './original-walker.js';

export const angles = directions.map((d, i) => [
  d,
  ['Front ↓', 'Front right ↘', 'Right →', 'Back right ↗', 'Back ↑', 'Back left ↖', 'Left ←', 'Front left ↙'][i],
]);
const clamp = (x, n) => Math.max(0, Math.min(n - 1, Math.round(x)));
const tints = [
  '#555',
  '#ab69df',
  '#ae89fd',
  '#4654fc',
  '#7bc6ff',
  '#66df86',
  '#f88a37',
  '#ef5132',
  '#ffcc45',
  '#ffee87',
  '#32f0e4',
];

export function jointEditor({ panel, stage, views, base, status, next, back }) {
  const board = element('canvas', undefined, 'joint-board');
  board.tabIndex = 0;
  board.setAttribute('aria-label', 'Joint positions');
  const ctx = board.getContext('2d');
  const active = select(
    jointNames.map((n, i) => [i, n]),
    1,
  );
  const angle = select(angles, base);
  const colour = input('checkbox', '');
  const overlay = element('label', undefined, 'checkbox');
  overlay.append(colour, element('span', 'Show separate parts'));
  const file = input('file', '', { accept: acceptedImages, hidden: true });
  file.setAttribute('aria-label', 'Angle drawing');
  const upload = button('Add drawing', () => file.click());
  const remove = button(
    'Remove drawing',
    () => {
      views.delete(angle.value);
      angle.value = base;
      refresh();
    },
    'text-button',
  );
  const reset = button('Reset joints', () => {
    current.joints = detectJoints(current.pose);
    draw();
  });
  const info = element('small'),
    position = element('small');
  panel.append(
    element('p', 'Drag the dots onto your character. Left and right mean the sides of the picture.', 'muted'),
    field('Joint', active),
    overlay,
    reset,
    field('View to edit', angle),
    file,
    upload,
    remove,
    info,
  );
  stage.append(
    board,
    position,
    element('small', 'Select a joint and click to place it, or focus the drawing and nudge with arrow keys.'),
  );
  let current,
    scale,
    image,
    closed = false;
  const margin = 14;
  const px = (x) => margin + (x + 0.5) * scale;
  function refresh() {
    status.textContent = '';
    current = views.get(angle.value);
    const main = angle.value === base;
    upload.hidden = main;
    remove.hidden = main || !current;
    upload.textContent = current ? 'Replace drawing' : 'Add drawing';
    active.disabled = colour.disabled = reset.disabled = !current;
    board.hidden = position.hidden = !current;
    info.textContent = main
      ? 'Optional • Select another view to add a drawing of that angle.'
      : current
        ? 'This view uses your drawing.'
        : 'No drawing yet. Add a full-body pose or leave this view for the Studio to estimate or mirror.';
    if (!current) return;
    const { w, h } = current.pose;
    scale = Math.floor(710 / Math.max(w, h));
    board.width = w * scale + 2 * margin;
    board.height = h * scale + 2 * margin;
    image = bitmap(current.pose);
    draw();
  }
  function draw() {
    if (!current) return;
    const { pose, joints } = current;
    ctx.clearRect(0, 0, board.width, board.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, margin, margin, pose.w * scale, pose.h * scale);
    if (colour.checked) {
      ctx.globalAlpha = 0.65;
      splitSprite(pose, joints).forEach((part, i) => {
        if (part < 0) return;
        ctx.fillStyle = tints[part];
        ctx.fillRect(margin + (i % pose.w) * scale, margin + Math.floor(i / pose.w) * scale, scale, scale);
      });
      ctx.globalAlpha = 1;
    }
    ctx.beginPath();
    for (const [a, b] of bones) {
      ctx.moveTo(px(joints[a].x), px(joints[a].y));
      ctx.lineTo(px(joints[b].x), px(joints[b].y));
    }
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#0c1932';
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#a6ffec';
    ctx.stroke();
    const index = Number(active.value);
    function dot({ x, y }, selected) {
      ctx.beginPath();
      ctx.arc(px(x), px(y), selected ? 12 : 9, 0, 2 * Math.PI);
      ctx.fillStyle = selected ? '#ffcc45' : '#60f5df';
      ctx.fill();
      ctx.strokeStyle = '#0b1126';
      ctx.stroke();
    }
    joints.forEach((j) => dot(j, false));
    dot(joints[index], true);
    position.textContent = jointNames[index] + ' · ' + joints[index].x + ', ' + joints[index].y + ' px';
  }
  function place(e) {
    const rect = board.getBoundingClientRect();
    const x = ((e.clientX - rect.left) * board.width) / rect.width,
      y = ((e.clientY - rect.top) * board.height) / rect.height;
    if (e.type === 'pointerdown') {
      board.focus();
      board.setPointerCapture(e.pointerId);
      let nearest = 23,
        hit;
      current.joints.forEach((j, i) => {
        const d = Math.hypot(px(j.x) - x, px(j.y) - y);
        if (d < nearest) {
          nearest = d;
          hit = i;
        }
      });
      if (hit != null) {
        active.value = hit;
        draw();
        return;
      }
    }
    current.joints[active.value] = {
      x: clamp((x - margin) / scale - 0.5, current.pose.w),
      y: clamp((y - margin) / scale - 0.5, current.pose.h),
    };
    draw();
  }
  board.onpointerdown = place;
  board.onpointermove = (e) => {
    if (board.hasPointerCapture(e.pointerId)) place(e);
  };
  board.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const j = current.joints[active.value];
    j.x = clamp(j.x + (e.key === 'ArrowRight') - (e.key === 'ArrowLeft'), current.pose.w);
    j.y = clamp(j.y + (e.key === 'ArrowDown') - (e.key === 'ArrowUp'), current.pose.h);
    draw();
  };
  angle.onchange = refresh;
  active.onchange = colour.onchange = draw;
  file.onchange = async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    angle.disabled = next.disabled = back.disabled = upload.disabled = remove.disabled = true;
    try {
      const { canvas } = await loadRaster(f);
      if (closed) return;
      const raw = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      const pose = isolateSprite(
        trimStrayPixels(removeBackground(raw, backgroundKey(raw), 45)),
        views.get(base).pose.h,
      );
      views.set(angle.value, { pose, joints: detectJoints(pose) });
      refresh();
    } catch (e) {
      if (!closed) status.textContent = e.message;
    } finally {
      angle.disabled = next.disabled = back.disabled = upload.disabled = remove.disabled = false;
    }
  };
  refresh();
  return () => {
    closed = true;
  };
}
