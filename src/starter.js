import { elementColours, elementName, elements } from './elements.js';
import { newBattleForm, newForm, newMove } from './navi-moves.js';
import { animationTemplate, parseAnimation, writeAnimation } from './animation.js';

function canvasAsset(name, width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  return { name: name + '.png', data: canvas.toDataURL('image/png') };
}

function drawNavi(ctx, x, y, pose = 0, scale = 1, shell = '#426bd3') {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const rise = [0, 1, -2, 2, -1, 0][pose];
  ctx.translate(pose === 2 ? -2 : 0, -rise);

  function rect(color, left, top, width, height) {
    ctx.fillStyle = color;
    ctx.fillRect(left, top, width, height);
  }
  const outline = '#102343';
  const light = '#67d8e9';

  rect(outline, 9, 8, 17, 14);
  rect(outline, 6, 13, 23, 7);
  rect(shell, 10, 9, 14, 11);
  rect(light, 12, 9, 8, 2);
  rect('#ebf8ff', 15, 13, 12, 5);
  rect('#162749', 21, 13, 2, 4);
  rect('#162749', 25, 13, 1, 4);
  rect(light, 7, 15, 4, 4);
  rect(outline, 11, 22, 15, 8);
  rect(shell, 13, 22, 10, 7);
  rect('#f9c45c', 16, 23, 4, 3);
  rect(shell, 8, 22, 4, 7);
  rect(shell, 25, pose === 5 ? 22 : 24, pose === 5 ? 11 : 4, 5);
  rect(light, pose === 5 ? 32 : 27, pose === 5 ? 22 : 25, 3, 4);
  const left = pose === 3 ? 8 : 12;
  const right = pose === 4 ? 23 : 20;
  rect(outline, left, 28, 6, 7);
  rect(outline, right, 28, 7, 7);
  rect(light, left, 32, 6, 2);
  rect(shell, right, 31, 7, 3);
  ctx.restore();
}

function drawPulse(ctx, x, y, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.fillStyle = '#1b3156';
  ctx.fillRect(0, 0, 14, 14);
  ctx.fillStyle = '#4969b0';
  ctx.fillRect(1, 1, 12, 12);
  ctx.fillStyle = '#ffc35f';
  ctx.fillRect(7, 2, 3, 4);
  ctx.fillRect(4, 5, 5, 3);
  ctx.fillRect(6, 8, 3, 4);
  ctx.fillStyle = '#fff0b8';
  ctx.fillRect(7, 4, 2, 5);
  ctx.restore();
}

const examples = {
  encounter: ['Prism Drill', 'Face a sentry that shoots down its row.'],
  status: ['Snare', 'Stops movement for a moment.'],
  tile_state: ['Bloom', 'Recover 10 HP when you step here.'],
  library: ['Pulse Kit', 'A shared image, element and power value.'],
  pack: ['Training Set', 'A list of mods for a practice session.'],
  resource: ['Starfall', 'A night sky for the main menu.'],
};

