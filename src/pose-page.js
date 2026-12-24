// The Poses page of the Sprite Mixer. Everything here works by picking pictures
// and dragging, for people who don't draw.
import { bitmap, framePainter } from './frame-player.js';
import {
  applyMotion, applyPose, areaFrom, areaWhere, fewestPoses, freshPart, inArea, leaning, motions, partAt, sameArea, sourcePose, spotsOf,
  startPoses, stillPose, tallness, upright,
} from './pose-edit.js';
import { groundShade } from './ground.js';
import { hasInk } from './sprite-frames.js';
import { characterFrom } from './sprite-mix.js';
import { insideOutline } from './sprite-parts.js';
import { field, input } from './creation-ui.js';
import { button, element } from './ui.js';

const accent = '#4dffde';
const mostPoses = 24;
const galleries = new WeakMap();

export function trimmed(pose) {
  let left = pose.w, top = pose.h, right = 0, bottom = 0;
  for (let i = 0; i < pose.w * pose.h; i++) {
    if (!pose.pixels[i * 4 + 3]) continue;
    const x = i % pose.w, y = Math.floor(i / pose.w);
    left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
  }
  const canvas = element('canvas');
  Object.assign(canvas, { width: Math.max(1, right - left), height: Math.max(1, bottom - top) });
  const ctx = canvas.getContext('2d');
  if (pose.flipX) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(bitmap(pose), -left, -top);
  return canvas;
}

export function pill(name, on, pick) {
  const control = button(name, pick, 'pill');
  control.setAttribute('aria-pressed', String(on));
  return control;
}

const row = (...items) => { const box = element('div', undefined, 'button-row'); box.append(...items); return box; };

