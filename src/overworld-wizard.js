import { animationIssues, parseAnimation } from './animation.js';
import { acceptedImages, loadRaster } from './image-import.js';
import { field, input, modal, select } from './creation-ui.js';
import { atlas, canvas, cutDrawing, mannequin } from './pose-kit.js';
import { getAnimation } from './project.js';
import { backgroundKey } from './smart-sheet.js';
import { makeFrames, poseLabel } from './sprite-frames.js';
import { decodeImage } from './starter.js';
import { button, element } from './ui.js';
import { directions, generateWalker, walkerLayers, walkerSource } from './overworld.js';
import { animationFrame, walkingMap } from './walking-map.js';
import { bitmap } from './frame-player.js';

function pixels(c) {
  return c.getContext('2d').getImageData(0, 0, c.width, c.height);
}

async function readSheet(project, slot, idleOnly = false) {
  const image = await decodeImage(project.assets[slot].data);
  const source = getAnimation(project, slot, image);
  const parsed = parseAnimation(source);
  if (idleOnly) {
    const name = slot === 'battle' ? 'CHARACTER_IDLE' : 'IDLE_D';
    const frame = parsed.states.get(name)?.find((f) => !f.blank);
    if (!frame || ![frame.w, frame.h].every((n) => Number.isInteger(n) && n > 0 && n <= 2048)) {
      throw new Error('No standing frame found. Try another source or upload a drawing.');
    }
    const c = canvas(frame.w, frame.h),
      target = c.getContext('2d');
    target.translate(frame.flipX ? frame.w : 0, frame.flipY ? frame.h : 0);
    target.scale(frame.flipX ? -1 : 1, frame.flipY ? -1 : 1);
    target.drawImage(image, frame.x, frame.y, frame.w, frame.h, 0, 0, frame.w, frame.h);
    return pixels(c);
  }
  const { errors } = animationIssues(slot, parsed, image.width, image.height);
  if (errors.length) throw new Error(errors[0] + ' Check your overworld animation or use the wizard.');
  const ctx = canvas(image.width, image.height).getContext('2d');
  ctx.drawImage(image, 0, 0);
  return makeFrames(source, (x, y, w, h) => ctx.getImageData(x, y, w, h).data);
}

export async function testOverworld(project) {
  const states = await readSheet(project, 'overworld');
  const dialog = modal('Walking test map');
  const panel = element('div', undefined, 'kit-controls');
  const stage = element('div', undefined, 'kit-stage');
  const body = element('div', undefined, 'kit-body');
  body.append(panel, stage);
  dialog.append(
    element('h2', 'Walking test map'),
    body,
    button('Close map', () => dialog.close()),
  );
  const stop = walkingMap(dialog, panel, stage, states);
  dialog.addEventListener('close', stop, { once: true });
  const walk = states.get('WALK_D'),
    front = walk[0],
    back = states.get('WALK_U')[0];
  const same = (f) =>
    f.flipX === front.flipX &&
    f.flipY === front.flipY &&
    f.w === front.w &&
    f.h === front.h &&
    f.pixels.every((c, i) => c === front.pixels[i]);
  const still = walk.every(same);
  if (still || same(back)) {
    panel.append(
      element(
        'p',
        still
          ? 'The down walk uses one picture. Your Navi may slide. Try the Overworld wizard.'
          : 'Up and down start with the same picture. Use the Overworld wizard to make separate views.',
        'walk-note',
      ),
    );
  }
}