export function applyStarter(project, shell = '#426bd3') {
  if (Object.hasOwn(examples, project.kind)) {
    [project.name, project.description] = examples[project.kind];
    project.id = 'studio.example.' + project.kind + '.' + project.name.toLowerCase().replaceAll(' ', '_');
    switch (project.kind) {
      case 'encounter':
        project.assets.enemy = canvasAsset('sentry', 40, 40, ctx => drawNavi(ctx, 0, 0, 5, 1, shell));
        project.assets.preview = canvasAsset('preview', 80, 80, ctx => drawNavi(ctx, 0, 0, 5, 2, shell));
        break;
      case 'resource':
        project.assets.background = canvasAsset('stars', 240, 160, ctx => {
          for (let i = 0; i < 16; i++) {
            ctx.fillStyle = 'hsl(' + (225 + i * 2) + ', 55%, ' + (12 + i * 2) + '%)';
            ctx.fillRect(0, i * 10, 240, 10);
          }
          ctx.fillStyle = '#e1faff';
          for (let i = 0; i < 75; i++) ctx.fillRect(i * 53 % 240, (i * i * 41 + 7) % 154, 1, 1);
          ctx.fillStyle = '#8ce0ef';
          ctx.fillRect(33, 46, 12, 1);
          ctx.fillRect(42, 44, 5, 5);
        });
        break;
      case 'tile_state':
        project.assets.tile = canvasAsset('bloom', 40, 30, ctx => {
          ctx.fillStyle = '#338f82';
          ctx.fillRect(2, 2, 36, 26);
          ctx.fillStyle = '#abf6c6';
          ctx.fillRect(18, 7, 4, 16);
          ctx.fillRect(12, 13, 16, 4);
        });
        break;
      case 'status':
        project.assets.statusIcon = canvasAsset('snare', 14, 14, ctx => drawPulse(ctx, 0, 0, 1));
        break;
      case 'library':
        project.assets.preview = canvasAsset('pulse', 14, 14, ctx => drawPulse(ctx, 0, 0, 1));
        break;
      case 'pack':
        project.dependencies.cards = 'studio.example.card.pulse';
        project.dependencies.augments = 'studio.example.augment.boost_patch';
        break;
    }
    return project;
  }
  if (project.kind === 'augment') {
    project.id = 'studio.example.augment.boost_patch';
    project.name = 'Boost Patch';
    project.description = 'Adds 40 HP and one buster attack level.';
    project.equipMode = 'both';
    project.health_boost = 40;
    project.attack_boost = 1;
    project.colors = ['white', 'blue'];
    project.shapes[0][3][4] = 1;
    return project;
  }
  const player = project.kind === 'player';
  project.id = 'studio.example.' + (player ? 'player.circuit' : 'card.pulse');
  project.name = player ? 'Circuit' : 'Pulse';
  project.description = player ? 'A Navi with a steady buster.' : 'Fires a pulse straight ahead.';
  if (player) {
    project.assets.battle = canvasAsset('battle-starter', 240, 40, (ctx) => {
      for (let i = 0; i < 6; i++) drawNavi(ctx, i * 40, 0, i, 1, shell);
    });
    project.assets.overworld = canvasAsset('overworld-starter', 36, 36, (ctx) => drawNavi(ctx, 0, 0, 0, 1, shell));
    project.assets.mug = canvasAsset('mug-starter', 40, 48, (ctx) => drawNavi(ctx, -13, -11, 0, 2, shell));
    project.assets.preview = canvasAsset('preview-starter', 80, 80, (ctx) => drawNavi(ctx, 2, -1, 0, 2, shell));
    project.animations.battle = animationTemplate('battle', 240, 40, true);
  } else {
    project.assets.icon = canvasAsset('icon-starter', 14, 14, (ctx) => drawPulse(ctx, 0, 0, 1));
    project.assets.preview = canvasAsset('preview-starter', 56, 48, (ctx) => drawPulse(ctx, 7, 3, 3));
  }
  return project;
}

export function download(data, name, mime) {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function downloadImage(asset) {
  const link = document.createElement('a');
  link.href = asset.data;
  link.download = asset.name;
  link.click();
}

export async function decodeImage(data) {
  const image = new Image();
  image.src = data;
  try {
    await image.decode();
  } catch {
    throw new Error('The PNG could not be decoded.');
  }
  return image;
}

// Build distinct states on the same atlas so the normal pose editor can refine each form.
export function customiseStarter(project, shell, effect, count) {
  project.moves.normal = { ...newMove('shot'), power: 10, frame: 2 };
  project.moves.charged = { ...newMove(effect), power: 40, frame: 2 };
  project.moves.special = { ...newMove('heal'), power: 15 };
  const base = parseAnimation(project.animations.battle).states;
  const states = new Map(base);
  const colours = [shell];
  const choices = elements.slice(1).filter(key => key !== project.element);
  for (let i = 0; i < count; i++) {
    const form = i < 5 ? newForm() : newBattleForm(['health', 'timer', 'special'][i - 5]);
    form.element = choices[i];
    form.name = elementName(form.element) + ' Shift';
    form.description = 'Charged attack with ' + elementName(form.element) + ' power.';
    form.moves.charged = { ...newMove(i % 2 ? 'shot' : 'wide'), frame: 2, power: 45 + i * 5 };
    colours.push(elementColours[elements.indexOf(form.element)]);
    for (const [name, frames] of base) {
      const target = 'SHIFT_' + (i + 1) + '_' + name;
      states.set(target, frames.map(frame => ({ ...frame, y: frame.y + (i + 1) * 40 })));
      form.states[name] = target;
    }
    (i < 5 ? project.forms : project.battleForms).push(form);
  }
  project.animations.battle = writeAnimation(states);
  project.assets.battle = canvasAsset('shifts', 240, 40 * colours.length, ctx => {
    colours.forEach((colour, row) => {
      for (let i = 0; i < 6; i++) drawNavi(ctx, i * 40, row * 40, i, 1, colour);
    });
  });
  return project;
}
