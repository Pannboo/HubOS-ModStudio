import { animationTemplate } from './animation.js';

function canvasAsset(name, width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  return { name: name + '.png', data: canvas.toDataURL('image/png') };
}

function drawNavi(ctx, x, y, pose = 0, scale = 1) {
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
  const shell = '#426bd3';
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

export function applyStarter(project) {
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
      for (let i = 0; i < 6; i++) drawNavi(ctx, i * 40, 0, i);
    });
    project.assets.overworld = canvasAsset('overworld-starter', 36, 36, (ctx) => drawNavi(ctx, 0, 0));
    project.assets.mug = canvasAsset('mug-starter', 40, 48, (ctx) => drawNavi(ctx, -13, -11, 0, 2));
    project.assets.preview = canvasAsset('preview-starter', 80, 80, (ctx) => drawNavi(ctx, 2, -1, 0, 2));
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