function gallery(stage, getStates) {
  const controls = element('div', undefined, 'button-row');
  const action = select(
    [
      ['IDLE', 'Stand'],
      ['WALK', 'Walk'],
      ['RUN', 'Run'],
    ],
    'WALK',
  );
  const grid = element('div', undefined, 'walk-angles');
  const painted = new WeakMap();
  const cards = directions.map((direction) => {
    const c = canvas(45, 46);
    const label = poseLabel('WALK_' + direction).slice(5);
    const cell = element('div');
    cell.append(c, element('small', label));
    grid.append(cell);
    return { c, direction };
  });
  let paused = matchMedia('(prefers-reduced-motion: reduce)').matches,
    time = 0,
    last,
    request;
  const pause = button(paused ? 'Play' : 'Pause', () => {
    paused = !paused;
    pause.textContent = paused ? 'Play' : 'Pause';
  });
  controls.append(field('Motion', action), pause);
  stage.append(
    grid,
    controls,
    element(
      'small',
      'Inspect all eight angles here. You can refine individual frames later in Draw overworld sprite sheet.',
    ),
  );
  function paint(now) {
    if (!paused) time += (now - (last ?? now)) * 0.06;
    last = now;
    for (const { c, direction } of cards) {
      const frame = animationFrame(getStates().get(action.value + '_' + direction), time);
      if (painted.get(c) !== frame) {
        c.getContext('2d').putImageData(new ImageData(frame.pixels, frame.w, frame.h), 0, 0);
        painted.set(c, frame);
      }
    }
    request = requestAnimationFrame(paint);
  }
  paint(performance.now());
  return () => cancelAnimationFrame(request);
}

