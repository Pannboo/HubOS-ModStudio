import { battleStates } from './animation.js';
import { elementColours, elements } from './elements.js';
import { getAnimation, readPng } from './project.js';
import { makeFrames, poseLabel, rgba } from './sprite-frames.js';
import { openLayers, redraw } from './sprite-layers.js';
import { decodeImage } from './starter.js';
import { atlas, canvas, frameCanvas, tint } from './pose-kit.js';
import { field, group, input, modal, select } from './creation-ui.js';
import { button, element } from './ui.js';

export async function designForm(project, form, onApply) {
  const asset = project.assets.battle;
  if (!asset) throw new Error('Add base battle artwork first.');
  const image = await decodeImage(asset.data);
  const ctx = canvas(image.width, image.height).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const source = makeFrames(
    getAnimation(project, 'battle', readPng(asset.data)),
    (x, y, w, h) => ctx.getImageData(x, y, w, h).data,
  );
  const { states, layers, palette } = openLayers(source, asset.studio);
  const names = Object.keys(battleStates).filter((name) => states.get(name)?.length);
  if (!names.includes('CHARACTER_IDLE')) throw new Error('Add the idle animation first.');
  const dialog = modal('Design transformation');
  const colour = input('color', elementColours[elements.indexOf(form.element)] || '#42c3ff');
  const strength = input('range', 70, { min: 0, max: 100 });
  const shape = select(['None', 'Crest', 'Aura'], 'Crest');
  const animation = select(
    names.map((n) => [n, poseLabel(n)]),
    'CHARACTER_IDLE',
  );
  const view = canvas(192, 82);
  view.className = 'kit-display';
  const error = element('p', '', 'check-error');
  function variant(pose, name) {
    if (pose.blank) return pose;
    const cels = pose.cels.map((cell) => cell && tint(cell, colour.value, Number(strength.value) / 100));
    if (shape.value !== 'None' && name.startsWith('CHARACTER_')) {
      const layer = layers.findLastIndex((l) => l.visible && !l.locked);
      if (layer >= 0) {
        const pixels = (cels[layer] ??= new Uint8ClampedArray(pose.w * pose.h * 4));
        const glow = rgba(colour.value);
        const index = pose.pixels.findIndex((v, i) => i % 4 === 3 && v > 64);
        const top = Math.floor(index / (pose.w * 4));
        function dot(x, y) {
          if (x >= 0 && y >= 0 && x < pose.w && y < pose.h) pixels.set(glow, (y * pose.w + x) * 4);
        }
        if (index >= 0 && shape.value === 'Crest') {
          for (let i = -5; i <= 5; i++)
            for (let j = 0; j < 2; j++) dot(pose.originx + i, Math.max(0, top - 2) + 4 - (Math.abs(i) % 5) + j);
        } else if (index >= 0) {
          const stride = pose.w * 4;
          for (let i = 3; i < pose.pixels.length; i += 4) {
            const col = ((i - 3) / 4) % pose.w;
            if (
              pose.pixels[i] ||
              !(
                (col > 0 && pose.pixels[i - 4] > 100) ||
                (col < pose.w - 1 && pose.pixels[i + 4] > 100) ||
                pose.pixels[i - stride] > 100 ||
                pose.pixels[i + stride] > 100
              )
            )
              continue;
            dot(((i - 3) / 4) % pose.w, Math.floor(i / stride));
          }
        }
      }
    }
    return redraw({ ...pose, cels }, layers);
  }
  const index = [...project.forms, ...project.battleForms].indexOf(form);
  let suffix = index + 1;
  let prefix = 'DESIGN_' + suffix + '_';
  while (names.some((n) => states.has(prefix + n) && form.states[n] !== prefix + n))
    prefix = 'DESIGN_' + ++suffix + '_';
  let timer,
    step = 0;
  function preview() {
    clearTimeout(timer);
    const clips = states.get(animation.value);
    const p = clips[step++ % clips.length];
    const c = view.getContext('2d');
    c.clearRect(0, 0, 192, 82);
    const scale = Math.min(1, 78 / p.h, 95 / p.w);
    [p, variant(p, animation.value)].forEach((sample, i) => {
      if (!sample.blank)
        c.drawImage(
          frameCanvas(sample),
          48 + i * 96 - (sample.w * scale) / 2,
          41 - (sample.h * scale) / 2,
          sample.w * scale,
          sample.h * scale,
        );
    });
    timer = setTimeout(preview, Math.max((p.ticks * 1000) / 60, 70));
  }
  const apply = button(
    'Apply form design',
    () => {
      try {
        const updated = new Map(states);
        const mapping = {};
        for (const name of names) {
          mapping[name] = prefix + name;
          updated.set(
            mapping[name],
            states.get(name).map((p) => variant(p, name)),
          );
        }
        const result = atlas(updated, 'battle', layers, palette);
        readPng(result.asset.data);
        form.states = mapping;
        project.assets.battle = result.asset;
        project.animations.battle = result.animation;
        dialog.close();
        onApply();
      } catch (err) {
        error.textContent = err.message;
      }
    },
    'primary',
  );
  const controls = group(
    field('Form colour', colour),
    field('Tint strength', strength),
    field('Detail', shape),
    field('Preview move', animation),
  );
  controls.oninput = () => {
    step = 0;
    preview();
  };
  dialog.append(
    element('h2', 'Design transformation'),
    element(
      'p',
      'Base on the left, new form on the right. Apply to replace this form’s pose choices with styled copies of the base moves. Any edits to this generated design will be replaced.',
      'muted',
    ),
    view,
    controls,
    error,
    group(
      button('Cancel', () => dialog.close()),
      apply,
    ),
  );
  dialog.addEventListener('close', () => clearTimeout(timer));
  preview();
}
