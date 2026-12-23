import { acceptedImages, loadRaster } from './image-import.js';
import { backgroundKey, detectRows, fitRows, poseBounds, prepareClip, removeBackground, suggestedOrder, typicalHeight } from './smart-sheet.js';
import { colorHex, poseLabel, rgba } from './sprite-frames.js';
import { battleStates } from './animation.js';
import { keepSheet, readSheet } from './sprite-library.js';
import { button, element } from './ui.js';

function field(title, control) {
  const label = element('label', undefined, 'field');
  control.setAttribute('aria-label', title);
  label.append(element('span', title, 'field-name'), control);
  return label;
}

function number(value, min, max) {
  const input = element('input');
  Object.assign(input, { type: 'number', value, min, max });
  return input;
}

function toggle(title, checked) {
  const input = element('input');
  input.type = 'checkbox';
  input.checked = checked;
  const label = element('label', undefined, 'checkbox');
  label.append(input, element('span', title));
  return { label, input };
}

function bitmap(frame) {
  const canvas = element('canvas');
  canvas.width = frame.w;
  canvas.height = frame.h;
  canvas.getContext('2d').putImageData(new ImageData(frame.pixels, frame.w, frame.h), 0, 0);
  return canvas;
}

const resizeStyles = [
  ['smooth', 'Smooth', 'Blends nearby colours and keeps soft edges.'],
  ['nearest', 'Nearest pixel', 'Picks one source pixel. Fine lines can disappear.'],
  ['pixel', 'Pixel art', 'Sharpens outlines and shares up to 32 colours across moves.'],
];

function compareResizing(image, rows, clips, height, style, apply) {
  const dialog = element('dialog', undefined, 'smart-importer resize-compare');
  dialog.setAttribute('aria-label', 'Compare resizing');
  const heading = element('div', undefined, 'smart-heading');
  const frame = element('select');
  const size = number(height.valueAsNumber, 8, 192);
  rows.forEach((row, i) => row.forEach((_, j) => {
    const move = clips[i].select.selectedOptions[0].textContent;
    const option = element('option', move + ' · Frame ' + (j + 1));
    option.value = i + ',' + j;
    frame.append(option);
  }));
  heading.append(element('h2', 'Compare resizing'), field('Preview pose', frame), field('Height (px)', size));
  const panels = element('div', undefined, 'resize-panels');
  const note = element('small');
  const footer = element('div', undefined, 'smart-footer');
  footer.append(note, button('Cancel', () => dialog.close()));
  dialog.append(heading, panels, footer);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  dialog.showModal();

  const originalHeight = typicalHeight(rows);
  let results;
  function render() {
    const [row, index] = frame.value.split(',').map(Number);
    panels.replaceChildren();
    const samples = results.map(({ frames }) => frames?.[row][index]);
    const boxes = samples.map(sample => sample && poseBounds(sample));
    const panelWidth = panels.clientWidth / (matchMedia('(max-width: 720px)').matches ? 1 : 3);
    const zoom = Math.max(1, Math.min(10, ...boxes.filter(Boolean).map(p =>
      Math.floor(Math.min((panelWidth - 40) / p.w, 280 / p.h)))));
    results.forEach(({ mode, title, description, error }, i) => {
      const panel = element('div', undefined, 'resize-panel');
      const sample = samples[i];
      const label = element('h3', title);
      if (mode === style.value && size.value === height.value) label.append(element('span', 'Current'));
      panel.append(label, element('small', description));
      if (sample) {
        const large = element('div', undefined, 'resize-zoom');
        // Ignore the blank space reserved for weapons in other poses.
        const { x, y, w, h } = boxes[i];
        const canvas = element('canvas');
        canvas.width = w * zoom;
        canvas.height = h * zoom;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        const pixels = bitmap(sample);
        ctx.drawImage(pixels, x, y, w, h, 0, 0, canvas.width, canvas.height);
        large.append(canvas);
        const actual = element('div', undefined, 'resize-actual');
        actual.append(pixels);
        panel.append(large, actual, button('Use ' + title, () => {
          style.value = mode;
          height.value = size.value;
          dialog.close();
          apply();
        }, 'primary'));
      } else {
        panel.append(element('p', error, 'check-error'));
      }
      panels.append(panel);
    });
    note.textContent = samples.some(Boolean)
      ? zoom + '× zoom above · Actual pixels below. Your choice applies to all rows.'
      : 'Try a different height.';
    if (samples.some(Boolean) && size.valueAsNumber >= originalHeight) {
      note.textContent = 'At original size or larger, all styles preserve the source pixels.';
    }
  }
  function resize() {
    // Use the same shared scale and palette as the final import, including
    // the other rows, even when previewing a single pose.
    results = resizeStyles.map(([mode, title, description]) => {
      try {
        return { mode, title, description, frames: fitRows(image, rows, size.valueAsNumber, mode) };
      } catch (error) {
        return { mode, title, description, error: error.message };
      }
    });
    render();
  }
  frame.addEventListener('change', render);
  size.addEventListener('input', resize);
  resize();
  const observer = new ResizeObserver(() => {
    if (dialog.open && width !== panels.clientWidth) render();
    width = panels.clientWidth;
  });
  let width = panels.clientWidth;
  observer.observe(panels);
  dialog.addEventListener('close', () => observer.disconnect());
}

