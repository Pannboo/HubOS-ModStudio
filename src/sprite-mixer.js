import { acceptedImages } from './image-import.js';
import { battleStates, overworldStates } from './animation.js';
import { framePainter, bitmap } from './frame-player.js';
import { packFrames, poseLabel } from './sprite-frames.js';
import { redraw } from './sprite-layers.js';
import { dropSheet, keepSheet, readSheet, sheets } from './sprite-library.js';
import { addLayer, applyPreset, buildFrames, cutPart, findPreset, layerParts, movePart, readCell, stretchFrames } from './sprite-parts.js';
import { field, input, select } from './creation-ui.js';
import { button, element } from './ui.js';

const defaultTicks = { CHARACTER_IDLE: 8, CHARACTER_MOVE: 3, CHARACTER_HIT: 16 };

function check(title, checked = false) {
  const control = element('input');
  Object.assign(control, { type: 'checkbox', checked });
  const label = element('label', undefined, 'checkbox');
  label.append(control, element('span', title));
  return { label, control };
}

function thumb(sheet, cell) {
  if (cell.ink === null) return element('span', 'Empty');
  return bitmap(readCell(sheet, cell.members || !cell.ink ? cell : cell.ink));
}

function blockName(sheet, block) {
  if (block.loose) return sheet.boxed ? 'Loose pieces' : 'All poses';
  const size = block.rows.length + (block.rows.length === 1 ? ' row' : ' rows');
  if (block.overlayOf) return 'Overlay for set ' + (sheet.blocks.indexOf(block.overlayOf) + 1) + ', such as a helmet or cape · ' + size;
  return 'Set ' + (sheet.blocks.indexOf(block) + 1) + (block.overlay ? ' · body' : '') + ' · ' + size;
}

