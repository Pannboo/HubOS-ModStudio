import { animationIssues, battleStates, parseAnimation } from './animation.js';
import { acceptedImages, loadRaster } from './image-import.js';
import { openSheetPicker } from './sheet-picker.js';
import { defaultProjectile, getAnimation, readPng } from './project.js';
import {
  colorHex, drawLine, fillRegion, frameFromTemplate, hasInk, makeFrames,
  fillEmptyPoses, packFrames, poseLabel, readColor, recolorFrames, resizeFrame, reusePose, rgba,
} from './sprite-frames.js';
import { decodeImage } from './starter.js';
import { button, element } from './ui.js';

const PALETTE = ['#102343', '#426bd3', '#67d8e9', '#ebf8ff', '#f9c45c', '#fb786c', '#9ddd71', '#a586eb'];
const TOOLS = {
  pencil: ['Pencil', 'Draw with the selected color.'],
  erase: ['Eraser', 'Remove pixels to reveal transparency.'],
  fill: ['Fill', 'Fill one connected area of the same color.'],
  pick: ['Pick color', 'Pick an existing color, then return to the pencil.'],
  replace: ['Swap color', 'Click a color to replace it with the selected color in every pose in this sheet.'],
  origin: ['Place anchor', 'Click where HubOS should align this pose to the ground.'],
  point: ['Place attachment', 'Click where this weapon or effect should attach.'],
};

function label(title, input) {
  const wrapper = element('label', undefined, 'field');
  const caption = element('span', title, 'field-name');
  caption.id = 'workshop-field-' + title.toLowerCase().replace(/[^a-z]+/g, '-');
  input.setAttribute('aria-labelledby', caption.id);
  wrapper.append(caption, input);
  return wrapper;
}

function toggle(title, checked, update) {
  const input = element('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.addEventListener('change', () => update(input.checked));
  const wrapper = element('label', undefined, 'checkbox');
  wrapper.append(input, element('span', title));
  return { wrapper, input };
}

function numberInput(min, max) {
  const input = element('input');
  input.type = 'number';
  input.min = min;
  input.max = max;
  return input;
}

function imageCanvas(width, height) {
  const canvas = element('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function putPixels(ctx, frame, x = 0, y = 0) {
  ctx.putImageData(new ImageData(frame.pixels, frame.w, frame.h), x, y);
}

function paintPose(ctx, frame, x = 0, y = 0, scale = 1) {
  if (frame.blank) return;
  const source = imageCanvas(frame.w, frame.h);
  putPixels(source.getContext('2d'), frame);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(x + (frame.flipX ? frame.w * scale : 0), y + (frame.flipY ? frame.h * scale : 0));
  ctx.scale(frame.flipX ? -1 : 1, frame.flipY ? -1 : 1);
  ctx.drawImage(source, 0, 0, frame.w * scale, frame.h * scale);
  ctx.restore();
}

function artAsset(canvas, name) {
  const data = canvas.toDataURL('image/png');
  readPng(data);
  return { name, data };
}

function imagePicker(description, onLoad, onError) {
  const input = element('input');
  input.hidden = true;
  input.type = 'file';
  input.accept = acceptedImages;
  input.setAttribute('aria-label', description);
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    try {
      await onLoad(loadRaster(file).then((result) => result.canvas));
    } catch (error) {
      onError(error.message, true);
    }
  });
  return input;
}