export function overworldWizard(project, apply) {
  const dialog = modal('Overworld wizard');
  const progress = element('div', undefined, 'kit-steps walk-steps');
  const titles = ['Choose a drawing', 'Check the angles', 'Walk around'];
  const heading = element('h2');
  const panel = element('div', undefined, 'kit-controls');
  const stage = element('div', undefined, 'kit-stage');
  const body = element('div', undefined, 'kit-body');
  const footer = element('div', undefined, 'smart-footer');
  const status = element('p', '', 'check-error');
  status.setAttribute('role', 'alert');
  let page = 0,
    raw,
    drawing,
    source,
    states,
    stop,
    revision = 0;
  let lastDrawing, lastChin;
  const back = button('Back', () => {
    page--;
    render();
  });
  const next = button(
    'Generate angles',
    () => {
      try {
        if (page === 2) {
          if (
            project.assets.overworld &&
            !confirm('Replace the current overworld artwork, layers and animation? Battle art will stay the same.')
          )
            return;
          apply(atlas(states, 'overworld', walkerLayers));
          dialog.close();
        } else {
          if (!page) {
            if (drawing !== lastDrawing || lastChin !== chin.value) {
              source = walkerSource(drawing, chin.valueAsNumber);
              for (const [key, picker] of Object.entries(pickers)) picker.value = source[key];
              lastDrawing = drawing;
              lastChin = chin.value;
            }
            generate();
          }
          page++;
          render();
        }
      } catch (error) {
        status.textContent = error.message;
      }
    },
    'primary',
  );
  footer.append(
    button('Cancel', () => dialog.close(), 'text-button'),
    status,
    back,
    next,
  );
  body.append(panel, stage);
  dialog.append(progress, heading, body, footer);
  dialog.addEventListener(
    'close',
    () => {
      revision++;
      stop?.();
    },
    { once: true },
  );

  const options = [];
  if (project.assets.battle) options.push(['battle', 'Battle idle']);
  if (project.assets.overworld) options.push(['overworld', 'Current overworld · facing down']);
  options.push(['sample', 'Practice character']);
  const choice = select(options, options[0][0]);
  const file = input('file', '', { accept: acceptedImages, hidden: true });
  file.setAttribute('aria-label', 'Overworld drawing');
  const chin = input('range', 43, { min: 20, max: 68 });
  const cut = input('checkbox', '', { checked: true });
  const preview = canvas(120, 90);
  preview.className = 'kit-display walk-source';
  preview.setAttribute('aria-label', 'Drawing with chin guide');
  function guide() {
    if (!drawing) return;
    const { box } = walkerSource(drawing, chin.valueAsNumber);
    const ctx = preview.getContext('2d');
    const scale = Math.min(76 / box.h, 106 / box.w);
    const x = Math.round(60 - (box.w * scale) / 2);
    ctx.clearRect(0, 0, 120, 90);
    ctx.drawImage(
      bitmap(drawing),
      box.x,
      box.y,
      box.w,
      box.h,
      x,
      7,
      Math.round(box.w * scale),
      Math.round(box.h * scale),
    );
    ctx.fillStyle = '#6cf5d4';
    ctx.fillRect(6, Math.round(7 + Math.round((box.h * chin.valueAsNumber) / 100) * scale), 108, 1);
  }
  function prepare() {
    const image = cutDrawing(raw, cut.checked ? backgroundKey(raw) : null, 45, 64, 'pixel');
    drawing = { w: image.width, h: image.height, pixels: pixels(image).data };
    guide();
    next.disabled = false;
    status.textContent = '';
  }
  function fail(message) {
    drawing = null;
    next.disabled = true;
    preview.getContext('2d').clearRect(0, 0, 120, 90);
    status.textContent = message;
  }
  let uploaded;
  async function load(upload) {
    const id = ++revision;
    next.disabled = cut.disabled = true;
    raw = drawing = null;
    preview.getContext('2d').clearRect(0, 0, 120, 90);
    try {
      let image;
      if (upload) {
        image = pixels((await loadRaster(upload)).canvas);
        if (revision !== id) return;
        uploaded = image;
        if (!choice.querySelector('[value=upload]')) choice.add(new Option('My drawing', 'upload'));
        choice.value = 'upload';
      } else if (choice.value === 'upload') image = uploaded;
      else if (choice.value === 'sample') image = pixels(mannequin());
      else image = await readSheet(project, choice.value, true);
      if (revision !== id) return;
      raw = image;
      cut.disabled = false;
      prepare();
    } catch (e) {
      if (id === revision) fail(e.message);
    }
  }
  choice.onchange = () => load();
  file.onchange = () => {
    if (file.files[0]) load(file.files[0]);
    file.value = '';
  };
  cut.onchange = () => {
    try {
      prepare();
    } catch (e) {
      fail(e.message);
    }
  };
  chin.oninput = guide;
  const pickers = {
    shell: input('color', '#6271ed'),
    suit: input('color', '#36528b'),
    light: input('color', '#70f7e1'),
  };
  const size = select(
    [
      [30, 'Small'],
      [34, 'Medium'],
      [38, 'Tall'],
    ],
    34,
  );
  const face = select(
    [
      ['drawing', 'Use my face'],
      ['visor', 'Add a visor'],
    ],
    'drawing',
  );
  function generate() {
    for (const [key, picker] of Object.entries(pickers)) source[key] = picker.value;
    states = generateWalker(source, { size: Number(size.value), visor: face.value === 'visor' });
  }
  for (const picker of [...Object.values(pickers), size, face]) picker.oninput = generate;

  function render() {
    stop?.();
    stop = null;
    panel.replaceChildren();
    stage.replaceChildren();
    progress.replaceChildren(
      ...titles.map((text, i) => {
        const step = element('span', i + 1 + ' · ' + text);
        if (page === i) step.setAttribute('aria-current', 'step');
        return step;
      }),
    );
    status.textContent = '';
    back.hidden = page === 0;
    heading.textContent = ['Start with a standing pose', 'Make it yours', 'Walking test map'][page];
    next.textContent = ['Generate angles', 'Try walking', 'Apply overworld'][page];
    if (page === 0) {
      const label = element('label', undefined, 'checkbox');
      label.append(cut, element('span', 'Remove plain background'));
      panel.append(
        element('p', 'Use a single full-body drawing. A front view with visible feet works best.', 'muted'),
        field('Start from', choice),
        file,
        button('Upload a drawing', () => file.click()),
        label,
        field('Chin guide', chin),
      );
      stage.append(
        preview,
        element('small', 'Move the mint line just under the chin. Everything above it becomes the face and head.'),
      );
    } else if (page === 1) {
      const palette = element('div', undefined, 'walk-palette');
      palette.append(field('Armour', pickers.shell), field('Suit', pickers.suit), field('Lights', pickers.light));
      panel.append(
        element(
          'p',
          'The Studio fits your face and colours to a small animated suit. It estimates the sides and back. Try a visor if your drawing faces sideways.',
          'muted',
        ),
        field('Face', face),
        field('Size', size),
        palette,
      );
      stop = gallery(stage, () => states);
    } else {
      stop = walkingMap(dialog, panel, stage, states);
      panel.append(
        element('small', 'Apply updates only the overworld. Save your project afterwards to keep the editable layers.'),
      );
    }
    dialog.scrollTop = 0;
  }
  render();
  load();
}
