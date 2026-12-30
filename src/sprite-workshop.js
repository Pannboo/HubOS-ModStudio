import { defaults, frameCanvas, mannequin, overworldFromIdle, poseFor, rigDrawing, timings } from './pose-kit.js';
import { animationIssues, battleStates, parseAnimation } from './animation.js';
import { acceptedImages, loadRaster } from './image-import.js';
import { openSheetPicker } from './sheet-picker.js';
import { openSmartImporter } from './smart-importer.js';
import { openSpriteMaker } from './sprite-maker.js';
import { openSpriteMixer } from './sprite-mixer.js';
import { openRecolour } from './recolour-panel.js';
import { defaultProjectile, getAnimation, readPng } from './project.js';
import {
  colorHex, fillRegion, frameFromTemplate, hasInk, makeFrames,
  fillEmptyPoses, packFrames, poseLabel, readColor, recolorFrames, resizeFrame, reusePose, rgba,
} from './sprite-frames.js';
import {
  composite, encodeLayers, mapPoses, maxLayers, newLayer, openLayers, paletteFrom,
  redraw, redrawSheet, resizeLayers, selectionPixels, stroke,
} from './sprite-layers.js';
import { decodeImage } from './starter.js';
import { button, element } from './ui.js';

const PALETTE = ['#102343', '#426bd3', '#67d8e9', '#ebf8ff', '#f9c45c', '#fb786c', '#9ddd71', '#a586eb'];
const TOOLS = {
  pencil: ['Pencil', 'Draw with the selected color.'],
  erase: ['Eraser', 'Remove pixels to reveal transparency.'],
  line: ['Line', 'Drag from the start to the end of a straight line.'],
  rectangle: ['Rectangle', 'Drag between opposite corners to outline a box.'],
  ellipse: ['Ellipse', 'Drag between opposite corners to draw an oval.'],
  select: ['Select', 'Drag around part of the active layer. Move or copy it with the arrows.'],
  fill: ['Fill', 'Fill one connected area of the same color.'],
  pick: ['Pick color', 'Pick an existing color, then return to the pencil.'],
  replace: ['Swap color', 'Choose a new colour, then click the colour you want to replace. Hidden and locked layers stay unchanged.'],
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

export async function openSpriteWorkshop(project, slot, apply, openWith = '') {
  const still = !slot.animated;
  const projectile = slot.key === 'pulse';
  const original = project.assets[slot.key] ?? (projectile ? defaultProjectile : undefined);
  let sheet;
  if (original) {
    const image = await decodeImage(original.data);
    sheet = imageCanvas(image.naturalWidth, image.naturalHeight).getContext('2d', { willReadFrequently: true });
    sheet.drawImage(image, 0, 0);
  }
  const [w, h] = slot.size ?? [project.kind === 'card' ? 56 : 80, project.kind === 'card' ? 48 : 80];
  const source = still
    ? `animation state="ART"
frame w="${sheet?.canvas.width ?? w}" h="${sheet?.canvas.height ?? h}" duration="1f"`
    : sheet ? getAnimation(project, slot.key, sheet.canvas) : frameFromTemplate(slot.key).source;
  const raw = makeFrames(source, sheet && ((...bounds) => sheet.getImageData(...bounds).data));
  let { states, layers, palette } = openLayers(raw, original?.studio);
  const baseState = { battle: 'CHARACTER_IDLE', overworld: 'IDLE_D', mug: 'IDLE', emotions: 'DEFAULT', tile: 'DEFAULT', background: 'DEFAULT', enemy: 'CHARACTER_IDLE' }[slot.key];
  let active = layers.length - 1;
  let selection;
  let zoom = 1;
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
  const basics = element('p', still ? 'Draw on separate layers and apply the visible artwork to your project.' :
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
  const formStates = new Map();
  if (slot.key === 'battle') {
    for (const form of [...project.forms, ...project.battleForms]) {
      for (const [base, alternate] of Object.entries(form.states)) {
        if (!battleStates[alternate] && !formStates.has(alternate)) formStates.set(alternate, { form, base });
      }
    }
  }
  const scope = element('select');
  for (const [value, title] of [['state', 'Current animation'], ['form', 'Current form'], ['all', 'Whole sheet']]) {
    if (value === 'form' && !formStates.size) continue;
    const option = element('option', title);
    option.value = value;
    scope.append(option);
  }
  scope.value = formStates.size ? 'form' : 'all';
  const scopeField = label('Replace colour in', scope);
  const tools = element('div', undefined, 'drawing-tools');
  for (const [key, [name]] of Object.entries(TOOLS)) {
    if (still && (key === 'point' || key === 'origin')) continue;
    const control = button(name, () => setTool(key));
    control.dataset.tool = key;
    tools.append(control);
  }
  const toolHelp = element('small');
  function setTool(value) {
    if (selection && value !== 'select') { selection = undefined; renderCanvas(); }
    tool = value;
    scopeField.hidden = value !== 'replace' || still;
    for (const control of tools.children) control.setAttribute('aria-pressed', String(value === control.dataset.tool));
    toolHelp.textContent = TOOLS[value][1];
  }
  const color = element('input');
  color.type = 'color';
  color.addEventListener('input', () => { ink = color.value; });
  const swatches = element('div', undefined, 'workshop-palette');
  if (!palette.length) palette = [...new Set([...paletteFrom(frame(), 16), ...PALETTE])];
  function showPalette() {
    swatches.replaceChildren();
    for (const value of palette) {
      const swatch = button('', () => { ink = value; color.value = value; });
      swatch.style.background = value;
      swatch.title = value;
      swatch.setAttribute('aria-label', 'Select color ' + value);
      swatches.append(swatch);
    }
  }
  const saveColor = button('Add colour', () => {
    if (palette.includes(ink)) return;
    remember();
    palette = [ink, ...palette].slice(0, 64);
    refresh();
  });
  const sample = button('Sample pose', () => {
    const colors = paletteFrom(frame());
    if (!colors.length) return message('Draw or import a pose to sample its colours.');
    remember();
    palette = [...new Set([...colors, ...palette])].slice(0, 64);
    refresh();
  });
  const paletteControls = element('div', undefined, 'button-row');
  paletteControls.append(saveColor, sample);
  const mirrorX = toggle('Mirror left/right', false, renderCanvas);
  const mirrorY = toggle('Mirror top/bottom', false, renderCanvas);
  const brush = numberInput(1, 12);
  brush.value = 1;
  const nextOnion = toggle('Show next pose', false, renderCanvas);
  const opacity = element('input');
  opacity.type = 'range';
  opacity.value = 25;
  opacity.addEventListener('input', renderCanvas);
  const layerPanel = element('div', undefined, 'layer-panel');
  function editLayer(change) {
    remember();
    layers = layers.map((layer, i) => i === active ? { ...layer, ...change } : layer);
    if ('visible' in change || 'opacity' in change) states = redrawSheet(states, layers);
    if (clipboard) clipboard.layers = layers;
    refresh();
  }
  function rearrange(order, selected, added) {
    remember();
    layers = order.map((i) => i === -1 ? added : layers[i]);
    states = redrawSheet(states, layers, order);
    clipboard = undefined;
    active = selected;
    refresh();
  }
  function showLayers() {
    const layer = layers[active];
    const order = layers.map((_, i) => i);
    const add = button('+ Layer', () => rearrange([...order, -1], layers.length, newLayer('Layer ' + (layers.length + 1))));
    add.disabled = layers.length >= maxLayers;
    const heading = element('div', undefined, 'layer-heading');
    heading.append(element('h3', 'Layers'), add);
    const stack = element('div', undefined, 'layer-stack');
    for (const i of order.toReversed()) {
      const item = layers[i];
      const thumb = imageCanvas(28, 28);
      const pose = frame();
      const scale = 28 / Math.max(pose.w, pose.h);
      if (pose.cels[i]) paintPose(thumb.getContext('2d'), { ...pose, pixels: pose.cels[i] }, 0, 0, scale);
      const row = button(item.name, () => { active = i; showLayers(); }, 'layer-item');
      row.prepend(thumb);
      row.setAttribute('aria-pressed', String(active === i));
      row.append(element('small', !item.visible ? 'Hidden' : item.locked ? 'Locked' : item.opacity + '%'));
      stack.append(row);
    }
    const controls = element('div', undefined, 'button-row');
    for (const [title, delta] of [['Raise', 1], ['Lower', -1]]) {
      const dest = active + delta;
      const move = button(title, () => {
        const sorted = order.toSpliced(active, 1).toSpliced(dest, 0, active);
        rearrange(sorted, dest);
      });
      move.disabled = dest < 0 || dest >= layers.length;
      controls.append(move);
    }
    const remove = button('Delete', () => {
      if (confirm('Delete this layer from every frame in this sheet?')) {
        rearrange(order.toSpliced(active, 1), Math.max(0, active - 1));
      }
    });
    remove.disabled = layers.length === 1 || layer.locked;
    controls.append(remove);
    const name = element('input');
    name.maxLength = 48;
    name.value = layer.name;
    name.addEventListener('change', () => editLayer({ name: name.value.trim() || layer.name }));
    const alpha = numberInput(0, 100);
    alpha.value = layer.opacity;
    alpha.addEventListener('change', () => {
      if (alpha.value !== '' && alpha.checkValidity()) editLayer({ opacity: alpha.valueAsNumber });
      else alpha.value = layer.opacity;
    });
    const fields = element('div', undefined, 'layer-fields');
    fields.append(label('Layer name', name), label('Opacity %', alpha));
    const toggles = element('div', undefined, 'button-row');
    toggles.append(toggle('Visible', layer.visible, visible => editLayer({ visible })).wrapper,
      toggle('Locked', layer.locked, locked => editLayer({ locked })).wrapper);
    layerPanel.replaceChildren(heading, stack, fields, toggles, controls);
  }
  function canDraw() {
    if (layers[active].visible && !layers[active].locked) return true;
    message('Select a visible, unlocked layer to draw.', true);
    return false;
  }
  const undo = button('Undo', () => restore(previous, next));
  const redo = button('Redo', () => restore(next, previous));
  const history = element('div', undefined, 'button-row');
  history.append(undo, redo);
  const guide = toggle('Trace pose template', false, () => renderCanvas());
  const template = element('select');
  for (const key of ['AUTO', ...Object.keys(timings).filter(k => k !== 'BUSTER')]) {
    const item = element('option', key === 'AUTO' ? 'Follow animation' : poseLabel(key));
    item.value = key;
    template.append(item);
  }
  template.addEventListener('change', () => { guide.input.checked = true; renderCanvas(); });
  const outlines = new Map();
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
    if (!canDraw()) return;
    if (layers.length === 1 && slot.key !== 'icon') setFrame(importPose({ w, h, pixels }, target));
    else {
      const cels = target.cels.slice();
      const scale = Math.min(target.w / w, target.h / h);
      const fitted = imageCanvas(target.w, target.h);
      const ctx = fitted.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(image, Math.floor((target.w - w * scale) / 2), Math.floor((target.h - h * scale) / 2), Math.round(w * scale), Math.round(h * scale));
      cels[active] = ctx.getImageData(0, 0, target.w, target.h).data;
      setFrame(redraw({ ...target, cels, blank: false }, layers));
    }
    message('Image imported into the selected frame.');
  }, message);

  function importPose(image, target) {
    const mug = ['mug', 'tile', 'emotions', 'background'].includes(slot.key);
    const cels = layers.map((_, i) => i === active ? image.pixels : null);
    return redraw(reusePose({
      ...target, ...image, cels, blank: false, originx: mug ? 0 : Math.floor(image.w / 2), originy: mug ? 0 : image.h - 1,
    }, target), layers);
  }

  const gridImport = button('Import grid sprite sheet', () => {
    const frames = states.get(state);
    if (!canDraw()) return;
    if (layers.length > 1 && !confirm('Replace this animation state across all layers with frames on the selected layer?')) return;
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
    ...[false, true].map(copyClip => button(copyClip ? 'Copy whole animation' : 'Add state from this pose', () => {
      const key = name.value.trim().toUpperCase();
      if (!/^[A-Z][A-Z0-9_]{0,47}$/.test(key) || states.has(key)) {
        message('Use a unique state name with letters, digits or underscores.', true);
        return;
      }
      remember();
      states = new Map(states).set(key, copyClip ? [...states.get(state)] : Array(battleStates[key]?.count ?? 1).fill(frame()));
      state = key;
      index = 0;
      name.value = '';
      refresh();
      message('Animation added. Use Swap color on Current animation to recolour just this copy.');
      scope.value = 'state';
    })),
  );
  if (!still) sidebar.append(label('Animation state', stateSelect), stateInfo);
  const brushOptions = element('div', undefined, 'layer-fields');
  brushOptions.append(label('Drawing color', color), label('Size (px)', brush));
  sidebar.append(tools, toolHelp, scopeField, brushOptions, swatches, paletteControls, mirrorX.wrapper, mirrorY.wrapper);
  const viewOptions = element('details');
  viewOptions.append(element('summary', 'Grid and onion skin'), grid.wrapper);
  if (!still) viewOptions.append(onion.wrapper, nextOnion.wrapper, label('Ghost opacity', opacity));
  if (slot.key === 'battle') sidebar.append(guide.wrapper, label('Pose template', template));
  sidebar.append(viewOptions);

  sidebar.append(button('Load tracing image', () => traceFile.click(), 'text-button'), traceFile, clearTrace);
  if (!still) sidebar.append(custom);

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
    const clip = states.get(state);
    const sequence = clip.map((_, i) => i);
    if (pingPong.input.checked) sequence.push(...sequence.slice(1, -1).reverse());
    const frames = sequence.map(i => clip[i]);
    const total = frames.reduce((sum, pose) => sum + Math.max(1, pose.ticks), 0);
    const [minX, minY, maxX, maxY] = frames.reduce(([left, top, right, bottom], pose) => {
      const x = pose.flipX ? pose.w - pose.originx : pose.originx;
      const y = pose.flipY ? pose.h - pose.originy : pose.originy;
      return [Math.min(left, -x), Math.min(top, -y), Math.max(right, pose.w - x), Math.max(bottom, pose.h - y)];
    }, [0, 0, 1, 1]);
    const scale = Math.min(320 / (maxX - minX), 320 / (maxY - minY));
    let displayed;
    function tick(now) {
      let time = Math.floor((now - start) * 0.06 * Number(speed.value)) % total;
      const position = sequence[frames.findIndex(candidate => (time -= Math.max(1, candidate.ticks)) < 0)];
      if (position !== displayed) {
        displayed = position;
        const pose = clip[position];
        for (const [i, cell] of [...strip.children].entries()) cell.classList.toggle('playing', i === position);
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
  const toolbar = element('div', undefined, 'button-row canvas-bar');
  const scaleText = element('small');
  const setZoom = (v) => { zoom = Math.max(.25, Math.min(8, v)); renderCanvas(); };
  toolbar.append(history, button('−', () => setZoom(zoom / 2)), scaleText, button('+', () => setZoom(zoom * 2)), button('Fit', () => setZoom(1)));
  const timeline = element('div', undefined, 'timeline');
  stage.append(toolbar, surface);
  if (!still) stage.append(timeline);
  const speed = element('select');
  speed.setAttribute('aria-label', 'Preview speed');
  for (const rate of [0.25, 0.5, 1, 2]) {
    const option = element('option', rate + '×');
    option.value = rate;
    speed.append(option);
  }
  speed.value = 1;
  const pingPong = toggle('Ping-pong', false, stop);
  speed.addEventListener('change', stop);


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
      setFrame(resizeLayers(frame(), layers, w, h));
    }));
  if (!still) resize.append(flipX.wrapper, flipY.wrapper);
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
    clipboard = { pose: frame(), layers };
    paste.disabled = false;
    message('Pose copied. Choose another frame or animation state, then paste it.');
  });
  const paste = button('Paste pose', () => {
    if (!canDraw()) return;
    if (layers.some((layer) => layer.locked)) return message('Unlock all layers before pasting an entire pose.', true);
    const pasted = reusePose(clipboard.pose, frame());
    setFrame(redraw(pasted, layers));
    message('Pose pasted. Its destination timing and attachment offsets are preserved.');
  });
  const copySelection = toggle('Copy selection on move', false, () => {});
  const deselect = button('Deselect', () => { selection = undefined; renderCanvas(); });
  const shift = element('div', undefined, 'button-row');
  for (const [symbol, direction, dx, dy] of [['←', 'left', -1, 0], ['↑', 'up', 0, -1], ['↓', 'down', 0, 1], ['→', 'right', 1, 0]]) {
    const nudge = button(symbol, () => {
      const pose = frame();
      if (!canDraw() || !pose.cels[active]) return;
      const cels = pose.cels.slice();
      const cell = { ...pose, pixels: cels[active] };
      const box = selection;
      cels[active] = box ? selectionPixels(cell, box, dx, dy, copySelection.input.checked) : resizeFrame(cell, pose.w, pose.h, dx, dy).pixels;
      setFrame(redraw({ ...pose, cels }, layers));
      if (box) {
        selection = { left: Math.max(0, box.left + dx), top: Math.max(0, box.top + dy),
          right: Math.min(pose.w - 1, box.right + dx), bottom: Math.min(pose.h - 1, box.bottom + dy) };
        if (selection.left > selection.right || selection.top > selection.bottom) selection = undefined;
        renderCanvas();
      }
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
  inspector.append(layerPanel);
  if (!still) {
    const transport = element('div', undefined, 'button-row');
    transport.append(play, speed, pingPong.wrapper);
    const manage = element('div', undefined, 'button-row');
    const moveFrame = (delta) => {
      const frames = [...states.get(state)];
      const position = index + delta;
      if (position < 0 || position >= frames.length) return;
      remember();
      frames.splice(position, 0, ...frames.splice(index, 1));
      index = position;
      states = new Map(states).set(state, frames);
      refresh();
    };
    const addFrame = button('New frame', () => {
      const frames = [...states.get(state)];
      const empty = { ...frame(), blank: false, cels: layers.map(() => null) };
      frames.splice(index + 1, 0, redraw(empty, layers));
      remember();
      states = new Map(states).set(state, frames);
      index++;
      refresh();
    });
    manage.append(addFrame, duplicate, remove, button('Earlier', () => moveFrame(-1)), button('Later', () => moveFrame(1)));
    timeline.append(transport, strip, manage);
    inspector.append(label('Duration (game frames)', duration));
    const clipboardTools = element('div', undefined, 'button-row');
    clipboardTools.append(copy, paste);
    inspector.append(clipboardTools);
  }
  function smartImport() {
    if (!canDraw()) return;
    if (layers.some(layer => layer.locked)) return message('Unlock layers before replacing entire animations.', true);
    stop();
    openSmartImporter({
      states, formStates, openMixer: mix,
      commit(clips) {
        const updated = new Map(states);
        for (const [target, frames] of clips) {
          updated.set(target, frames.map(pose => {
            const cels = layers.map((_, i) => i === active ? pose.pixels : null);
            return redraw({ ...pose, cels }, layers);
          }));
        }
        // Check packing before touching the workshop's history or artwork.
        packFrames(updated);
        remember();
        states = updated;
        state = clips[0][0];
        index = 0;
        palette = [...new Set([...paletteFrom(frame(), 16), ...palette])].slice(0, 64);
        refresh();
        message('Imported ' + clips.length + ' moves. Check the yellow foot anchor and teal attachments, then choose Apply artwork.');
      },
    });
  }
  function mix(start, manual = false) {
    stop();
    (manual ? openSpriteMixer : openSpriteMaker)({
      slot: slot.key, formStates, start,
      byHand: sheet => mix(sheet, true),
      easy: () => mix(),
      read: () => ({ states, layers, state }),
      commit(made) {
        remember();
        ({ states, layers, state } = made);
        active = made.index;
        clipboard = undefined;
        index = 0;
        palette = [...new Set([...paletteFrom(frame(), 16), ...palette])].slice(0, 64);
        refresh();
        message('Mixed in new artwork. Each part has its own layer. Choose Apply artwork to keep it.');
      },
    });
  }
  function recolour() {
    stop();
    openRecolour({
      states, layers, state, active, formStates,
      commit(updated) {
        remember();
        states = updated;
        palette = [...new Set([...paletteFrom(frame(), 16), ...palette])].slice(0, 64);
        refresh();
        message('Colours changed. Use Undo to compare, then choose Apply artwork.');
      },
    });
  }
  if (!still) inspector.append(button('Sprite Mixer', () => mix(), 'primary'));
  inspector.append(button('Recolour and themes', recolour, 'primary'));
  if (slot.key === 'battle') inspector.append(button('Smart Sprite Sheet Importer', smartImport));
  inspector.append(button(still ? 'Import sprite image' : 'Import image into frame', () => poseFile.click()), poseFile);
  if (!still) inspector.append(gridImport);
  inspector.append(element('h3', 'Move layer or selection'), shift, copySelection.wrapper, deselect);
  if (!still) inspector.append(label('Attachment', anchors), anchorHelp, customPoint);
  if (slot.key !== 'icon') inspector.append(resize);

  const extras = toggle('Use the idle pose for any missing overworld, mugshot and selection artwork', true, () => {});
  extras.wrapper.hidden = slot.key !== 'battle' || ['overworld', 'mug', 'preview'].every((key) => project.assets[key]);

  const fillMissing = toggle('Reuse the idle pose wherever artwork is still empty', !original, () => {});
  view.append(sidebar, stage, inspector);
  dialog.addEventListener('keydown', (event) => {
    if (drawing || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
    if (event.ctrlKey || event.metaKey) {
      if (event.key.toLowerCase() !== 'z') return;
      event.preventDefault();
      (event.shiftKey ? redo : undo).click();
      return;
    }
    const choice = { b: 'pencil', e: 'erase', g: 'fill', i: 'pick', l: 'line', m: 'select' }[event.key.toLowerCase()];
    if (choice) setTool(choice);
    if (!still && ['[', ']'].includes(event.key)) {
      index = Math.max(0, Math.min(states.get(state).length - 1, index + (event.key === '[' ? -1 : 1)));
      refresh();
    }
  });
  const footer = element('div', undefined, 'workshop-footer');
  const saveOptions = element('div', undefined, 'workshop-save-options');
  saveOptions.append(fillMissing.wrapper, extras.wrapper);
  footer.append(status);
  if (!still) footer.append(saveOptions);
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
  if (openWith === 'import' && slot.key === 'battle') smartImport();
  if (openWith === 'mix' && !still) mix();
  const observer = new ResizeObserver(renderCanvas);
  observer.observe(surface);
  dialog.addEventListener('close', () => observer.disconnect());

  function close() {
    if (!dirty || confirm('Discard the changes made in this workshop?')) dialog.close();
  }

  function stop() {
    if (playback) cancelAnimationFrame(playback);
    playback = 0;
    play.textContent = 'Play animation';
    for (const cell of strip.children) cell.classList.remove('playing');
    renderCanvas();
  }

  function remember() {
    previous.push({ states, state, index, layers, active, palette });
    if (previous.length > 24) previous.shift();
    next = [];
    dirty = true;
  }

  function restore(from, to) {
    const item = from.pop();
    if (!item) return;
    to.push({ states, state, index, layers, active, palette });
    ({ states, state, index, layers, active, palette } = item);
    if (clipboard && clipboard.layers !== layers) clipboard = undefined;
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
    selection = undefined;
    keyboardCursor = undefined;
    showPalette();
    showLayers();
    stateSelect.replaceChildren(...Array.from(states.keys(), (key) => {
      const mapped = formStates.get(key);
      const option = element('option', mapped ? (mapped.form.name || 'Form') + ' · ' + poseLabel(mapped.base) : poseLabel(key));
      option.value = key;
      return option;
    }));
    stateSelect.value = state;
    const frames = states.get(state);
    const spec = battleStates[formStates.get(state)?.base ?? state];
    stateInfo.textContent = spec ? state + ' · ' + spec.count + ' recommended frame(s)' : state;
    strip.replaceChildren(...frames.map((pose, i) => {
      const item = button((i + 1) + ' · ' + pose.ticks + 'f', () => { index = i; refresh(); strip.children[i]?.focus(); });
      item.setAttribute('aria-label', 'Frame ' + (i + 1));
      if (i === index) item.setAttribute('aria-current', 'true');
      const thumbnail = imageCanvas(32, 32);
      const scale = Math.min(30 / pose.w, 30 / pose.h);
      paintPose(thumbnail.getContext('2d'), pose, (32 - pose.w * scale) / 2, (32 - pose.h * scale) / 2, scale);
      item.prepend(thumbnail);
      const cellRow = element('span', undefined, 'cel-row');
      for (const [layerIndex, layer] of layers.entries()) {
        const dot = element('i');
        dot.title = layer.name;
        dot.classList.toggle('inked', Boolean(pose.cels[layerIndex]));
        cellRow.append(dot);
      }
      item.append(cellRow);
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
    if (!still) tools.querySelector('[data-tool="point"]').disabled = anchors.disabled;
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
    const fit = Math.min(surface.clientWidth - 32, surface.clientHeight - 32);
    paintScale = Math.max(1, Math.floor(Math.max(64, fit) * zoom / Math.max(pose.w, pose.h)));
    scaleText.textContent = pose.w + ' × ' + pose.h + ' · ' + paintScale + '×';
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
    for (const [offset, enabled] of [[-1, onion.input.checked], [1, nextOnion.input.checked]]) {
      const ghost = states.get(state)[index + offset];
      if (!enabled || !ghost) continue;
      ctx.globalAlpha = opacity.valueAsNumber / 100;
      paintPose(ctx, { ...ghost, flipX: false, flipY: false }, (pose.originx - ghost.originx) * paintScale, (pose.originy - ghost.originy) * paintScale, paintScale);
      ctx.globalAlpha = 1;
    }
    paintPose(ctx, { ...pose, flipX: false, flipY: false }, 0, 0, paintScale);
    if (slot.key === 'battle' && guide.input.checked) {
      const action = template.value === 'AUTO' ? (formStates.get(state)?.base ?? state) : template.value;
      const name = timings[action] && action !== 'BUSTER' ? action : 'CHARACTER_IDLE';
      const number = index % timings[name].length;
      const key = name + number;
      if (!outlines.has(key)) {
        const model = poseFor(rigDrawing(mannequin(), defaults), name, number);
        outlines.set(key, { model, image: frameCanvas(model) });
      }
      const { model, image } = outlines.get(key);
      const scale = Math.min(pose.h / 60, pose.w / 43);
      ctx.globalAlpha = .48;
      ctx.drawImage(image, (pose.originx - model.originx*scale)*paintScale,
        (pose.originy - model.originy*scale)*paintScale, model.w*scale*paintScale, model.h*scale*paintScale);
      ctx.globalAlpha = 1;
    }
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
    if (!still) marker(pose.originx, pose.originy, '#ffcc54');
    for (const point of pose.points.values()) marker(point.x, point.y, '#4dffde');
    if (selection) {
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'white';
      ctx.strokeRect(selection.left * paintScale + .5, selection.top * paintScale + .5,
        (selection.right - selection.left + 1) * paintScale - 1, (selection.bottom - selection.top + 1) * paintScale - 1);
    }
    deselect.disabled = !selection;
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
        const target = new Map([...states].filter(([key]) => scope.value === 'all' || key === state ||
          (scope.value === 'form' && formStates.get(key)?.form === formStates.get(state)?.form)));
        const replaced = layers.map((layer, i) => layer.locked || !layer.visible ? null :
          recolorFrames(mapPoses(target, (pose) => ({ ...pose, pixels: pose.cels[i] ?? new Uint8ClampedArray() })), source, selected));
        const updated = redrawSheet(new Map([...target].map(([key, poses]) => [key, poses.map((pose, j) => {
          const cels = pose.cels.map((pixels, i) => pixels && replaced[i] ? replaced[i].get(key)[j].pixels : pixels);
          return { ...pose, cels };
        })])), layers);
        states = new Map([...states, ...updated]);
        refresh();
        message('Replaced matching pixels in ' + target.size + ' animation(s).');
      }
      return;
    }
    if (tool === 'origin' || tool === 'point') {
      const points = new Map(pose.points);
      if (tool === 'point') points.set(anchors.value, { x, y });
      setFrame(tool === 'origin' ? { ...pose, originx: x, originy: y } : { ...pose, points });
      return;
    }
    if (tool === 'select') {
      drawing = { start: cursor };
      selection = { top: y, bottom: y, left: x, right: x };
      renderCanvas();
      return;
    }
    if (!canDraw()) return;
    const cels = pose.cels.slice();
    cels[active] = cels[active]?.slice() ?? new Uint8ClampedArray(pose.w * pose.h * 4);
    const changed = { ...pose, cels, blank: tool === 'erase' && pose.blank };
    const cell = { ...pose, pixels: cels[active] };
    if (tool === 'fill') {
      fillRegion(cell, x, y, selected);
      setFrame(redraw(changed, layers));
      return;
    }
    drawing = { cursor, start: cursor, cell, before: pose.cels[active], color: tool === 'erase' ? new Uint8ClampedArray(4) : selected };
    setFrame(changed, false);
    continueStroke(cursor);
    updateHistory();
  }

  function continueStroke(cursor) {
    const { start, cell, before, color } = drawing;
    if (!cell) {
      selection = { left: Math.min(start.x, cursor.x), right: Math.max(start.x, cursor.x),
        top: Math.min(start.y, cursor.y), bottom: Math.max(start.y, cursor.y) };
    } else {
      const shape = ['line', 'rectangle', 'ellipse'].includes(tool);
      if (shape) {
        if (before) cell.pixels.set(before);
        else cell.pixels.fill(0);
      }
      const size = Math.max(1, Math.min(12, Math.round(brush.valueAsNumber) || 1));
      stroke(cell, shape ? start : drawing.cursor, cursor, color, tool, size, mirrorX.input.checked, mirrorY.input.checked);
      drawing.cursor = cursor;
      frame().pixels = composite(frame(), layers);
    }
    renderCanvas();
  }

  function finishStroke() {
    if (!drawing) return;
    const selecting = !drawing.cell;
    drawing = undefined;
    if (selecting) return;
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
    continueStroke(cursorAt(event));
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
      if (still) {
        const sprite = frame();
        if (projectile && (sprite.w > 128 || sprite.h > 128)) throw new Error('Use a sprite up to 128 × 128 pixels.');
        if (!hasInk(sprite)) throw new Error('Draw or import visible artwork first.');
        if (slot.key === 'icon' && project.kind === 'card' && (sprite.w !== 14 || sprite.h !== 14)) throw new Error('Chip icons must be 14 × 14 pixels.');
        const image = imageCanvas(sprite.w, sprite.h);
        putPixels(image.getContext('2d'), sprite);
        const asset = artAsset(image, slot.key + '-workshop.png');
        asset.studio = encodeLayers(states, layers, palette);
        dialog.close();
        apply({ asset, extras: {}, warnings: [] });
        return;
      }
      const idle = states.get(baseState)?.find(hasInk);
      if (![...states.values()].some((frames) => frames.some(hasInk))) {
        throw new Error('Draw or paste at least one visible pose before applying.');
      }
      const finished = fillMissing.input.checked && idle ? fillEmptyPoses(states, idle) : states;
      const packed = packFrames(finished);
      const { errors, warnings } = animationIssues(slot.key, parseAnimation(packed.animation), packed.width, packed.height);
      if (errors.length) throw new Error(errors[0]);
      const canvas = imageCanvas(packed.width, packed.height);
      const ctx = canvas.getContext('2d');
      for (const sprite of packed.sprites) putPixels(ctx, sprite, sprite.x, sprite.y);
      const asset = artAsset(canvas, slot.key + '-workshop.png');
      asset.studio = encodeLayers(finished, layers, palette);
      if (slot.key === 'overworld' && original?.studio?.rig) asset.studio.rig = original.studio.rig;
      const derived = {};
      const extraAnimations = {};
      if (!extras.wrapper.hidden && extras.input.checked && idle) {
        for (const key of ['overworld', 'mug', 'preview']) {
          if (project.assets[key]) continue;
          const image = imageCanvas(idle.w, idle.h);
          paintPose(image.getContext('2d'), idle);
          if (key === 'overworld') {
            const pixels = image.getContext('2d').getImageData(0, 0, idle.w, idle.h).data;
            // A few marks on an unfinished drawing still work as a placeholder.
            let visible = 0;
            for (let i = 3; i < pixels.length && visible < 8; i += 4) if (pixels[i] >= 32) visible++;
            if (visible >= 8) {
              const walk = overworldFromIdle({ ...idle, pixels });
              derived.overworld = walk.asset;
              extraAnimations.overworld = walk.animation;
              continue;
            }
          }
          derived[key] = artAsset(image, key + '-from-idle.png');
        }
      }
      dialog.close();
      apply({ asset, animation: packed.animation, extras: derived, extraAnimations, state, warnings });
    } catch (error) {
      message(error.message, true);
    }
  }
}
