import { angles, jointEditor } from './walker-rig.js';
import {
  chooseReference,
  detectJoints,
  isolateSprite,
  originalLayers,
  originalWalker,
  restoreRig,
  saveRig,
} from './original-walker.js';
import { animationIssues, parseAnimation } from './animation.js';
import { acceptedImages, loadRaster } from './image-import.js';
import { field, input, modal, select } from './creation-ui.js';
import { atlas, canvas, cutDrawing, mannequin } from './pose-kit.js';
import { getAnimation, hasStillOverworld } from './project.js';
import { backgroundKey, removeBackground, trimStrayPixels } from './smart-sheet.js';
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

export async function testOverworld(project, repair) {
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
  if (repair && hasStillOverworld(project)) {
    panel.append(
      button(
        'Repair overworld',
        () => {
          dialog.close();
          repair();
        },
        'primary',
      ),
    );
  }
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

function gallery(stage, getStates, views) {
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
    cell.append(c, element('small', views ? label + ' · ' + chooseReference(views, direction).kind : label));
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
        c.width = frame.w;
        c.height = frame.h;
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
  const mode = select(
    [
      ['original', 'Preserve original'],
      ['classic', 'Classic Navi'],
      ['chibi', 'Chibi'],
    ],
    'original',
  );
  const preserve = () => mode.value === 'original';
  const saved = project.assets.overworld?.studio?.rig;
  const hasRig = !!restoreRig(saved);
  const facing = select(angles, 'D');
  const strength = input('range', 100, { min: 60, max: 125, step: 5 });
  let pose, views, base, lastMode, cleaned;
  const sourceNote = element('small');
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
    page -= page === 2 && !preserve() ? 2 : 1;
    render();
  });
  const next = button(
    'Generate angles',
    () => {
      try {
        if (page === 3) {
          if (
            project.assets.overworld &&
            !confirm('Replace the current overworld artwork, layers and animation? Battle art will stay the same.')
          )
            return;
          const result = atlas(states, 'overworld', preserve() ? originalLayers : walkerLayers);
          if (preserve()) result.asset.studio.rig = saveRig(views, base, strength.valueAsNumber / 100);
          apply(result);
          dialog.close();
        } else {
          if (!page && preserve()) {
            if (!views) {
              base = facing.value;
              views = new Map([[base, { pose, joints: detectJoints(pose) }]]);
            }
            page = 1;
          } else if (page <= 1) {
            if (!preserve() && (drawing !== lastDrawing || lastChin !== chin.value || lastMode !== mode.value)) {
              source = walkerSource(drawing, chin.valueAsNumber);
              headSize.value = mode.value === 'chibi' ? 48 : Math.min(34, source.headPercent);
              for (const [key, picker] of Object.entries(pickers)) picker.value = source[key];
              lastDrawing = drawing;
              lastChin = chin.value;
              lastMode = mode.value;
            }
            generate();
            page = 2;
          } else page = 3;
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

  const options = hasRig ? [['saved', 'Saved original and joints']] : [];
  if (project.assets.battle) options.push(['battle', 'Battle idle']);
  if (project.assets.overworld) options.push(['overworld', 'Current overworld sprite']);
  options.push(['sample', 'Practice character']);
  const choice = select(options, hasRig ? 'saved' : hasStillOverworld(project) ? 'overworld' : options[0][0]);
  const file = input('file', '', { accept: acceptedImages, hidden: true });
  file.setAttribute('aria-label', 'Overworld drawing');
  const chin = input('range', 43, { min: 20, max: 68 });
  const cut = input('checkbox', '', { checked: true });
  const clean = input('checkbox', '', { checked: true });
  const cleanup = element('label', undefined, 'checkbox');
  cleanup.append(clean, element('span', 'Ignore distant stray pixels'));
  cleanup.hidden = true;
  const preview = canvas(120, 90);
  preview.className = 'kit-display walk-source';
  preview.setAttribute('aria-label', 'Drawing with chin guide');
  function guide() {
    if (!drawing) return;
    const image = preserve() ? pose : drawing;
    const box = preserve() ? { x: 0, y: 0, w: pose.w, h: pose.h } : walkerSource(drawing, chin.valueAsNumber).box;
    preview.setAttribute('aria-label', preserve() ? 'Original sprite' : 'Drawing with chin guide');
    sourceNote.textContent = preserve()
      ? pose.w + ' × ' + pose.h + ' px · Match the direction to your picture. The first standing frame keeps this pose.'
      : 'Move the mint line just under the chin. The Studio fits this head to a new animated suit.';
    const ctx = preview.getContext('2d');
    const scale = Math.min(76 / box.h, 106 / box.w);
    const x = Math.round(60 - (box.w * scale) / 2);
    ctx.clearRect(0, 0, 120, 90);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(
      bitmap(image),
      box.x,
      box.y,
      box.w,
      box.h,
      x,
      7,
      Math.round(box.w * scale),
      Math.round(box.h * scale),
    );
    if (preserve()) return;
    ctx.fillStyle = '#6cf5d4';
    ctx.fillRect(6, Math.round(7 + Math.round((box.h * chin.valueAsNumber) / 100) * scale), 108, 1);
  }
  function prepare() {
    const keyed = choice.value !== 'saved' && cut.checked ? removeBackground(raw, backgroundKey(raw), 45) : raw;
    const trimmed = choice.value === 'saved' ? keyed : trimStrayPixels(keyed);
    cleanup.hidden = trimmed === keyed;
    pose = views = null;
    cleaned = clean.checked ? trimmed : keyed;
    if (choice.value === 'saved') {
      views = restoreRig(saved);
      facing.value = base = saved.base;
      strength.value = saved.strength * 100;
      pose = views.get(base).pose;
    }
    prepareStyle();
  }
  function prepareStyle() {
    if (preserve()) {
      pose ??= isolateSprite(cleaned);
      drawing = pose;
    } else {
      const image = cutDrawing(cleaned, null, 0, 64, 'pixel');
      drawing = { w: image.width, h: image.height, pixels: pixels(image).data };
    }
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
    cleanup.hidden = true;
    raw = drawing = pose = views = null;
    preview.getContext('2d').clearRect(0, 0, 120, 90);
    try {
      let image;
      if (upload) {
        image = pixels((await loadRaster(upload)).canvas);
        if (revision !== id) return;
        uploaded = image;
        if (!choice.querySelector('[value=upload]')) choice.add(new Option('My drawing', 'upload'));
        choice.value = 'upload';
      } else if (choice.value === 'saved') {
        const { w, h, pixels } = restoreRig(saved).get(saved.base).pose;
        image = new ImageData(pixels, w, h);
      } else if (choice.value === 'upload') image = uploaded;
      else if (choice.value === 'sample') image = pixels(mannequin());
      else image = await readSheet(project, choice.value, true);
      if (revision !== id) return;
      raw = image;
      cut.disabled = choice.value === 'saved';
      prepare();
    } catch (e) {
      if (id === revision) fail(e.message);
    }
  }
  choice.onchange = () => load();
  facing.onchange = () => {
    if (!views) return;
    const main = views.get(base);
    if (facing.value === base) return;
    if (views.has(facing.value)) {
      status.textContent = 'Remove the extra drawing for that view first.';
      facing.value = base;
      return;
    }
    views.delete(base);
    base = facing.value;
    views.set(base, main);
    status.textContent = '';
  };
  mode.onchange = () => {
    render();
    if (raw)
      try {
        prepareStyle();
      } catch (e) {
        fail(e.message);
      }
  };
  file.onchange = () => {
    if (file.files[0]) load(file.files[0]);
    file.value = '';
  };
  clean.onchange = cut.onchange = () => {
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
      ['drawing', 'Drawing faces forward'],
      ['right', 'Drawing faces right'],
      ['left', 'Drawing faces left'],
      ['visor', 'Add a visor'],
    ],
    'drawing',
  );
  const headSize = input('range', 34, { min: 24, max: 48 });
  const proportion = field('Head size', headSize);
  const resetHead = button(
    'Match chin guide',
    () => {
      headSize.value = source.headPercent;
      generate();
    },
    'text-button',
  );
  const proportions = element('div');
  proportions.append(proportion, resetHead);
  const stride = field('Stride', strength);
  strength.onchange = generate;
  function generate() {
    if (preserve()) {
      stride.querySelector('.field-name').textContent = 'Stride · ' + strength.value + '%';
      states = originalWalker(views, strength.valueAsNumber / 100);
      return;
    }
    const headPercent = headSize.valueAsNumber;
    proportion.querySelector('.field-name').textContent = 'Head size · ' + headPercent + '% of height';
    resetHead.disabled = headPercent === source.headPercent;
    for (const [key, picker] of Object.entries(pickers)) source[key] = picker.value;
    states = generateWalker(source, {
      size: Number(size.value),
      headPercent,
      visor: face.value === 'visor',
      facing: face.value,
    });
  }
  for (const picker of [...Object.values(pickers), size, face, headSize]) picker.oninput = generate;

  function render() {
    stop?.();
    stop = null;
    panel.replaceChildren();
    stage.replaceChildren();
    const titles = preserve() ? ['Drawing', 'Joints', 'Angles', 'Walk'] : ['Drawing', 'Angles', 'Walk'];
    progress.style.gridTemplateColumns = 'repeat(' + titles.length + ', minmax(0,1fr))';
    progress.replaceChildren(
      ...titles.map((text, i) => {
        const step = element('span', i + 1 + ' · ' + text);
        if ((preserve() || !page ? page : page - 1) === i) step.setAttribute('aria-current', 'step');
        return step;
      }),
    );
    status.textContent = '';
    back.hidden = page === 0;
    heading.textContent = ['Start with a standing pose', 'Check the joints', 'Check the angles', 'Walking test map'][
      page
    ];
    next.textContent = [
      preserve() ? 'Check joints' : 'Generate angles',
      'Generate angles',
      'Try walking',
      'Apply overworld',
    ][page];
    if (page === 0) {
      const label = element('label', undefined, 'checkbox');
      label.append(cut, element('span', 'Remove plain background'));
      panel.append(
        field('Animation style', mode),
        element(
          'small',
          preserve()
            ? 'Move the parts of one full-body drawing. Use a pose with both feet visible.'
            : mode.value === 'classic'
              ? 'Fit the head to a classic animated suit.'
              : 'Give the animated suit an oversized head.',
        ),
        field('Start from', choice),
        file,
        button('Upload a drawing', () => file.click()),
        label,
        cleanup,
        preserve() ? field('Drawing faces', facing) : field('Chin guide', chin),
      );
      stage.append(preview, sourceNote);
    } else if (page === 1) {
      stop = jointEditor({ panel, stage, views, base, status, back, next });
    } else if (page === 2 && preserve()) {
      panel.append(
        element(
          'p',
          'Drawn views use your original poses. Mirrored views flip a drawing. Estimated views approximate missing details.',
          'muted',
        ),
        stride,
        element('small', 'Go back to add a drawing for any angle that looks off.'),
      );
      stop = gallery(stage, () => states, views);
    } else if (page === 2) {
      const palette = element('div', undefined, 'walk-palette');
      palette.append(field('Armour', pickers.shell), field('Suit', pickers.suit), field('Lights', pickers.light));
      panel.append(
        element(
          'p',
          'Choose which way the original drawing faces. The Studio fits its head to an animated suit and estimates hidden angles.',
          'muted',
        ),
        field('Face', face),
        field('Size', size),
        proportions,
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