// ctx gives the mixer's current mix, parts and result, and a way to change them.
export function createPosePage({ ctx, player, slot, formStates, artwork }) {
  let current = 0, tool = 'move', piece = null, everywhere = false, addNew = false, trace, grab;

  const name = () => ctx.animation();
  const base = () => formStates?.get(name())?.base ?? name();
  const character = () => ctx.mix.base ? characterFrom(ctx.mix.base, slot) : null;
  const originals = () => character()?.states ?? artwork.states;
  const entries = () => ctx.mix.poses[name()] ?? startPoses(originals(), name());
  const entry = () => entries()[current];
  // Left-facing walks are the same drawings, mirrored by the game.
  const partner = () => {
    if (slot !== 'overworld') return null;
    const other = name().replace(/_(.*)([RL])$/, (_, way, side) => '_' + way + (side === 'R' ? 'L' : 'R'));
    return other !== name() && originals().get(other)?.length === originals().get(name()).length && originals().get(other)[0].flipX !== originals().get(name())[0].flipX ? other : null;
  };

  function save(list, remember = true) {
    const poses = { ...ctx.mix.poses, [name()]: list };
    const other = partner();
    if (other) poses[other] = list.map(e => e.from.state === name() ? { ...e, from: { ...e.from, state: other } } : e);
    ctx.change({ poses }, remember);
  }
  const edit = (change, all = everywhere, remember = true) => save(entries().map((e, i) => all || i === current ? change(e) : e), remember);
  const part = () => piece === null ? null : entry()?.parts[piece] ?? null;
  const editPart = (next, remember = true) => edit(e => ({ ...e, parts: e.parts.with(piece, { ...e.parts[piece], ...next }) }), false, remember);

  // The pose before bending, with the first few parts moved.
  const source = i => ctx.parts.states.get(name())[i];
  const made = (i = current, watch = -1, upTo) => {
    const e = entries()[i];
    return applyPose(source(i), ctx.parts.layers, upTo === undefined ? e : { ...e, parts: e.parts.slice(0, upTo) }, watch);
  };

  function select(i) { current = i; piece = null; player.go(i); ctx.pause(); ctx.refresh(); }

  function takePart(area) {
    if (area.size < 3) { ctx.refresh(); ctx.message('Tap or circle something on the sprite.', true); return; }
    piece = entry().parts.length;
    edit(e => ({ ...e, parts: [...e.parts, freshPart([...area])] }), false);
  }
  const dropIdle = () => {
    // Forget a part that was picked but never changed.
    const p = part();
    if (p && !p.x && !p.y && !p.turn && p.size === 100 && !p.flip && !p.hidden && !p.behind) edit(e => ({ ...e, parts: e.parts.toSpliced(piece, 1) }), false, false);
    piece = null;
  };

  // Positions on screen, measured from the anchor, and back to the pose.
  const mirror = () => source(current)?.flipX;
  const spotAt = ({ u, v }) => {
    const x = u / player.zoom + player.box.left, y = v / player.zoom + player.box.top;
    return [mirror() ? 1 - x : x, y];
  };
  const toScreen = ([x, y]) => [((mirror() ? 1 - x : x) - player.box.left) * player.zoom, (y - player.box.top) * player.zoom];

  function handle() {
    const p = part();
    if (!p || p.hidden) return null;
    const { landed, joint, before } = made(current, piece);
    if (!landed?.size) return null;
    const middle = spotsOf(landed).reduce((sum, [x, y]) => [sum[0] + x / landed.size, sum[1] + y / landed.size], [0, 0]);
    const from = leaning(entry(), before, ...joint);
    const to = leaning(entry(), before, ...middle);
    const far = Math.max(...spotsOf(landed).map(([x, y]) => Math.hypot(x - joint[0], y - joint[1])));
    const long = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const reach = Math.max(12, far + 5);
    return { landed, before, joint: from, knob: [from[0] + (to[0] - from[0]) / long * reach, from[1] + (to[1] - from[1]) / long * reach] };
  }

  // Guides drawn over the paused preview.
  function paint(index, { ctx: pen, zoom, box, stamp }) {
    if (player.playing || !source(current) || index !== current) return;
    pen.save();
    pen.globalCompositeOperation = 'destination-over';
    if (index && tool === 'move') { pen.globalAlpha = .25; stamp(index - 1); pen.globalAlpha = 1; }
    pen.fillStyle = '#ffffff30';
    pen.fillRect(0, (1 - box.top) * zoom, pen.canvas.width, 1);
    pen.restore();
    if (tool === 'part') {
      const at = handle();
      if (at) {
        const { pose } = made();
        const held = (x, y) => inArea(at.landed, ...upright(entry(), at.before, x, y));
        pen.fillStyle = accent;
        for (let y = -pose.originy; y < pose.h - pose.originy; y++) {
          for (let x = -pose.originx; x < pose.w - pose.originx; x++) {
            if (!held(x, y)) continue;
            const [sx, sy] = toScreen([mirror() ? x + 1 : x, y]);
            const side = mirror() ? -1 : 1;
            if (!held(x, y - 1)) pen.fillRect(sx, sy - 1, zoom, 2);
            if (!held(x, y + 1)) pen.fillRect(sx, sy + zoom - 1, zoom, 2);
            if (!held(x - side, y)) pen.fillRect(sx - 1, sy, 2, zoom);
            if (!held(x + side, y)) pen.fillRect(sx + zoom - 1, sy, 2, zoom);
          }
        }
        const [ax, ay] = toScreen(at.joint), [bx, by] = knobOnScreen(at.knob);
        pen.strokeStyle = accent;
        pen.lineWidth = 2;
        pen.beginPath(); pen.moveTo(ax, ay); pen.lineTo(bx, by); pen.stroke();
        pen.fillStyle = '#0c1526';
        pen.beginPath(); pen.arc(ax, ay, 4, 0, 7); pen.fill(); pen.stroke();
        pen.fillStyle = accent;
        pen.beginPath(); pen.arc(bx, by, 9, 0, 7); pen.fill();
      }
    }
    if (trace?.length > 1) {
      pen.strokeStyle = accent;
      pen.fillStyle = accent + '33';
      pen.lineWidth = 2;
      pen.beginPath();
      trace.forEach((p, i) => pen[i ? 'lineTo' : 'moveTo'](p.u, p.v));
      pen.closePath();
      pen.fill();
      pen.stroke();
    }
  }
  const knobOnScreen = knob => {
    const [x, y] = toScreen(knob), { width, height } = player.canvas;
    return [Math.max(11, Math.min(width - 11, x)), Math.max(11, Math.min(height - 11, y))];
  };

  function down(at) {
    if (player.playing) { current = Math.min(player.index, entries().length - 1); ctx.pause(); ctx.refresh(); }
    if (tool === 'part') {
      const hold = handle();
      if (hold) {
        const [bx, by] = knobOnScreen(hold.knob);
        if (Math.hypot(at.u - bx, at.v - by) < 16) {
          const [jx, jy] = toScreen(hold.joint);
          grab = { kind: 'turn', jx, jy, angle: Math.atan2(at.v - jy, at.u - jx), turn: part().turn, before: ctx.mix };
          return true;
        }
        const [x, y] = spotAt(at).map(Math.floor);
        // A little slack makes thin parts easier to catch.
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!inArea(hold.landed, ...upright(entry(), hold.before, x + dx, y + dy))) continue;
          grab = { kind: 'part', at, x: part().x, y: part().y, before: ctx.mix };
          return true;
        }
      }
      trace = [at];
      return true;
    }
    if (tool !== 'move') { tool = 'move'; piece = null; ctx.refresh(); }
    grab = { kind: 'body', at, from: entries(), before: ctx.mix };
    return true;
  }

  function move(at) {
    if (trace) { trace.push(at); player.redraw(); return; }
    if (!grab) return;
    const side = mirror() ? -1 : 1;
    if (grab.kind === 'turn') {
      const angle = (Math.atan2(at.v - grab.jy, at.u - grab.jx) - grab.angle) * 180 / Math.PI * side;
      const turn = Math.round((((grab.turn + angle + 540) % 360 + 360) % 360 - 180) / 5) * 5;
      if (turn !== part().turn) editPart({ turn }, false);
      return;
    }
    const dx = Math.round((at.u - grab.at.u) / player.zoom) * side, dy = Math.round((at.v - grab.at.v) / player.zoom);
    if (grab.kind === 'part') {
      const x = grab.x + dx, y = grab.y + dy;
      if (x !== part().x || y !== part().y) editPart({ x, y }, false);
      return;
    }
    if (dx === grab.dx && dy === grab.dy) return;
    Object.assign(grab, { dx, dy });
    const limit = v => Math.max(-80, Math.min(80, v));
    save(grab.from.map((e, i) => everywhere || i === current ? { ...e, x: limit(e.x + dx), y: limit(e.y + dy) } : e), false);
  }

  // Returns the mix to go back to, for one undo step per drag.
  function up() {
    if (trace) {
      const path = trace;
      trace = undefined;
      dropIdle();
      const far = Math.max(...path.map(p => Math.hypot(p.u - path[0].u, p.v - path[0].v)));
      const { before } = made(current);
      const e = entry(), real = (x, y) => upright(e, before, x, y);
      if (far < 8) {
        const [x, y] = spotAt(path[0]).map(Math.floor);
        takePart(partAt(before, ...real(x, y), ctx.sameKind));
      } else {
        const loop = path.map(spotAt);
        const spots = [];
        const span = tallness(before) + 40;
        for (let y = -span; y < 40; y++) for (let x = -span; x < span; x++) if (insideOutline(loop, x + .5, y + .5)) spots.push(real(x, y));
        const area = areaFrom(spots);
        takePart(areaWhere(before, (x, y) => inArea(area, x, y)));
      }
      return null;
    }
    const before = grab?.before;
    grab = undefined;
    return before && before !== ctx.mix ? before : null;
  }

  function key(dx, dy) {
    const side = mirror() ? -1 : 1;
    if (tool === 'part' && part()) editPart({ x: part().x + dx * side, y: part().y + dy });
    else if (tool === 'move') edit(e => ({ ...e, x: e.x + dx * side, y: e.y + dy }));
    else return false;
    return true;
  }

  function slider(title, value, min, max, stepBy, change, from) {
    const control = input('range', value, { min, max, step: stepBy });
    let started;
    control.addEventListener('input', () => { started ??= ctx.mix; ctx.quietly(() => change(control.valueAsNumber, false)); });
    control.addEventListener('change', () => { const was = started; started = undefined; if (was) ctx.remember(was); });
    control.addEventListener('dblclick', () => change(from, true));
    return field(title, control);
  }

  function copyEverywhere() {
    const chosen = part(), at = piece;
    const mine = made(current, -1, at).before;
    let found = 0;
    const list = entries().map((e, i) => {
      if (i === current) return e;
      const area = sameArea(chosen.area, mine, made(i).before);
      if (!area) return e;
      found++;
      return { ...e, parts: [...e.parts, { ...chosen, area: [...area] }] };
    });
    if (found) save(list);
    const others = list.length - 1;
    ctx.message(found === others ? 'Done in every pose.' : 'Done in ' + found + ' of the other ' + others + ' poses. The part is hidden or drawn differently in the rest.', !found);
  }

  function gallery() {
    const person = character();
    const key = person ?? artwork;
    if (galleries.has(key)) return galleries.get(key);
    const found = [], seen = new Set();
    const keep = (from, pose) => {
      const id = pose.w + ',' + pose.h + ',' + pose.pixels.join();
      if (seen.has(id)) return;
      seen.add(id);
      found.push({ from, pose });
    };
    if (person) {
      const size = pose => pose.pixels.reduce((n, v, i) => n + (i % 4 === 3 && v ? 1 : 0), 0);
      const full = size(person.idle), first = [...person.states.keys()][0];
      person.block.rows.forEach((cells, r) => cells.forEach((cell, c) => {
        if (!cell.ink) return;
        const from = { cell: [r, c] };
        const pose = sourcePose({ from }, person.states, person, first, first);
        // Leave out effects, weapons and other small pieces.
        if (size(pose) > full * .45 && size(pose) < full * 2.2) keep(from, pose);
      }));
    } else for (const [state, frames] of artwork.states) frames.forEach((pose, index) => { if (!pose.blank && hasInk(pose)) keep({ state, index }, pose); });
    galleries.set(key, found);
    return found;
  }

  function strip() {
    const box = element('div', undefined, 'pose-strip');
    ctx.result.states.get(name()).forEach((pose, i) => {
      const item = button('', () => select(i), 'pose-card');
      item.setAttribute('aria-pressed', String(i === current));
      item.setAttribute('aria-label', 'Pose ' + (i + 1));
      item.append(trimmed(pose), element('small', String(i + 1)));
      box.append(item);
    });
    return box;
  }

  function moveTools() {
    const e = entry();
    const who = row(pill('This pose', !everywhere, () => { everywhere = false; ctx.refresh(); }), pill('Every pose', everywhere, () => { everywhere = true; ctx.refresh(); }));
    const reset = button(everywhere ? 'Put every pose back' : 'Put this pose back', () => edit(p => ({ ...p, x: 0, y: 0, lean: 0, crouch: 0, parts: [] })));
    reset.disabled = !entries().some((p, i) => (everywhere || i === current) && (p.x || p.y || p.lean || p.crouch || p.parts.length));
    return [element('p', 'Drag the sprite to move it.', 'pose-tip'), who,
      slider('Lean back or forward', e.lean, -14, 14, 1, (lean, keep) => edit(p => ({ ...p, lean }), everywhere, keep), 0),
      slider('Stretch up or crouch down', e.crouch, -6, 10, 1, (crouch, keep) => edit(p => ({ ...p, crouch }), everywhere, keep), 0), reset];
  }

  function partTools() {
    const p = part();
    const pick = keep => () => { dropIdle(); const { before } = made(current); takePart(keep(before)); };
    const quick = row(
      button('Head', pick(pose => ctx.parts.headArea(name(), pose))),
      button('Top half', pick(pose => areaWhere(pose, (x, y) => y < -tallness(pose) * .44))),
      button('Legs', pick(pose => {
        const shade = groundShade(pose);
        return areaFrom(spotsOf(areaWhere(pose, (x, y) => y >= -tallness(pose) * .44)).filter(([x, y]) => {
          const at = ((y + pose.originy) * pose.w + x + pose.originx) * 4;
          return (pose.pixels[at] << 16 | pose.pixels[at + 1] << 8 | pose.pixels[at + 2]) !== shade;
        }));
      })));
    if (!p) {
      const nodes = [element('p', 'Tap a part of the sprite, such as a glove or boot. For an arm or anything else, draw a circle around it.', 'pose-tip'), quick];
      if (entry().parts.length) nodes.push(row(...entry().parts.map((_, i) => button('Change part ' + (i + 1), () => { piece = i; ctx.refresh(); }))));
      return nodes;
    }
    const copy = button('Do this in every pose', copyEverywhere);
    copy.disabled = entries().length < 2;
    return [element('p', p.hidden ? 'This part is hidden.' : 'Drag the part to move it. Drag the round handle to turn it.', 'pose-tip'),
      row(pill('Flip', p.flip, () => editPart({ flip: !p.flip })), pill('Behind the body', p.behind, () => editPart({ behind: !p.behind })), pill('Hide', p.hidden, () => editPart({ hidden: !p.hidden }))),
      slider('Turn', p.turn, -180, 180, 5, (turn, keep) => editPart({ turn }, keep), 0),
      slider('Smaller or bigger', p.size, 50, 200, 5, (size, keep) => editPart({ size }, keep), 100),
      row(copy, button('Put this part back', () => { const at = piece; piece = null; edit(e => ({ ...e, parts: e.parts.toSpliced(at, 1) }), false); }),
        button('Choose another part', () => { dropIdle(); ctx.refresh(); }))];
  }

  function swapTools() {
    const person = character();
    const list = element('div', undefined, 'pose-gallery');
    list.append(...gallery().map(({ from, pose }, i) => {
      const item = button('', () => {
        const all = entries(), next = { ...stillPose(from), ticks: entry().ticks };
        piece = null;
        if (addNew) { current++; save(all.toSpliced(current, 0, next)); player.go(current); ctx.refresh(); } else save(all.with(current, next));
      }, 'pose-card');
      item.append(trimmed(pose));
      item.setAttribute('aria-label', 'Use picture ' + (i + 1));
      const now = entry().from;
      item.setAttribute('aria-pressed', String(!addNew && JSON.stringify(now) === JSON.stringify(from)));
      return item;
    }));
    const full = entries().length >= mostPoses;
    if (full) addNew = false;
    const add = pill('Add it after pose ' + (current + 1), addNew, () => { addNew = true; ctx.refresh(); });
    add.disabled = full;
    return [element('p', 'Choose a picture' + (person ? ' from ' + person.name : '') + '. Your head, cape and colours are put on for you.', 'pose-tip'),
      row(pill('Replace pose ' + (current + 1), !addNew, () => { addNew = false; ctx.refresh(); }), add), list];
  }

  function motionTools() {
    const frames = originals().get(name()), list = element('div', undefined, 'maker-cards');
    const looping = /IDLE/.test(base());
    const still = entries().map(e => ({ ...e, x: 0, y: 0, lean: 0, crouch: 0 }));
    const layers = ctx.parts.layers;
    const minis = [];
    for (const motion of motions) {
      const item = button('', () => { piece = null; save(applyMotion(entries(), motion, frames, looping)); ctx.play(); }, 'maker-card');
      const canvas = element('canvas');
      item.append(canvas, element('strong', motion[0]));
      list.append(item);
      const demo = applyMotion([still[0]], motion, frames, true);
      minis.push([canvas, demo.map(e => ({ ...applyPose(source(0), layers, e).pose, ticks: e.ticks }))]);
    }
    // The canvases must be on the page before they can play.
    queueMicrotask(() => { for (const [canvas, demo] of minis) framePainter(canvas, { size: 100, most: 2 }).show(demo, { room: 2 }); });
    const stop = button('Stand still', () => save(still));
    stop.disabled = !entries().some(e => e.x || e.y || e.lean || e.crouch);
    return [element('p', 'Choose a move for this animation. You can still change each pose afterwards.', 'pose-tip'), list, stop];
  }

  function nodes() {
    const list = entries();
    current = Math.min(current, list.length - 1);
    if (piece !== null && !list[current].parts[piece]) piece = null;
    player.go(current);
    const fewest = fewestPoses(base());
    const shift = by => () => { const all = [...list], [taken] = all.splice(current, 1); current += by; piece = null; all.splice(current, 0, taken); save(all); };
    const earlier = button('Earlier', shift(-1)), later = button('Later', shift(1));
    earlier.disabled = !current;
    later.disabled = current === list.length - 1;
    const copy = button('Copy', () => { current++; piece = null; save(list.toSpliced(current, 0, { ...list[current - 1] })); });
    copy.disabled = list.length >= mostPoses;
    const remove = button('Remove', () => { const at = current; current = Math.max(0, current - 1); piece = null; save(list.toSpliced(at, 1)); });
    remove.disabled = list.length <= fewest;
    remove.title = remove.disabled ? 'The game needs at least ' + fewest + (fewest === 1 ? ' pose' : ' poses') + ' here' : '';
    const held = ctx.parts.states.get(name())[current].ticks;
    const ticks = list[current].ticks ?? held;
    const hold = by => () => edit(e => ({ ...e, ticks: Math.max(1, Math.min(120, Math.round(ticks * by + (by > 1 ? 1 : -1)))) }), false);
    const less = button('Hold less', hold(.75)), longer = button('Hold longer', hold(1.33));
    less.disabled = ticks <= 1;
    const undoAll = button('Put this animation back', () => {
      const poses = { ...ctx.mix.poses };
      delete poses[name()];
      if (partner()) delete poses[partner()];
      current = 0; piece = null;
      ctx.change({ poses });
    }, 'text-button');
    undoAll.disabled = !ctx.mix.poses[name()];
    const tools = row(...[['move', 'Move or lean'], ['part', 'Move a part'], ['swap', 'Swap the pose'], ['motion', 'Ready-made moves']].map(([id, title]) =>
      pill(title, tool === id, () => { dropIdle(); tool = id; ctx.pause(); ctx.refresh(); })));
    tools.classList.add('pose-tools');
    const timing = element('small', 'Shown for ' + (ticks / 60).toFixed(2) + ' seconds');
    return [element('p', 'Tap a pose to change it. No drawing needed.'), strip(), row(earlier, later, copy, remove, less, longer, timing), tools,
      ...({ move: moveTools, part: partTools, swap: swapTools, motion: motionTools })[tool](), undoAll];
  }

  return { nodes, paint, down, move, up, key, get tool() { return tool; }, leave() { piece = null; trace = grab = undefined; }, start(i = 0) { current = i; piece = null; } };
}
