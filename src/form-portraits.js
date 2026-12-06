import { parseAnimation } from './animation.js';
import { formPortraitName } from './navi-moves.js';
import { readPng } from './project.js';
import { decodeImage } from './starter.js';

export async function prepareFormPortraits(project, battleAnimation) {
  if (!project.forms?.length) return {};
  const { states } = parseAnimation(battleAnimation);
  const battle = await decodeImage(project.assets.battle.data);
  const entries = await Promise.all(project.forms.map(async (form, index) => {
    const canvas = document.createElement('canvas');
    canvas.width = 72;
    canvas.height = 16;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    if (form.portrait) {
      const portrait = await decodeImage(form.portrait.data);
      const scale = Math.min(1, canvas.width / portrait.width, canvas.height / portrait.height);
      const w = Math.max(1, Math.round(portrait.width * scale));
      const h = Math.max(1, Math.round(portrait.height * scale));
      ctx.drawImage(portrait, Math.floor((canvas.width - w) / 2), Math.floor((canvas.height - h) / 2), w, h);
    } else {
      const pose = states.get(form.states.CHARACTER_IDLE)?.find((frame) => !frame.blank);
      if (pose) {
        const scale = Math.min(1, 15 / Math.max(pose.w, pose.h));
        const w = Math.max(1, Math.round(pose.w * scale));
        const h = Math.max(1, Math.round(pose.h * scale));
        ctx.save();
        ctx.translate(3 + (pose.flipX ? w : 0), Math.floor((canvas.height - h) / 2) + (pose.flipY ? h : 0));
        ctx.scale(pose.flipX ? -1 : 1, pose.flipY ? -1 : 1);
        ctx.drawImage(battle, pose.x, pose.y, pose.w, pose.h, 0, 0, w, h);
        ctx.restore();
      }
      ctx.fillStyle = '#95e5ef';
      ctx.font = 'bold 9px sans-serif';
      ctx.fillText(form.name.trim(), 21, 11, 47);
    }
    return [formPortraitName(index), readPng(canvas.toDataURL('image/png')).bytes];
  }));
  return Object.fromEntries(entries);
}
