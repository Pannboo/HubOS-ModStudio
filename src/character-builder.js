import { acceptedImages, loadRaster } from './image-import.js';
import { backgroundKey, removeBackground, detectRows } from './smart-sheet.js';
import { elementChoices } from './elements.js';
import { moveEffects } from './navi-moves.js';
import { inspect } from './project.js';
import { colorHex, poseLabel, rgba } from './sprite-frames.js';
import {
  defaults,
  mannequin,
  rigDrawing,
  cutDrawing,
  poseFor,
  frameCanvas,
  landmarks,
  timings,
  createNavi,
  canvas,
} from './pose-kit.js';
import { button, element } from './ui.js';
import { field, select, group, input, modal } from './creation-ui.js';
import { practice } from './practice.js';
import { openSpriteWorkshop } from './sprite-workshop.js';
import { decodeImage } from './starter.js';

export function characterBuilder(done) {
  const dialog = modal('Create an animated Navi');
  const headings = ['Start with one drawing', 'Line up the joints', 'Choose your equipment', 'Try your first battle'];
  const heading = element('h2');
  const progress = element('div', undefined, 'kit-steps');
  const body = element('div', undefined, 'kit-body');
  const side = element('div', undefined, 'kit-controls');
  const stage = element('div', undefined, 'kit-stage');
  const status = element('p', '', 'check-error');
  status.setAttribute('role', 'alert');
  const nav = element('div', undefined, 'smart-footer');
  const prev = button('Back', () => {
    page--;
    render();
  });
  const next = button(
    'Next',
    () => {
      try {
        if (!name.value.trim()) throw new Error('Give your Navi a name.');
        if (!source) throw new Error('Choose an image or the built-in character.');
        if (page < 3) {
          page++;
          render();
          return;
        }
        const project = generate();
        dialog.close();
        done(project);
      } catch (error) {
        status.textContent = error.message;
      }
    },
    'primary',
  );
  const stop = button('Cancel', () => dialog.close(), 'text-button');
  nav.append(stop, status, prev, next);
  body.append(side, stage);
  dialog.append(progress, heading, body, nav);
  let page = 0,
    original,
    source = mannequin(),
    frames = [],
    timer,
    playing = true,
    frame = 0,
    candidates = [];
  const config = { ...defaults };
  const key = crypto.randomUUID();
  const name = input('text', 'Nova', { maxLength: 40 });
  const file = input('file', '', { accept: acceptedImages, hidden: true });
  file.setAttribute('aria-label', 'Character drawing');
  const remove = input('checkbox', '', { checked: true });
  const flip = input('checkbox', '');
  const colour = input('color', '#ffffff');
  const tolerance = input('range', 50, { min: 0, max: 100 });
  const size = select(
    [
      [40, '40 px · Compact'],
      [48, '48 px · Detailed'],
      [56, '56 px · Large'],
    ],
    48,
  );
  const mode = select(
    [
      ['pixel', 'Pixel art'],
      ['nearest', 'Nearest pixel'],
      ['smooth', 'Smooth'],
    ],
    'pixel',
  );
  const pose = select(
    Object.keys(timings)
      .filter((k) => k !== 'BUSTER')
      .map((k) => [k, poseLabel(k)]),
    'CHARACTER_IDLE',
  );
  const power = select(elementChoices, 'fire');
  const attack = select(
    Object.entries(moveEffects).map(([k, v]) => [k, v.label]),
    'blast',
  );
  const forms = select(
    Array.from({ length: 9 }, (_, n) => [
      n,
      n ? Math.min(n, 5) + ' menu' + (n > 5 ? ' + ' + (n - 5) + ' in battle' : '') : 'Base only',
    ]),
    1,
  );
  const crop = select([['all', 'Whole image']], 'all');
  function generate() {
    const draft = createNavi(source, config, key, name.value.trim(), power.value, attack.value, Number(forms.value));
    const report = inspect(draft);
    if (report.errors.length) throw new Error(report.errors[0]);
    return draft;
  }
  const display = canvas(128, 82);
  display.className = 'kit-display';
  display.setAttribute('aria-label', 'Animated character preview');
  const strip = element('div', undefined, 'kit-strip');
  const samples = element('div', undefined, 'joint-samples');
  const play = button('Pause', () => {
    playing = !playing;
    paint();
  });
  const dimensions = element('small');
  function paint() {
    clearTimeout(timer);
    const ctx = display.getContext('2d');
    ctx.clearRect(0, 0, 128, 82);
    if (!source) return;
    const p = frames[frame];
    if (page === 1) {
      const x = 64 - Math.floor(source.width / 2),
        y = 72 - source.height;
      ctx.drawImage(source, x, y);
      const g = landmarks(source.width, source.height, config);
      ctx.fillStyle = '#54ffe7b0';
      ctx.fillRect(x - 6, y + g.neck, source.width + 12, 1);
      ctx.fillRect(x - 6, y + g.hips, source.width + 12, 1);
      ctx.fillStyle = '#ffcc53cc';
      for (const edge of [g.left, g.right]) ctx.fillRect(x + edge, y + g.neck, 1, g.hips - g.neck);
      ctx.fillRect(x + g.centre, y + g.hips, 1, source.height - g.hips);
    } else {
      ctx.fillStyle = '#0b1426';
      ctx.fillRect(42, 73, 32, 2);
      ctx.drawImage(frameCanvas(p), 57 - p.originx, 72 - p.originy);
      if (playing && dialog.open)
        timer = setTimeout(
          () => {
            frame = (frame + 1) % frames.length;
            paint();
          },
          (p.ticks * 1000) / 60,
        );
    }
    play.textContent = playing ? 'Pause' : 'Play';
    [...strip.children].forEach((child, i) => child.setAttribute('aria-pressed', String(i === frame)));
  }
  function refresh() {
    clearTimeout(timer);
    strip.replaceChildren();
    status.textContent = '';
    next.disabled = !source;
    touchUp.disabled = !source;
    if (!source) {
      paint();
      return;
    }
    const rig = rigDrawing(source, config);
    if (page === 1) {
      samples.replaceChildren();
      for (const [state, index] of [
        ['CHARACTER_MOVE', 0],
        ['CHARACTER_SHOOT', 1],
        ['CHARACTER_SWING_HAND', 2],
      ]) {
        const sample = element('div');
        sample.append(frameCanvas(poseFor(rig, state, index)), element('small', poseLabel(state)));
        samples.append(sample);
      }
    }
    frames = timings[pose.value].map((_, i) => poseFor(rig, pose.value, i));
    frame = 0;
    frames.forEach((p, i) => {
      const thumb = button('', () => {
        playing = false;
        frame = i;
        paint();
      });
      thumb.setAttribute('aria-label', 'Inspect pose ' + (i + 1));
      thumb.append(frameCanvas(p));
      strip.append(thumb);
    });
    dimensions.textContent =
      source.width + ' × ' + source.height + ' px source  ·  ' + frames.length + ' frames  ·  ' + poseLabel(pose.value);
    paint();
  }
  function recut() {
    if (!original) return;
    try {
      const area = crop.value === 'all' ? null : candidates[Number(crop.value)];
      const raw = area
        ? original.getContext('2d').getImageData(area.x, area.y, area.w, area.h)
        : original.getContext('2d').getImageData(0, 0, original.width, original.height);
      source = cutDrawing(
        raw,
        remove.checked ? rgba(colour.value) : null,
        Number(tolerance.value),
        Number(size.value),
        mode.value,
      );
      if (flip.checked) {
        const mirror = canvas(source.width, source.height);
        const ctx = mirror.getContext('2d');
        ctx.translate(source.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(source, 0, 0);
        source = mirror;
      }
      refresh();
    } catch (error) {
      source = null;
      refresh();
      dimensions.textContent = '';
      status.textContent = error.message;
    }
  }
  for (const control of [remove, colour, tolerance, size, mode, crop, flip]) control.onchange = recut;
  pose.onchange = () => {
    playing = true;
    refresh();
  };
  const upload = button('Choose a drawing', () => file.click(), 'primary');
  const touchUp = button('Edit drawing with pixel tools', async () => {
    if (!source) return;
    const padded = canvas(source.width + 12, source.height + 8);
    padded.getContext('2d').drawImage(source, 6, 4);
    const temp = { kind: 'player', assets: { preview: { name: 'standing.png', data: padded.toDataURL() } } };
    try {
      await openSpriteWorkshop(temp, { key: 'preview', label: 'Standing pose' }, async ({ asset }) => {
        try {
          const image = await decodeImage(asset.data);
          original = canvas(image.width, image.height);
          original.getContext('2d').drawImage(image, 0, 0);
          remove.checked = false;
          flip.checked = false;
          crop.value = 'all';
          candidates = [];
          render();
          recut();
        } catch (error) {
          status.textContent = error.message;
        }
      });
    } catch (error) {
      status.textContent = error.message;
    }
  });
  file.onchange = async () => {
    const uploaded = file.files[0];
    file.value = '';
    if (!uploaded) return;
    upload.disabled = next.disabled = true;
    try {
      const loaded = await loadRaster(uploaded);
      original = loaded.canvas;
      const image = original.getContext('2d').getImageData(0, 0, original.width, original.height);
      const key = backgroundKey(image);
      remove.checked = !!key;
      flip.checked = false;
      colour.value = key ? colorHex(key) : '#ffffff';
      tolerance.value = 50;
      candidates = [];
      try {
        candidates = detectRows(removeBackground(image, key)).flat();
      } catch {
        /* Allow manual key adjustment. */
      }
      crop.replaceChildren(new Option('Whole image', 'all'));
      candidates.forEach((box, i) => crop.append(new Option('Pose ' + (i + 1) + ' · ' + box.w + ' × ' + box.h, i)));
      const largest = Math.max(...candidates.map((p) => p.area));
      if (candidates.filter((p) => p.area > largest * 0.5).length > 1)
        crop.value = String(candidates.findIndex((p) => p.area > largest * 0.5));
      Object.assign(config, defaults, { helmet: 'None', hair: 'None', armour: 'None' });
      render();
      recut();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      upload.disabled = false;
      next.disabled = !source;
    }
  };
  function setting(label, key, choices) {
    const control = Array.isArray(choices)
      ? select(choices, config[key])
      : choices
        ? input('range', config[key], choices)
        : input('color', config[key]);
    control.oninput = () => {
      config[key] = control.type === 'range' ? Number(control.value) : control.value;
      refresh();
    };
    return field(label, control);
  }
  function render() {
    progress.replaceChildren(
      ...['Drawing', 'Joints', 'Outfit', 'Powers'].map((text, n) => {
        const step = element('span', n + 1 + '   ' + text);
        if (n === page) step.setAttribute('aria-current', 'step');
        return step;
      }),
    );
    heading.textContent = headings[page];
    prev.hidden = !page;
    next.textContent = page === 3 ? 'Create animated Navi' : 'Next';
    side.replaceChildren();
    const hint = (text) => element('p', text, 'muted');
    if (page === 0) {
      side.append(
        hint(
          'Use a full-body pose facing right with arms away from the torso. A plain or transparent background works best. Or start with our pixel character.',
        ),
        field('Navi name', name),
        file,
        upload,
        touchUp,
        button('Use built-in character', () => {
          original = null;
          source = mannequin();
          Object.assign(config, defaults);
          render();
        }),
      );
      if (original) {
        if (candidates.length > 1) side.append(field('Source pose', crop));
        side.append(
          group(field('Remove backdrop', remove), field('Mirror drawing', flip)),
          group(field('Backdrop colour', colour), field('Colour tolerance', tolerance)),
          group(field('Height', size), field('Resizing', mode)),
        );
      }
    } else if (page === 1) {
      side.append(
        hint(
          'Place the teal lines under the chin and at the top of the legs. Set the yellow lines just inside the arms and between the feet.',
        ),
        setting('Neck', 'neck', { min: 20, max: 53 }),
        setting('Hips', 'hips', { min: 55, max: 80 }),
        setting('Arm width', 'arm', { min: 5, max: 38 }),
        setting('Leg split', 'split', { min: 30, max: 70 }),
        button('Reset guides', () => {
          for (const k of ['neck', 'hips', 'arm', 'split']) config[k] = defaults[k];
          render();
        }),
      );
    } else if (page === 2) {
      pose.value = 'CHARACTER_SHOOT';
      side.append(
        hint('Play Shoot and Swing weapon. If a sleeve separates, go back and adjust the arm width.'),
        group(
          setting('Helmet', 'helmet', ['None', 'Falcon', 'Crown', 'Visor']),
          setting('Hair', 'hair', ['None', 'Sweep', 'Twin tails']),
          setting('Armour', 'armour', ['None', 'Core', 'Wing', 'Guard']),
          setting('Weapon', 'weapon', ['Bare', 'Pulse', 'Rail']),
          setting('Shell colour', 'shell'),
          setting('Accent', 'accent'),
          setting('Hair colour', 'hairColour'),
        ),
        setting('Movement strength', 'energy', { min: 35, max: 130 }),
      );
    } else {
      side.append(
        hint(
          'Choose a charged attack and try it against a practice target. You can edit every form and attack later in Moves & forms.',
        ),
        field('Element', power),
        field('Charged attack', attack),
        field('Transformations', forms),
        element('small', 'The three battle slots unlock in order at 35% HP, after 15 seconds and on Special.'),
        button('Try practice battle', () => {
          try {
            practice(generate());
          } catch (error) {
            status.textContent = error.message;
          }
        }),
      );
    }
    stage.replaceChildren(display);
    if (page !== 1) stage.append(group(field('Preview motion', pose), play), strip, dimensions);
    else stage.append(samples);
    stage.append(
      element(
        'small',
        page === 1
          ? 'These guides stay out of the exported art.'
          : 'A single view gives you a moving cutout. Walk and run reuse that view. Refine the poses on separate layers in Artwork.',
      ),
    );
    playing = true;
    dialog.scrollTop = 0;
    refresh();
  }
  dialog.addEventListener('close', () => clearTimeout(timer));
  render();
}