export function openSpriteMixer({ slot, formStates, read, commit, start, easy }) {
  const corner = ['mug', 'emotions', 'tile', 'background'].includes(slot);
  const dialog = element('dialog', undefined, 'smart-importer mixer');
  dialog.setAttribute('aria-labelledby', 'mixer-title');
  const title = element('h2', 'Mix by hand');
  title.id = 'mixer-title';
  const file = element('input');
  Object.assign(file, { type: 'file', accept: acceptedImages, hidden: true, multiple: true });
  file.setAttribute('aria-label', 'Sprite sheets to mix');
  const choose = button('Add sprite sheet', () => file.click(), 'primary');
  const head = element('div', undefined, 'smart-heading');
  const tabs = element('div', undefined, 'button-row sheet-tabs');
  head.append(title, tabs, file, choose);
  const drop = element('div', undefined, 'smart-drop');
  drop.append(element('h2', 'Drop one or more sprite sheets here'),
    element('p', 'Take a body from one sheet, a helmet from another and a weapon from a third. Sheets can be up to 8192 pixels tall.'),
    element('p', 'Outlined boxes, matching body and overlay sets, loose poses on a flat colour and printed palettes are all read at their original size.', 'muted'));

  const body = element('div', undefined, 'smart-body');
  const left = element('div', undefined, 'mixer-sheet');
  const blockChoice = element('select');
  const quick = element('div', undefined, 'kit-tutorial');
  const gallery = element('div', undefined, 'smart-gallery');
  left.append(field('Show', blockChoice), quick, gallery);

  const right = element('div', undefined, 'mixer-build');
  const target = element('select');
  const place = element('select');
  const picked = element('div', undefined, 'smart-strip picked');
  const clear = button('Clear poses', () => { picks = []; refresh(); }, 'text-button');
  const cutCanvas = element('canvas', undefined, 'smart-player');
  cutCanvas.setAttribute('aria-label', 'Pose to cut. Drag to outline a part.');
  const preview = element('canvas', undefined, 'smart-player');
  preview.setAttribute('aria-label', 'Result. Drag to move the part, or use the arrow keys.');
  preview.tabIndex = 0;
  const cutTools = element('div', undefined, 'button-row');
  const cutModes = [['whole', 'Whole pose'], ['box', 'Box'], ['free', 'Freehand']].map(([mode, name]) => {
    const control = button(name, () => { cutMode = mode; if (mode === 'whole') outlines.clear(); refresh(); });
    control.dataset.mode = mode;
    return control;
  });
  const invert = check('Remove the outlined part');
  cutTools.append(...cutModes, invert.label);
  const x = input('number', 0, { min: -256, max: 256 });
  const y = input('number', 0, { min: -256, max: 256 });
  const flip = check('Flip');
  const single = check('Move only this frame');
  const withOverlay = check('Include its matching overlay', true);
  const everyWay = check('Use for every direction and speed');
  const stretch = check('', true);
  const ticks = input('number', 8, { min: 1, max: 600 });
  const ticksField = field('Ticks per pose', ticks);
  const moveFields = element('div', undefined, 'mixer-move');
  moveFields.append(field('Across', x), field('Down', y), flip.label, single.label);
  const player = framePainter(preview, { size: 230, onFrame: (i) => {
    frameNote.textContent = 'Frame ' + (i + 1) + ' of ' + (result?.length ?? 1);
    if (!single.control.checked) return;
    const own = nudges.get(i) ?? { x: 0, y: 0 };
    x.value = own.x; y.value = own.y;
  } });
  const frameNote = element('small');
  const step = delta => { player.play(false); playButton(); player.go((player.index + delta + result.length) % result.length); };
  const play = button('', () => { player.play(!player.playing); playButton(); });
  const playButton = () => { play.textContent = player.playing ? 'Pause' : 'Play'; };
  const transport = element('div', undefined, 'button-row');
  const back = button('‹', () => result && step(-1));
  const ahead = button('›', () => result && step(1));
  back.setAttribute('aria-label', 'Previous frame');
  ahead.setAttribute('aria-label', 'Next frame');
  transport.append(back, play, ahead, frameNote);
  playButton();
  const panels = element('div', undefined, 'mixer-panels');
  const cutPanel = element('div');
  cutPanel.append(element('h3', '2 · Cut'), cutCanvas, cutTools);
  const placePanel = element('div');
  placePanel.append(element('h3', '3 · Place'), preview, transport, moveFields, withOverlay.label, stretch.label, everyWay.label);
  panels.append(cutPanel, placePanel);
  const choices = element('div', undefined, 'mixer-choices');
  choices.append(field('Animation', target), field('Put it on', place), ticksField);
  const pickHeading = element('div', undefined, 'layer-heading');
  pickHeading.append(element('h3', '1 · Poses'), clear);
  const pickHelp = element('small');
  right.append(choices, pickHeading, picked, pickHelp, panels);
  body.append(left, right);
  const status = element('p', '', 'muted');
  status.setAttribute('role', 'status');
  const add = button('Add to sprite', () => {
    try {
      const made = build(true);
      packFrames(made.states);
      const { name } = made;
      commit({ ...made, state: target.value });
      const kept = place.value;
      showTargets();
      place.value = kept === 'front' || kept === 'behind' ? String(made.index) : kept;
      refresh();
      message((name ? name + ' added to ' : 'Poses set for ') + label(target.value) + '. Pick another part, or choose Done.');
    } catch (error) { message(error.message, true); }
  }, 'primary');
  const footer = element('div', undefined, 'smart-footer');
  footer.append(status, button('Back to easy mixer', () => { dialog.close(); easy(); }, 'text-button'), add, button('Done', () => dialog.close()));
  dialog.append(head, drop, body, footer);

  let sheet, block, picks = [], cutMode = 'whole', result, editing = 0, lastBlock;
  const outlines = new Map();
  const nudges = new Map();
  let offset = { x: 0, y: 0 };

  function message(text, error = false) {
    status.textContent = text;
    status.className = error ? 'check-error' : 'muted';
  }
  function label(name) {
    const form = formStates.get(name);
    return form ? form.form.name + ' · ' + poseLabel(form.base) : poseLabel(name);
  }
  const isBase = () => place.value === 'base';

  function showTargets() {
    const { states, layers, state } = read();
    const current = target.value || state;
    target.replaceChildren(...[...new Set([...states.keys(), ...(slot === 'battle' ? Object.keys(battleStates) : [])])].map(name => {
      const option = element('option', label(name));
      option.value = name;
      return option;
    }));
    target.value = current;
    const chosen = place.value;
    const options = [['base', 'The whole animation, replacing it'], ['front', 'A new layer in front'], ['behind', 'A new layer behind'],
      ...layers.map((layer, i) => [String(i), 'Layer: ' + layer.name + (layer.locked ? ' (locked)' : '')])];
    place.replaceChildren(...options.map(([value, name]) => {
      const option = element('option', name);
      option.value = value;
      option.disabled = value === 'base' ? layers.some(l => l.locked) : layers[value]?.locked ?? false;
      return option;
    }));
    place.value = options.some(([value]) => value === chosen) ? chosen : 'front';
  }

  // The first outline applies to every pose until a pose gets one of its own.
  const outlineFor = i => outlines.get(i) ?? outlines.get('all');
  function parts() {
    return picks.map(({ sheet, block, cell }, i) =>
      cutPart(sheet, block, cell, { outline: outlineFor(i), remove: invert.control.checked }));
  }
  function shifted(part, i) {
    const own = nudges.get(i) ?? { x: 0, y: 0 };
    return movePart(part, { x: offset.x + own.x, y: offset.y + own.y, flip: flip.control.checked });
  }

  function build(everything = false) {
    let { states, layers } = read();
    const name = target.value;
    if (!picks.length) throw new Error('Click a pose on the sheet, or use a whole row.');
    const cut = parts();
    if (!cut.some(Boolean)) throw new Error('Nothing is left after this cut. Draw a larger outline or choose Whole pose.');
    if (!everything && states.has(name)) states = new Map([[name, states.get(name)]]);
    if (isBase()) {
      const spec = formStates.get(name)?.base ?? name;
      const overlays = withOverlay.control.checked && !withOverlay.label.hidden
        ? picks.map(({ sheet, block, cell }) => {
          const at = block.rows.findIndex(r => r.includes(cell));
          return cutPart(sheet, block.overlay, block.overlay.rows[at][block.rows[at].indexOf(cell)]);
        }) : [];
      let index = 1;
      if (overlays.some(Boolean)) {
        const title = picks[0].sheet.name + ' overlay';
        index = layers.findIndex((l, i) => i && l.name === title);
        if (index < 0) ({ states, layers, index } = addLayer(states, layers, title));
      }
      const count = ticks.valueAsNumber;
      const make = flipX => buildFrames(cut.map((part, i) => {
        const entry = Array(layers.length).fill(null);
        entry[0] = shifted(part, i);
        if (overlays[i]) entry[index] = shifted(overlays[i], i);
        return entry;
      }), { state: spec, ticks: count, corner, flipX }).map(pose => redraw(pose, layers));
      states = new Map(states).set(name, make(false));
      if (everything && slot === 'overworld' && everyWay.control.checked) {
        // Left-facing directions reuse the same drawing, mirrored in game.
        const [right, left] = [make(false), make(true)];
        for (const way of overworldStates) states.set(way, way.endsWith('L') ? left : right);
      }
      return { states, layers, index: 0 };
    }
    let index = Number(place.value);
    let created;
    if (place.value === 'front' || place.value === 'behind') {
      created = (picks[0].sheet.name + (picks[0].block?.overlayOf ? ' overlay' : ' part')).slice(0, 48);
      ({ states, layers, index } = addLayer(states, layers, created, place.value === 'behind'));
    }
    let frames = states.get(name);
    if (!frames?.length) throw new Error('This animation has no frames yet. Choose “The whole animation” first.');
    if (!stretch.label.hidden && stretch.control.checked) frames = stretchFrames(frames, picks.length);
    states = new Map(states).set(name, layerParts(frames, layers, index, frames.map((_, i) => shifted(cut[i % cut.length], i))));
    return { states, layers, index, name: created ?? layers[index].name };
  }

  function drawCut(trace) {
    const pick = picks[editing];
    const ctx = cutCanvas.getContext('2d');
    if (!pick) { cutCanvas.width = cutCanvas.height = 1; return; }
    const { cell } = pick;
    const view = cutView(cell);
    cutCanvas.width = view.w * view.zoom;
    cutCanvas.height = view.h * view.zoom;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bitmap(readCell(pick.sheet, cell)), -view.x * view.zoom, -view.y * view.zoom, cell.w * view.zoom, cell.h * view.zoom);
    const outline = trace ?? outlineFor(editing);
    if (!outline) return;
    ctx.beginPath();
    outline.forEach(([a, b], i) => ctx[i ? 'lineTo' : 'moveTo']((a - view.x) * view.zoom, (b - view.y) * view.zoom));
    ctx.closePath();
    ctx.strokeStyle = '#4dffde';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = invert.control.checked ? '#ff6b6b55' : '#4dffde33';
    ctx.fill();
  }
  // Show the drawn part of a mostly empty box, with a little room around it.
  function cutView(cell) {
    const ink = cell.ink ?? { x: cell.x, y: cell.y, w: cell.w, h: cell.h };
    const x = Math.max(0, ink.x - cell.x - 4), y = Math.max(0, ink.y - cell.y - 4);
    const w = Math.min(cell.w - x, ink.w + 8), h = Math.min(cell.h - y, ink.h + 8);
    return { x, y, w, h, zoom: Math.max(1, Math.min(6, Math.floor(230 / Math.max(w, h)))) };
  }

  function refresh() {
    if (!dialog.isConnected) return;
    drop.hidden = Boolean(sheets.length);
    body.hidden = !sheets.length;
    for (const control of cutModes) control.setAttribute('aria-pressed', String(control.dataset.mode === cutMode));
    editing = Math.min(editing, Math.max(0, picks.length - 1));
    picked.replaceChildren(...picks.map((pick, i) => {
      const item = button('', () => { editing = i; refresh(); });
      item.append(thumb(pick.sheet, pick.cell));
      item.setAttribute('aria-label', 'Chosen pose ' + (i + 1));
      item.classList.toggle('current', i === editing);
      return item;
    }));
    clear.disabled = !picks.length;
    pickHelp.textContent = picks.length ? picks.length + (picks.length === 1 ? ' pose' : ' poses') + ' chosen. Click one to cut it differently.' : 'Click poses on the sheet in the order they should play, or choose Use row.';
    ticksField.hidden = !isBase();
    withOverlay.label.hidden = !isBase() || !picks.length || !picks.every(p => p.block?.overlay);
    everyWay.label.hidden = slot !== 'overworld' || !isBase();
    const length = read().states.get(target.value)?.length ?? 0;
    stretch.label.hidden = isBase() || !length || picks.length <= length;
    stretch.label.lastChild.textContent = 'Lengthen this animation from ' + length + ' to ' + picks.length + ' frames';
    moveFields.hidden = panels.hidden = !picks.length;
    for (const item of gallery.querySelectorAll('[data-cell]')) item.classList.toggle('current', picks.some(p => p.cell === item.cell));
    drawCut();
    update();
  }
  function update() {
    if (!picks.length) { result = undefined; add.disabled = true; return; }
    try {
      result = build().states.get(target.value);
      player.show(result);
      add.disabled = false;
      if (status.className === 'check-error') message('');
    } catch (error) {
      add.disabled = true;
      message(error.message, true);
    }
  }
  function pick(cells, fresh) {
    if (fresh) { picks = []; outlines.clear(); nudges.clear(); editing = 0; }
    if (!picks.length && lastBlock !== block) {
      // Keep the position while reusing one part set across animations. A part
      // from elsewhere starts on its own layer at its natural position.
      if (lastBlock && !isBase()) place.value = place.value === 'behind' ? 'behind' : 'front';
      lastBlock = block;
      offset = { x: 0, y: 0 };
      x.value = y.value = 0;
      flip.control.checked = false;
    }
    if (picks.length + cells.length > 128) return message('Choose up to 128 poses at a time.', true);
    picks.push(...cells.map(cell => ({ sheet, block, cell })));
    message('');
    refresh();
  }

  function poseButton(cell, i, r) {
    const item = button('', () => {
      const at = picks.findIndex(p => p.cell === cell);
      if (at < 0) return pick([cell]);
      picks.splice(at, 1);
      outlines.clear();
      nudges.clear();
      refresh();
    });
    item.append(thumb(sheet, cell));
    item.cell = cell;
    item.dataset.cell = '';
    item.setAttribute('aria-label', 'Row ' + (r + 1) + ' pose ' + (i + 1));
    return item;
  }
  function wholeSheet() {
    // For anything the reader missed. The area behaves like a loose pose.
    const { width, height } = sheet.image;
    const canvas = element('canvas', undefined, 'sheet-map');
    Object.assign(canvas, { width, height });
    const ctx = canvas.getContext('2d');
    const image = new ImageData(sheet.image.data, width, height);
    ctx.putImageData(image, 0, 0);
    canvas.setAttribute('aria-label', 'Whole sheet. Drag a box around any area to use it.');
    let from;
    const at = event => {
      const box = canvas.getBoundingClientRect();
      return [Math.max(0, Math.min(width, Math.round((event.clientX - box.left) * width / box.width))), Math.max(0, Math.min(height, Math.round((event.clientY - box.top) * height / box.height)))];
    };
    const area = to => ({ x: Math.min(from[0], to[0]), y: Math.min(from[1], to[1]), w: Math.abs(from[0] - to[0]), h: Math.abs(from[1] - to[1]) });
    canvas.addEventListener('pointerdown', event => { event.preventDefault(); from = at(event); canvas.setPointerCapture(event.pointerId); });
    canvas.addEventListener('pointermove', event => {
      if (!from) return;
      const { x, y, w, h } = area(at(event));
      ctx.putImageData(image, 0, 0);
      ctx.strokeStyle = '#4dffde';
      ctx.strokeRect(x + .5, y + .5, w, h);
    });
    canvas.addEventListener('pointerup', event => {
      if (!from) return;
      const cell = area(at(event));
      from = undefined;
      if (cell.w < 2 || cell.h < 2) return;
      if (cell.w > 512 || cell.h > 512) return message('Drag an area up to 512 pixels wide and tall.', true);
      const { pixels } = readCell(sheet, cell);
      if (!pixels.some((v, i) => i % 4 === 3 && v >= 32)) return message('That area is empty.', true);
      pick([cell]);
    });
    canvas.addEventListener('pointercancel', () => { from = undefined; });
    const scroll = element('div', undefined, 'sheet-map-scroll');
    scroll.append(canvas);
    return scroll;
  }
  function showBlock() {
    block = sheet.blocks[Number(blockChoice.value)];
    if (!block) {
      gallery.replaceChildren(element('small', 'Drag a box around any area to add it as a pose.'), wholeSheet());
      return;
    }
    const { rows } = block;
    gallery.replaceChildren(...rows.map((cells, r) => {
      const row = element('div', undefined, 'mixer-row');
      const heading = element('div', undefined, 'layer-heading');
      heading.append(element('small', 'Row ' + (r + 1) + ' · ' + cells.length + (cells.length === 1 ? ' pose' : ' poses')),
        button('Use row', () => pick(cells, true), 'text-button'));
      const strip = element('div', undefined, 'smart-strip');
      strip.append(...cells.map((cell, i) => poseButton(cell, i, r)));
      row.append(heading, strip);
      return row;
    }));
    gallery.scrollTop = 0;
    refresh();
  }
  function showSheet(next) {
    sheet = next;
    tabs.replaceChildren(...sheets.map(item => {
      const tab = button(item.name, () => showSheet(item));
      tab.setAttribute('aria-pressed', String(item === sheet));
      return tab;
    }));
    if (!sheet) { refresh(); return; }
    tabs.append(button('Close sheet', () => { dropSheet(sheet); picks = picks.filter(p => p.sheet !== sheet); showSheet(sheets[0]); }, 'text-button'));
    blockChoice.replaceChildren(...[...sheet.blocks.map((b, i) => [i, blockName(sheet, b)]), ['map', 'Whole sheet, drag to select']].map(([value, name]) => {
      const option = element('option', name);
      option.value = value;
      return option;
    }));
    const preset = findPreset(sheet, slot);
    quick.hidden = !preset;
    if (preset) {
      const count = Object.keys(preset.moves).length;
      quick.replaceChildren(element('strong', 'Recognised: ' + preset.name),
        element('span', 'Set up ' + count + ' animations in one go' + (preset.block.overlay ? ', with the helmet or cape on its own layer' : '') + '. You can swap parts afterwards.'),
        button('Set up all animations', () => {
          const { layers } = read();
          if (layers.some(l => l.locked)) return message('Unlock all layers before replacing whole animations.', true);
          try {
            const made = applyPreset(preset, sheet, read(), sheet.name);
            packFrames(made.states);
            commit({ ...made, state: Object.keys(preset.moves)[0] });
            picks = [];
            target.value = read().state;
            showTargets();
            place.value = 'front';
            refresh();
            message(count + ' animations set up from ' + sheet.name + '. Swap parts below, or choose Done to see them.');
          } catch (error) { message(error.message, true); }
        }, 'primary'));
    }
    if (preset) blockChoice.value = sheet.blocks.indexOf(preset.block);
    showBlock();
    refresh();
  }

  async function addFiles(files) {
    let last;
    for (const upload of files) {
      message('Reading ' + upload.name + '…');
      await new Promise(resolve => setTimeout(resolve));
      try {
        last = keepSheet(upload.name, await readSheet(upload));
        if (!dialog.isConnected) return;
        message(last.name + ' · ' + last.count + ' poses' + (last.palettes.length ? ' and ' + last.palettes.length + ' palettes' : '') + ' found.');
      } catch (error) { message(upload.name + ' · ' + error.message, true); }
    }
    if (last) {
      const { text, bad } = { text: status.textContent, bad: status.className === 'check-error' };
      showSheet(last);
      message(text, bad);
    }
  }

  // Cutting with the pointer.
  let trace;
  const cutPoint = event => {
    const box = cutCanvas.getBoundingClientRect();
    const view = cutView(picks[editing].cell);
    // The canvas is letterboxed inside its element by object-fit.
    const scale = Math.min(box.width / cutCanvas.width, box.height / cutCanvas.height);
    const px = (event.clientX - box.left - (box.width - cutCanvas.width * scale) / 2) / scale / view.zoom;
    const py = (event.clientY - box.top - (box.height - cutCanvas.height * scale) / 2) / scale / view.zoom;
    return [view.x + Math.max(0, Math.min(view.w, px)), view.y + Math.max(0, Math.min(view.h, py))];
  };
  cutCanvas.addEventListener('pointerdown', event => {
    if (!picks.length || event.button) return;
    event.preventDefault();
    if (cutMode === 'whole') { cutMode = 'box'; for (const c of cutModes) c.setAttribute('aria-pressed', String(c.dataset.mode === 'box')); }
    trace = [cutPoint(event)];
    cutCanvas.setPointerCapture(event.pointerId);
  });
  const box = ([ax, ay], [bx, by]) => {
    const l = Math.floor(Math.min(ax, bx)), t = Math.floor(Math.min(ay, by)), r = Math.ceil(Math.max(ax, bx)), b = Math.ceil(Math.max(ay, by));
    return [[l, t], [r, t], [r, b], [l, b]];
  };
  cutCanvas.addEventListener('pointermove', event => {
    if (!trace) return;
    if (cutMode === 'free') trace.push(cutPoint(event));
    else trace[1] = cutPoint(event);
    drawCut(cutMode === 'free' ? trace : box(trace[0], trace[1]));
  });
  cutCanvas.addEventListener('lostpointercapture', () => {
    if (!trace) return;
    const done = trace;
    trace = undefined;
    if (done.length > 1) outlines.set(editing && outlines.has('all') ? editing : 'all', cutMode === 'free' ? done : box(done[0], done[1]));
    refresh();
  });

  // Moving the part.
  function setOffset(next) {
    if (single.control.checked) nudges.set(player.index, next);
    else offset = next;
    x.value = next.x;
    y.value = next.y;
    update();
  }
  const currentOffset = () => single.control.checked ? nudges.get(player.index) ?? { x: 0, y: 0 } : offset;
  let grab;
  preview.addEventListener('pointerdown', event => {
    if (!picks.length || event.button) return;
    event.preventDefault();
    preview.focus();
    if (single.control.checked) { player.play(false); playButton(); }
    const bounds = preview.getBoundingClientRect();
    grab = { x: event.clientX, y: event.clientY, from: currentOffset(), scale: Math.min(bounds.width / preview.width, bounds.height / preview.height) * player.zoom };
    preview.setPointerCapture(event.pointerId);
  });
  preview.addEventListener('pointermove', event => {
    if (!grab) return;
    const next = { x: grab.from.x + Math.round((event.clientX - grab.x) / grab.scale), y: grab.from.y + Math.round((event.clientY - grab.y) / grab.scale) };
    const now = currentOffset();
    if (next.x !== now.x || next.y !== now.y) setOffset(next);
  });
  preview.addEventListener('lostpointercapture', () => { grab = undefined; });
  preview.addEventListener('keydown', event => {
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!delta || !picks.length) return;
    event.preventDefault();
    const now = currentOffset();
    setOffset({ x: now.x + delta[0], y: now.y + delta[1] });
  });
  for (const control of [x, y]) control.addEventListener('change', () => {
    const next = { x: x.valueAsNumber, y: y.valueAsNumber };
    if (Number.isInteger(next.x) && Number.isInteger(next.y)) setOffset(next);
  });
  single.control.addEventListener('change', () => {
    if (single.control.checked) { player.play(false); playButton(); }
    const now = currentOffset();
    x.value = now.x; y.value = now.y;
  });
  flip.control.addEventListener('change', update);
  withOverlay.control.addEventListener('change', update);
  stretch.control.addEventListener('change', update);
  invert.control.addEventListener('change', () => { drawCut(); update(); });
  ticks.addEventListener('input', () => { if (ticks.checkValidity() && ticks.value) update(); });
  place.addEventListener('change', refresh);
  target.addEventListener('change', () => {
    nudges.clear();
    ticks.value = defaultTicks[formStates.get(target.value)?.base ?? target.value] ?? 6;
    refresh();
  });
  blockChoice.addEventListener('change', showBlock);
  file.addEventListener('change', () => { addFiles([...file.files]); file.value = ''; });
  dialog.addEventListener('dragover', event => event.preventDefault());
  dialog.addEventListener('drop', event => { event.preventDefault(); addFiles([...event.dataTransfer.files]); });
  dialog.addEventListener('close', () => { player.stop(); dialog.remove(); });
  document.body.append(dialog);
  dialog.showModal();
  showTargets();
  const { states } = read();
  if (![...states.values()].some(frames => frames.some(f => f.cels.some(p => p?.some((v, i) => i % 4 === 3 && v))))) place.value = 'base';
  showSheet(start ?? sheets.at(-1));
}