export function openSmartImporter({ states, formStates, openMixer, commit }) {
  const dialog = element('dialog', undefined, 'smart-importer');
  dialog.setAttribute('aria-labelledby', 'smart-title');
  const title = element('h2', 'Smart Sprite Sheet Importer');
  title.id = 'smart-title';
  const file = element('input');
  Object.assign(file, { type: 'file', accept: acceptedImages, hidden: true });
  file.setAttribute('aria-label', 'Smart sheet image');
  const choose = button('Choose sprite sheet', () => file.click(), 'primary');
  const head = element('div', undefined, 'smart-heading');
  head.append(title, file, choose);
  const drop = element('div', undefined, 'smart-drop');
  drop.append(element('h2', 'Drop your battle sheet here'),
    element('p', 'Use a PNG, JPEG or WebP up to 2048 × 2048 pixels and 4 MiB. Leave a gap between poses. Larger game sheets open in the Sprite Mixer.'),
    element('p', 'We’ll find the sprites, remove a plain background and suggest a move for each row. You can change every choice.', 'muted'));
  const body = element('div', undefined, 'smart-body');
  body.hidden = true;
  const left = element('div', undefined, 'smart-source');
  const summary = element('h3');
  const overview = element('canvas', undefined, 'smart-overview');
  overview.setAttribute('aria-label', 'Detected poses on the cleaned sprite sheet');
  const height = number(40, 8, 192);
  const key = element('input');
  key.type = 'color';
  const remove = toggle('Remove background', true);
  const tolerance = element('input');
  Object.assign(tolerance, { type: 'range', min: 0, max: 100, value: 50 });
  const style = element('select');
  for (const [mode, title] of resizeStyles) {
    const option = element('option', title);
    option.value = mode;
    style.append(option);
  }
  const compare = button('Compare resizing', () => {
    compareResizing(cleaned, detectedRows, clips, height, style, () => scan());
  });
  const grid = toggle('Use a fixed grid', false);
  const columns = number(4, 1, 128);
  const lines = number(5, 1, 128);
  const layout = element('div', undefined, 'smart-fields');
  layout.append(field('Columns', columns), field('Rows', lines));
  const settings = element('div', undefined, 'smart-fields');
  settings.append(field('Navi height (px)', height), field('Resize style', style), compare, remove.label, field('Background colour', key),
    field('Colour tolerance', tolerance), grid.label);
  left.append(summary, overview, settings, layout,
    element('small', '40 px fits a typical battle pose. If sprites touch, try a fixed grid. Use the colour setting to protect green details.'));
  const right = element('div', undefined, 'smart-moves');
  const gallery = element('div', undefined, 'smart-gallery');
  const playback = element('div', undefined, 'button-row');
  const markers = toggle('Show attachment points', false);
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pause = button('', () => { playing = !playing; updatePlay(); });
  function updatePlay() { pause.textContent = playing ? 'Pause previews' : 'Play previews'; }
  updatePlay();
  playback.append(pause, markers.label);
  right.append(element('h3', 'Check each move'), element('small', 'Suggestions follow a common row order. Pick a move or skip the row. Click a frame to inspect it. 60 ticks = 1 second.'),
    playback, gallery);
  body.append(left, right);
  const footer = element('div', undefined, 'smart-footer');
  const status = element('p', '', 'muted');
  status.setAttribute('role', 'status');
  const apply = button('Import into Workshop', () => {
    if (!validate()) return;
    try {
      const selected = clips.filter(clip => clip.select.value);
      commit(selected.map(clip => [clip.select.value, clip.frames]));
      dialog.close();
    } catch (error) { message(error.message, true); }
  }, 'primary');
  apply.disabled = true;
  footer.append(status, button('Cancel', () => dialog.close()), apply);
  dialog.append(head, drop, body, footer);
  let source, cleaned, detectedRows, clips = [], lastGood = [], loading = 0;
  function message(text, error = false) {
    status.textContent = text;
    status.className = error ? 'check-error' : 'muted';
  }
  function validate() {
    apply.disabled = true;
    const selected = clips.filter(clip => clip.select.value);
    if (!selected.length) { message('Choose at least one move to import.', true); return false; }
    if (selected.some(c => !c.ticks.checkValidity() || !c.ticks.value)) {
      message('Choose 1 to 600 ticks for each pose.', true);
      return false;
    }
    if (new Set(selected.map(c => c.select.value)).size !== selected.length) {
      message('Two rows use the same move. Change one or select Skip row.', true);
      return false;
    }
    apply.disabled = false;
    const n = selected.reduce((total, c) => total + c.frames.length, 0);
    message(n + ' frames · Replaces selected moves across layers. Undo is available before Apply artwork.');
    return true;
  }

  function renderFrame(clip) {
    const pose = clip.frames[clip.index];
    const zoom = clip.zoom;
    const ctx = clip.canvas.getContext('2d');
    ctx.clearRect(0, 0, clip.canvas.width, clip.canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(clip.images[clip.index], 0, 0, clip.canvas.width, clip.canvas.height);
    if (markers.input.checked) {
      const mark = (x, y, colour) => {
        ctx.strokeStyle = colour;
        ctx.lineWidth = Math.max(1, zoom / 2);
        ctx.strokeRect((x - .5) * zoom, (y - .5) * zoom, zoom * 2, zoom * 2);
      };
      mark(pose.originx, pose.originy, '#ffcd52');
      for (const point of pose.points.values()) mark(point.x, point.y, '#4dffde');
    }
    for (const [i, child] of [...clip.strip.children].entries()) child.classList.toggle('current', i === clip.index);
  }
  markers.input.addEventListener('change', () => clips.forEach(renderFrame));
  let lastTime = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    const elapsed = (now - lastTime) * .06;
    lastTime = now;
    if (!playing || document.hidden) return;
    for (const clip of clips) {
      if (!clip.select.value || clip.frames.length < 2) continue;
      clip.elapsed += elapsed;
      const ticks = clip.frames[0].ticks;
      if (clip.elapsed < ticks) continue;
      clip.index = (clip.index + Math.floor(clip.elapsed / ticks)) % clip.frames.length;
      clip.elapsed %= ticks;
      renderFrame(clip);
    }
  }, 1000 / 60);

  function rowEditor(poses, i, previous) {
    const row = element('div', undefined, 'smart-row');
    const canvas = element('canvas', undefined, 'smart-player');
    canvas.setAttribute('aria-label', 'Row ' + (i + 1) + ' preview');
    const zoom = Math.max(1, Math.min(4, Math.floor(120 / poses[0].h)));
    canvas.width = poses[0].w * zoom;
    canvas.height = poses[0].h * zoom;
    const panel = element('div', undefined, 'smart-row-controls');
    const fields = element('div', undefined, 'smart-fields');
    const select = element('select');
    const suggested = suggestedOrder[i];
    const extra = 'IMPORTED_ROW_' + (i + 1);
    const keys = new Set(['', ...suggestedOrder, ...Object.keys(battleStates), ...states.keys(), extra]);
    for (const name of keys) {
      const form = formStates.get(name);
      const text = form ? form.form.name + ' · ' + poseLabel(form.base) : poseLabel(name);
      const option = element('option', name ? (name === extra && !states.has(name) ? 'New animation · Row ' + (i + 1) : text) : 'Skip row');
      option.value = name;
      select.append(option);
    }
    select.value = previous?.select.value ?? suggested ?? (states.has(extra) ? '' : extra);
    const ticks = number(previous?.ticks.value || [8, 5, 5, 5, 7][i] || 6, 1, 600);
    const strip = element('div', undefined, 'smart-strip');
    const note = element('small');
    const clip = { canvas, strip, select, ticks, zoom, elapsed: 0, index: 0 };
    function rebuild() {
      const name = formStates.get(select.value)?.base ?? select.value;
      const duration = ticks.checkValidity() && ticks.value ? ticks.valueAsNumber : 6;
      clip.frames = prepareClip(poses, name, duration);
      clip.images = clip.frames.map(bitmap);
      clip.index = clip.elapsed = 0;
      strip.replaceChildren(...clip.frames.map((pose, index) => {
        const frame = button('', () => {
          playing = false;
          updatePlay();
          clip.index = index;
          renderFrame(clip);
        });
        frame.setAttribute('aria-label', 'Row ' + (i + 1) + ' frame ' + (index + 1));
        frame.append(clip.images[index]);
        return frame;
      }));
      row.classList.toggle('skipped', !select.value);
      const repeats = clip.frames.length - poses.length;
      const point = [...clip.frames[0].points.keys()][0];
      note.textContent = !select.value ? 'This row will stay out of the import.' :
        poses.length + ' detected' + (repeats ? ' · Last pose repeated ' + repeats + '× to fit HubOS' : '') +
        (point ? ' · ' + point + ' estimated' : '');
      renderFrame(clip);
    }
    select.addEventListener('change', () => { rebuild(); validate(); });
    ticks.addEventListener('input', () => { rebuild(); validate(); });
    fields.append(field('Row ' + (i + 1) + ' move', select), field('Ticks per pose', ticks));
    panel.append(fields, strip, note);
    row.append(canvas, panel);
    gallery.append(row);
    rebuild();
    return clip;
  }

  function scan(reset = false) {
    apply.disabled = true;
    compare.disabled = true;
    const previous = reset ? [] : lastGood;
    clips = [];
    gallery.replaceChildren();
    overview.hidden = true;
    layout.hidden = !grid.input.checked;
    key.disabled = tolerance.disabled = !remove.input.checked;
    try {
      const keyed = removeBackground(source, remove.input.checked ? rgba(key.value) : null, tolerance.valueAsNumber);
      const boxes = detectRows(keyed, grid.input.checked ? { columns: columns.valueAsNumber, lines: lines.valueAsNumber } : null);
      const frames = fitRows(keyed, boxes, height.valueAsNumber, style.value);
      if (!grid.input.checked) {
        columns.value = Math.max(...boxes.map(row => row.length));
        lines.value = boxes.length;
      }
      overview.width = source.width;
      overview.height = source.height;
      const ctx = overview.getContext('2d');
      ctx.putImageData(new ImageData(keyed.data, source.width, source.height), 0, 0);
      ctx.strokeStyle = '#61e6d2';
      ctx.lineWidth = Math.max(1, source.width / 500);
      for (const b of boxes.flat()) ctx.strokeRect(b.x, b.y, b.w, b.h);
      overview.hidden = false;
      summary.textContent = boxes.flat().length + ' sprites · ' + boxes.length + ' rows · ' + source.width + ' × ' + source.height;
      clips = frames.map((poses, i) => rowEditor(poses, i, previous[i]));
      cleaned = keyed;
      detectedRows = boxes;
      compare.disabled = false;
      lastGood = clips;
      validate();
    } catch (error) {
      summary.textContent = 'Adjust the sheet settings';
      message(error.message, true);
    }
  }
  for (const control of [remove.input, style, grid.input, height, columns, lines, key, tolerance]) {
    control.addEventListener('change', () => scan());
  }
  async function read(upload) {
    if (!upload) return;
    const request = ++loading;
    apply.disabled = true;
    body.hidden = true;
    drop.hidden = false;
    lastGood = clips = [];
    message('Reading the sheet…');
    try {
      // Ripped game sheets have outlined boxes, too many poses for this view,
      // or a larger size. The mixer reads those at their original scale.
      const game = await readSheet(upload).catch(() => null);
      if (request !== loading || !dialog.open) return;
      const { width, height } = game?.image ?? {};
      if (game && (game.boxed || width > 2048 || height > 2048 || upload.size > 4 * 1024 * 1024 || game.background !== null && game.count > 128)) {
        dialog.close();
        openMixer(keepSheet(upload.name, game));
        return;
      }
      const { canvas } = await loadRaster(upload);
      if (request !== loading || !dialog.open) return;
      source = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      const detected = backgroundKey(source);
      remove.input.checked = Boolean(detected);
      key.value = detected ? colorHex(detected) : '#00ff00';
      grid.input.checked = false;
      tolerance.value = 50;
      height.value = 40;
      body.hidden = false;
      drop.hidden = true;
      choose.textContent = 'Choose another sheet';
      scan(true);
    } catch (error) {
      if (request === loading) message(error.message, true);
    }
  }
  file.addEventListener('change', () => { read(file.files[0]); file.value = ''; });
  dialog.addEventListener('dragover', event => event.preventDefault());
  dialog.addEventListener('drop', event => { event.preventDefault(); read(event.dataTransfer.files[0]); });
  dialog.addEventListener('close', () => { clearInterval(timer); dialog.remove(); });
  document.body.append(dialog);
  dialog.showModal();
}