export async function openSpriteWorkshop(project, slot, apply) {
  const projectile = slot.key === 'pulse';
  const original = project.assets[slot.key] ?? (projectile ? defaultProjectile : undefined);
  let sheet;
  if (original) {
    const image = await decodeImage(original.data);
    sheet = imageCanvas(image.naturalWidth, image.naturalHeight).getContext('2d', { willReadFrequently: true });
    sheet.drawImage(image, 0, 0);
  }
  const source = projectile
    ? `animation state="PROJECTILE"
frame w="${sheet.canvas.width}" h="${sheet.canvas.height}" duration="1f"`
    : sheet ? getAnimation(project, slot.key, sheet.canvas) : frameFromTemplate(slot.key).source;
  let states = makeFrames(source, sheet && ((...bounds) => sheet.getImageData(...bounds).data));
  const baseState = { battle: 'CHARACTER_IDLE', overworld: 'IDLE_D', mug: 'IDLE' }[slot.key];
  let state = states.has(baseState) ? baseState : states.keys().next().value;
  let index = 0;
  let tool = 'pencil';
  let ink = PALETTE[1];
  let reference;
  let clipboard;
  let previous = [];
  let next = [];
  let dirty = false;
  let playback = 0;
  let drawing;
  let keyboardCursor;
  let paintScale = 1;

  const frame = () => states.get(state)[index];
  const dialog = element('dialog', undefined, 'sprite-workshop');
  dialog.setAttribute('aria-labelledby', 'workshop-title');
  const title = element('h2', 'Sprite Workshop · ' + slot.label);
  title.id = 'workshop-title';
  const basics = element('p', projectile ? 'Draw or recolour the sprite used by straight-projectile moves.' :
    'Start with the idle pose. Copy it into another state and change a few pixels to make it move.', 'muted');
  const status = element('p', undefined, 'workshop-status');
  status.setAttribute('role', 'status');
  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle('check-error', error);
  }

  const view = element('div', undefined, 'workshop-layout');
  const sidebar = element('section', undefined, 'workshop-controls');
  const stage = element('section', undefined, 'workshop-stage');
  const inspector = element('section', undefined, 'workshop-controls');
  const stateSelect = element('select');
  stateSelect.addEventListener('change', () => {
    state = stateSelect.value;
    index = 0;
    refresh();
  });
  const stateInfo = element('small');
  const options = element('select');
  for (const [key, [name]] of Object.entries(TOOLS)) {
    if (projectile && (key === 'point' || key === 'origin')) continue;
    const option = element('option', name);
    option.value = key;
    options.append(option);
  }
  const toolHelp = element('small');
  function setTool(value) {
    tool = value;
    options.value = value;
    toolHelp.textContent = TOOLS[value][1];
  }
  options.addEventListener('change', () => setTool(options.value));
  const color = element('input');
  color.type = 'color';
  color.addEventListener('input', () => { ink = color.value; });
  const swatches = element('div', undefined, 'workshop-palette');
  for (const value of PALETTE) {
    const swatch = button('', () => { ink = value; color.value = value; });
    swatch.style.background = value;
    swatch.setAttribute('aria-label', 'Select color ' + value);
    swatches.append(swatch);
  }
  const undo = button('Undo', () => restore(previous, next));
  const redo = button('Redo', () => restore(next, previous));
  const history = element('div', undefined, 'button-row');
  history.append(undo, redo);
  const onion = toggle('Show previous pose', true, () => renderCanvas());
  const grid = toggle('Show pixel grid', true, () => renderCanvas());
  const clearTrace = button('Remove tracing reference', () => {
    reference = undefined;
    clearTrace.hidden = true;
    renderCanvas();
  }, 'text-button');
  clearTrace.hidden = true;
  const traceFile = imagePicker('Tracing reference image', async (read) => {
    reference = await read;
    clearTrace.hidden = false;
    renderCanvas();
    message('Reference loaded for tracing. Only your drawn pixels are included in the sprite.');
  }, message);
  const poseFile = imagePicker('Image for selected pose', async (read) => {
    const target = frame();
    const image = await read;
    if (target !== frame() || !dialog.open) return;
    const { width: w, height: h } = image;
    const pixels = image.getContext('2d').getImageData(0, 0, w, h).data;
    setFrame(importPose({ w, h, pixels }, target));
    message('Image imported into the selected frame.');
  }, message);

  function importPose(image, target) {
    const mug = slot.key === 'mug';
    return reusePose({
      ...target, ...image, blank: false, originx: mug ? 0 : Math.floor(image.w / 2), originy: mug ? 0 : image.h - 1,
    }, target);
  }

  const gridImport = button('Import grid sprite sheet', () => {
    const frames = states.get(state);
    openSheetPicker({
      label: poseLabel(state), minFrames: battleStates[state]?.count ?? 1, frame: frame(),
      commit(cells) {
        remember();
        states = new Map(states).set(state, cells.map((cell, i) => importPose(cell, frames[Math.min(i, frames.length - 1)])));
        index = 0;
        refresh();
        message(cells.length + ' frames imported into ' + poseLabel(state) + '.');
      },
    });
  });

  const custom = element('details');
  const name = element('input');
  name.placeholder = 'SPECIAL_ATTACK';
  name.maxLength = 48;
  custom.append(
    element('summary', 'Add a custom state'),
    label('State name', name),
    button('Add state from this pose', () => {
      const key = name.value.trim().toUpperCase();
      if (!/^[A-Z][A-Z0-9_]{0,47}$/.test(key) || states.has(key)) {
        message('Use a unique state name with letters, digits or underscores.', true);
        return;
      }
      remember();
      states = new Map(states).set(key, [frame()]);
      state = key;
      index = 0;
      name.value = '';
      refresh();
      message('Custom state added. Apply the artwork to make it available in Moves & forms.');
    }),
  );
  if (!projectile) sidebar.append(label('Animation state', stateSelect), stateInfo);
  sidebar.append(label('Tool', options), toolHelp, label('Drawing color', color), swatches, history, grid.wrapper);
  if (!projectile) sidebar.append(onion.wrapper);
  sidebar.append(button('Load tracing image', () => traceFile.click(), 'text-button'), traceFile, clearTrace);
  if (slot.key === 'battle') sidebar.append(custom);

  const canvas = imageCanvas(300, 300);
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Pixel canvas. Use arrow keys to move and Space to use the tool.');
  const surface = element('div', undefined, 'workshop-surface');
  surface.append(canvas);
  const strip = element('div', undefined, 'workshop-strip');
  strip.setAttribute('aria-label', 'Animation frames');
  const play = button('Play animation', () => {
    if (playback) {
      stop();
      renderCanvas();
      return;
    }
    const start = performance.now();
    const frames = states.get(state);
    const total = frames.reduce((sum, pose) => sum + Math.max(1, pose.ticks), 0);
    const [minX, minY, maxX, maxY] = frames.reduce(([left, top, right, bottom], pose) => {
      const x = pose.flipX ? pose.w - pose.originx : pose.originx;
      const y = pose.flipY ? pose.h - pose.originy : pose.originy;
      return [Math.min(left, -x), Math.min(top, -y), Math.max(right, pose.w - x), Math.max(bottom, pose.h - y)];
    }, [0, 0, 1, 1]);
    const scale = Math.min(320 / (maxX - minX), 320 / (maxY - minY));
    let displayed;
    function tick(now) {
      let time = Math.floor((now - start) * 0.06) % total;
      const pose = frames.find((candidate) => (time -= Math.max(1, candidate.ticks)) < 0);
      if (pose !== displayed) {
        displayed = pose;
        const originx = pose.flipX ? pose.w - pose.originx : pose.originx;
        const originy = pose.flipY ? pose.h - pose.originy : pose.originy;
        canvas.width = 340;
        canvas.height = 340;
        paintPose(canvas.getContext('2d'), pose, 10 - (minX + originx) * scale, 10 - (minY + originy) * scale, scale);
      }
      playback = requestAnimationFrame(tick);
    }
    playback = requestAnimationFrame(tick);
    play.textContent = 'Stop preview';
  });
  stage.append(surface);
  if (!projectile) stage.append(strip, play);

  const anchors = element('select');
  const anchorLabels = { BUSTER: 'Buster mount', ENDPOINT: 'Effect starting point', HAND: 'Holding hand' };
  const anchorHelp = element('small');
  const duration = numberInput(0, 999);
  duration.addEventListener('change', () => {
    const ticks = duration.valueAsNumber;
    if (!Number.isInteger(ticks) || ticks < 0 || ticks > 999) { refresh(); return; }
    setFrame({ ...frame(), ticks });
  });
  const width = numberInput(1, 2048);
  const height = numberInput(1, 2048);
  const flipX = toggle('Mirror horizontally in game', false, (checked) => setFrame({ ...frame(), flipX: checked }));
  const flipY = toggle('Mirror vertically in game', false, (checked) => setFrame({ ...frame(), flipY: checked }));
  const resize = element('details');
  resize.append(element('summary', 'Frame size and direction'), label('Width (pixels)', width), label('Height (pixels)', height),
    button('Resize pose', () => {
      const w = width.valueAsNumber;
      const h = height.valueAsNumber;
      if (![w, h].every((value) => Number.isInteger(value) && value >= 1 && value <= 2048)) {
        message('Use a width and height between 1 and 2048 pixels.', true);
        return;
      }
      if ((w < frame().w || h < frame().h) && hasInk(frame()) && !confirm('A smaller canvas can crop pixels. Resize this pose?')) return;
      setFrame(resizeFrame(frame(), w, h));
    }));
  if (!projectile) resize.append(flipX.wrapper, flipY.wrapper);
  const duplicate = button('Duplicate frame', () => {
    const frames = [...states.get(state)];
    frames.splice(index + 1, 0, frame());
    remember();
    states = new Map(states).set(state, frames);
    index++;
    refresh();
  });
  const remove = button('Remove frame', () => {
    const frames = [...states.get(state)];
    frames.splice(index, 1);
    remember();
    states = new Map(states).set(state, frames);
    index = Math.min(index, frames.length - 1);
    refresh();
  });
  const copy = button('Copy pose', () => {
    clipboard = frame();
    paste.disabled = false;
    message('Pose copied. Choose another frame or animation state, then paste it.');
  });
  const paste = button('Paste pose', () => {
    setFrame(reusePose(clipboard, frame()));
    message('Pose pasted. Its destination timing and attachment offsets are preserved.');
  });
  const shift = element('div', undefined, 'button-row');
  for (const [symbol, direction, dx, dy] of [['←', 'left', -1, 0], ['↑', 'up', 0, -1], ['↓', 'down', 0, 1], ['→', 'right', 1, 0]]) {
    const nudge = button(symbol, () => {
      const pose = frame();
      setFrame(resizeFrame(pose, pose.w, pose.h, dx, dy));
    });
    nudge.setAttribute('aria-label', 'Nudge pixels ' + direction);
    shift.append(nudge);
  }
  const customPoint = element('details');
  const pointName = element('input');
  pointName.maxLength = 48;
  customPoint.append(element('summary', 'Add an attachment'), label('Attachment label', pointName),
    button('Add attachment at anchor', () => {
      const key = pointName.value.trim().toUpperCase();
      if (!/^[A-Z][A-Z0-9_]{0,47}$/.test(key) || frame().points.has(key)) {
        message('Enter a new attachment label with letters, digits or underscores.', true);
        return;
      }
      const pose = frame();
      setFrame({ ...pose, points: new Map(pose.points).set(key, { x: pose.originx, y: pose.originy }) });
      anchors.value = key;
      setTool('point');
      pointName.value = '';
      canvas.focus();
    }),
  );
  inspector.append(element('h3', projectile ? 'Edit sprite' : 'Edit frame'));
  if (!projectile) inspector.append(duplicate, remove, copy, paste);
  inspector.append(button(projectile ? 'Import sprite image' : 'Import image into frame', () => poseFile.click()), poseFile);
  if (!projectile) inspector.append(gridImport, label('Duration (game frames)', duration));
  inspector.append(element('h3', 'Positioning'), shift);
  if (!projectile) inspector.append(label('Attachment', anchors), anchorHelp, customPoint);
  inspector.append(resize);

  const extras = toggle('Use the idle pose for any missing overworld, mugshot and selection artwork', true, () => {});
  extras.wrapper.hidden = slot.key !== 'battle' || ['overworld', 'mug', 'preview'].every((key) => project.assets[key]);

  const fillMissing = toggle('Reuse the idle pose wherever artwork is still empty', !original, () => {});
  view.append(sidebar, stage, inspector);
  const footer = element('div', undefined, 'workshop-footer');
  const saveOptions = element('div', undefined, 'workshop-save-options');
  saveOptions.append(fillMissing.wrapper, extras.wrapper);
  footer.append(status);
  if (!projectile) footer.append(saveOptions);
  footer.append(button('Cancel', () => close()), button('Apply artwork', save, 'primary'));
  dialog.append(title, basics, view, footer);
  dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
  const guardDraft = (event) => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = '';
  };
  dialog.addEventListener('close', () => {
    window.removeEventListener('beforeunload', guardDraft);
    stop();
    dialog.remove();
  });
  window.addEventListener('beforeunload', guardDraft);
  document.body.append(dialog);
  color.value = ink;
  setTool(tool);
  refresh();
  dialog.showModal();

  function close() {
    if (!dirty || confirm('Discard the changes made in this workshop?')) dialog.close();
  }

  function stop() {
    if (playback) cancelAnimationFrame(playback);
    playback = 0;
    play.textContent = 'Play animation';
  }

  function remember() {
    previous.push({ states, state, index });
    if (previous.length > 24) previous.shift();
    next = [];
    dirty = true;
  }

  function restore(from, to) {
    const item = from.pop();
    if (!item) return;
    to.push({ states, state, index });
    ({ states, state, index } = item);
    dirty = true;
    refresh();
  }

  function setFrame(changed, redraw = true) {
    remember();
    states = new Map(states).set(state, states.get(state).map((pose, position) => position === index ? changed : pose));
    if (redraw) refresh();
  }

  function updateHistory() {
    undo.disabled = !previous.length;
    redo.disabled = !next.length;
  }

  function refresh() {
    stop();
    keyboardCursor = undefined;
    stateSelect.replaceChildren(...Array.from(states.keys(), (key) => {
      const option = element('option', poseLabel(key));
      option.value = key;
      return option;
    }));
    stateSelect.value = state;
    const frames = states.get(state);
    const spec = battleStates[state];
    stateInfo.textContent = spec ? state + ' · ' + spec.count + ' recommended frame(s)' : state;
    strip.replaceChildren(...frames.map((pose, i) => {
      const item = button(String(i + 1), () => { index = i; refresh(); strip.children[i]?.focus(); });
      item.setAttribute('aria-label', 'Frame ' + (i + 1));
      if (i === index) item.setAttribute('aria-current', 'true');
      const thumbnail = imageCanvas(32, 32);
      const scale = Math.min(30 / pose.w, 30 / pose.h);
      paintPose(thumbnail.getContext('2d'), pose, (32 - pose.w * scale) / 2, (32 - pose.h * scale) / 2, scale);
      item.prepend(thumbnail);
      return item;
    }));
    const pose = frame();
    const attachment = anchors.value;
    const points = [...new Set([...(spec?.point ? [spec.point] : []), ...pose.points.keys()])];
    anchors.replaceChildren(...points.map((key) => {
      const option = element('option', anchorLabels[key] ?? key);
      option.value = key;
      return option;
    }));
    if (points.includes(attachment)) anchors.value = attachment;
    anchors.disabled = !points.length;
    if (!projectile) options.querySelector('[value="point"]').disabled = anchors.disabled;
    if (anchors.disabled && tool === 'point') setTool('pencil');
    anchorHelp.textContent = points.length ? 'Use Place attachment on the canvas. The yellow mark is the alignment anchor.' : 'Use Place anchor to align the feet with the floor.';
    width.value = pose.w;
    height.value = pose.h;
    duration.value = pose.ticks;
    flipX.input.checked = pose.flipX;
    flipY.input.checked = pose.flipY;
    remove.disabled = frames.length <= (spec?.count ?? 1);
    paste.disabled = !clipboard;
    updateHistory();
    renderCanvas();
  }

  function renderCanvas() {
    if (!dialog.isConnected || playback) return;
    const pose = frame();
    paintScale = Math.max(1, Math.floor(340 / Math.max(pose.w, pose.h)));
    canvas.width = pose.w * paintScale;
    canvas.height = pose.h * paintScale;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    if (reference) {
      const scale = Math.min(canvas.width / reference.width, canvas.height / reference.height);
      const w = reference.width * scale;
      const h = reference.height * scale;
      ctx.globalAlpha = 0.35;
      ctx.drawImage(reference, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      ctx.globalAlpha = 1;
    }
    const ghost = states.get(state)[index - 1];
    if (ghost && onion.input.checked) {
      ctx.globalAlpha = 0.25;
      paintPose(ctx, { ...ghost, flipX: false, flipY: false }, (pose.originx - ghost.originx) * paintScale, (pose.originy - ghost.originy) * paintScale, paintScale);
      ctx.globalAlpha = 1;
    }
    paintPose(ctx, { ...pose, flipX: false, flipY: false }, 0, 0, paintScale);
    if (grid.input.checked && paintScale >= 5) {
      ctx.beginPath();
      ctx.strokeStyle = '#94a9c448';
      for (let x = paintScale; x < canvas.width; x += paintScale) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, canvas.height); }
      for (let y = paintScale; y < canvas.height; y += paintScale) { ctx.moveTo(0, y + 0.5); ctx.lineTo(canvas.width, y + 0.5); }
      ctx.stroke();
    }
    function marker(x, y, color) {
      ctx.strokeStyle = color;
      ctx.strokeRect(x * paintScale + 0.5, y * paintScale + 0.5, paintScale - 1, paintScale - 1);
    }
    if (!projectile) marker(pose.originx, pose.originy, '#ffcc54');
    for (const point of pose.points.values()) marker(point.x, point.y, '#4dffde');
    if (keyboardCursor) marker(keyboardCursor.x, keyboardCursor.y, '#fff');
  }

  function cursorAt(event) {
    const bounds = canvas.getBoundingClientRect();
    return {
      x: Math.min(frame().w - 1, Math.max(0, Math.floor((event.clientX - bounds.left) * frame().w / bounds.width))),
      y: Math.min(frame().h - 1, Math.max(0, Math.floor((event.clientY - bounds.top) * frame().h / bounds.height))),
    };
  }

  function useTool(cursor) {
    const pose = frame();
    const { x, y } = cursor;
    const selected = rgba(ink);
    if (tool === 'pick' || tool === 'replace') {
      const source = readColor(pose, x, y);
      if (!source[3]) { message('Choose a colored pixel.'); return; }
      if (tool === 'pick') {
        ink = colorHex(source);
        color.value = ink;
        setTool('pencil');
      } else {
        remember();
        states = recolorFrames(states, source, selected);
        refresh();
        message('Matching colors replaced across this sprite sheet.');
      }
      return;
    }
    if (tool === 'origin' || tool === 'point') {
      const points = new Map(pose.points);
      if (tool === 'point') points.set(anchors.value, { x, y });
      setFrame(tool === 'origin' ? { ...pose, originx: x, originy: y } : { ...pose, points });
      return;
    }
    const changed = { ...pose, pixels: pose.pixels.slice(), blank: tool === 'erase' && pose.blank };
    const color = tool === 'erase' ? new Uint8ClampedArray(4) : selected;
    if (tool === 'fill') fillRegion(changed, x, y, color);
    else drawLine(changed, cursor, cursor, color);
    setFrame(changed, false);
    if (tool === 'pencil' || tool === 'erase') drawing = { cursor, color };
    updateHistory();
    renderCanvas();
  }

  function finishStroke() {
    if (!drawing) return;
    drawing = undefined;
    const cursor = keyboardCursor;
    refresh();
    keyboardCursor = cursor;
    renderCanvas();
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || playback || drawing) return;
    event.preventDefault();
    canvas.focus();
    keyboardCursor = undefined;
    const cursor = cursorAt(event);
    useTool(cursor);
    if (drawing) canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!drawing || !canvas.hasPointerCapture(event.pointerId)) return;
    const cursor = cursorAt(event);
    drawLine(frame(), drawing.cursor, cursor, drawing.color);
    drawing.cursor = cursor;
    renderCanvas();
  });
  canvas.addEventListener('lostpointercapture', finishStroke);
  canvas.addEventListener('keydown', (event) => {
    if (playback) return;
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!delta && event.key !== ' ') return;
    event.preventDefault();
    const pose = frame();
    keyboardCursor ??= { x: Math.floor(pose.w / 2), y: Math.floor(pose.h / 2) };
    if (delta) {
      keyboardCursor.x = Math.min(pose.w - 1, Math.max(0, keyboardCursor.x + delta[0]));
      keyboardCursor.y = Math.min(pose.h - 1, Math.max(0, keyboardCursor.y + delta[1]));
    } else {
      useTool(keyboardCursor);
      finishStroke();
    }
    renderCanvas();
  });

  function save() {
    try {
      if (projectile) {
        const sprite = frame();
        if (sprite.w > 128 || sprite.h > 128) throw new Error('Use a sprite up to 128 × 128 pixels.');
        if (!hasInk(sprite)) throw new Error('Draw or import a visible projectile sprite.');
        const image = imageCanvas(sprite.w, sprite.h);
        putPixels(image.getContext('2d'), sprite);
        const asset = artAsset(image, 'projectile-workshop.png');
        dialog.close();
        apply({ asset, extras: {}, warnings: [] });
        return;
      }
      const idle = states.get(baseState)?.find(hasInk);
      if (!original && ![...states.values()].some((frames) => frames.some(hasInk))) {
        throw new Error('Draw or paste at least one visible pose before applying.');
      }
      const packed = packFrames(fillMissing.input.checked && idle ? fillEmptyPoses(states, idle) : states);
      const { errors, warnings } = animationIssues(slot.key, parseAnimation(packed.animation), packed.width, packed.height);
      if (errors.length) throw new Error(errors[0]);
      const canvas = imageCanvas(packed.width, packed.height);
      const ctx = canvas.getContext('2d');
      for (const sprite of packed.sprites) putPixels(ctx, sprite, sprite.x, sprite.y);
      const asset = artAsset(canvas, slot.key + '-workshop.png');
      const derived = {};
      if (!extras.wrapper.hidden && extras.input.checked && idle) {
        for (const key of ['overworld', 'mug', 'preview']) {
          if (project.assets[key]) continue;
          const image = imageCanvas(idle.w, idle.h);
          paintPose(image.getContext('2d'), idle);
          derived[key] = artAsset(image, key + '-from-idle.png');
        }
      }
      dialog.close();
      apply({ asset, animation: packed.animation, extras: derived, state, warnings });
    } catch (error) {
      message(error.message, true);
    }
  }
}
