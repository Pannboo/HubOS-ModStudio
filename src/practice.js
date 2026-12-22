import { button, element } from './ui.js';
import { field, select, modal } from './creation-ui.js';
import { canvas } from './pose-kit.js';
import { defaultProjectile, getAnimation, readPng } from './project.js';
import { parseAnimation } from './animation.js';
import { formStates, triggers } from './navi-moves.js';
import { elementColours, elements } from './elements.js';

export function targets(effect, x, y, targetX, targetY) {
  const cells = [];
  const add = (a, b) => {
    if (a >= 0 && a < 6 && b >= 0 && b < 3) cells.push([a, b]);
  };
  if (effect === 'heal') add(x, y);
  else if (['shot', 'blast'].includes(effect)) {
    if (targetY === y && targetX > x) {
      add(targetX, y);
      if (effect === 'blast') {
        add(targetX - 1, y);
        add(targetX + 1, y);
        add(targetX, y - 1);
        add(targetX, y + 1);
      }
    }
  } else {
    add(x + 1, y);
    if (effect === 'wide') {
      add(x + 1, y - 1);
      add(x + 1, y + 1);
    }
  }
  return cells;
}

export function practice(project) {
  const asset = project.assets.battle;
  if (!asset) throw new Error('Add a battle sprite first.');
  const states = parseAnimation(getAnimation(project, 'battle', readPng(asset.data))).states;
  if (!states.get('CHARACTER_IDLE')?.length) throw new Error('Add an idle pose to try a battle.');
  const dialog = modal('Practice battle');
  const image = new Image(),
    pulse = new Image();
  image.src = asset.data;
  pulse.src = (project.assets.pulse || defaultProjectile).data;
  const screen = canvas(288, 164);
  screen.className = 'practice-screen';
  screen.setAttribute('aria-label', 'Practice field with six columns and three rows');
  const ctx = screen.getContext('2d');
  const forms = [null, ...project.forms, ...project.battleForms];
  const picker = select(
    forms.map((f, i) => [i, f?.name || (i ? 'Form ' + i : 'Base Navi')]),
    0,
  );
  const status = element('p', undefined, 'battle-readout');
  status.setAttribute('role', 'status');
  const buttons = element('div', undefined, 'button-row');
  const tools = element('div', undefined, 'button-row');
  let x,
    y,
    tx,
    ty,
    hp,
    enemy,
    tick,
    form,
    active,
    action,
    used,
    lock,
    last,
    paused = false;
  const max = project.health || 100;
  function transform(index) {
    form = forms[index];
    picker.value = index;
    active = form ? formStates(states, form) : states;
    action = null;
    lock = tick + 60;
    if (form?.trigger) used.add(form);
    status.textContent = form
      ? 'Transformed into ' + form.name + '.'
      : 'Base form ready. Select a blue panel to place the target.';
  }
  function reset() {
    x = 2;
    y = 1;
    tx = 3;
    ty = 1;
    hp = max;
    enemy = 500;
    tick = 0;
    used = new Set();
    transform(0);
    lock = 0;
  }
  reset();
  picker.onchange = () => transform(Number(picker.value));
  function frameDuration(list) {
    return list.reduce((n, f) => n + Math.max(1, f.ticks), 0);
  }
  function start(trigger) {
    if (action || paused) return;
    if (trigger === 'special') {
      const ready = project.battleForms.find((f) => f.trigger.kind === 'special' && !used.has(f));
      if (ready && tick >= lock) {
        transform(forms.indexOf(ready));
        return;
      }
      if (ready) {
        status.textContent = 'Wait one second between transformations.';
        return;
      }
    }
    let move = form?.moves[trigger] || project.moves[trigger];
    if (!move && trigger !== 'special')
      move = {
        effect: 'shot',
        power: trigger === 'charged' ? project.charge : project.buster,
        state: 'CHARACTER_SHOOT',
        frame: 2,
      };
    if (!move) {
      status.textContent = 'Add a Special attack in Moves & forms.';
      return;
    }
    const list = active.get(move.state);
    if (!list?.[move.frame - 1] || !move.power) {
      status.textContent = 'Check the pose, effect frame and power.';
      return;
    }
    const fire = frameDuration(list.slice(0, move.frame - 1));
    const projectile = ['shot', 'blast'].includes(move.effect);
    const impact = fire + (projectile ? Math.max(0, ((ty === y ? tx : 6) - x - 1) * 2) : 0);
    action = {
      move,
      list,
      start: tick,
      fire,
      impact,
      projectile,
      cells: targets(move.effect, x, y, tx, ty),
      duration: frameDuration(list),
    };
    status.textContent = triggers[trigger] + ' · ' + move.effect + ' · frame ' + move.frame;
  }
  function update() {
    tick++;
    if (!action && tick >= lock) {
      const index = forms.findIndex(
        (f) =>
          f?.trigger &&
          !used.has(f) &&
          ((f.trigger.kind === 'timer' && tick >= 60 * f.trigger.value) ||
            (f.trigger.kind === 'health' && hp * 100 <= max * f.trigger.value)),
      );
      if (index > 0) transform(index);
    }
    if (!action) return;
    const a = action,
      age = tick - a.start;
    if (!a.fired && age >= a.fire) {
      a.fired = true;
      hp = Math.min(max, hp + (a.move.restore || 0) + (a.move.effect === 'heal' ? a.move.power : 0));
    }
    if (!a.hit && age >= a.impact) {
      a.hit = true;
      const hit = a.cells.some(([u, v]) => u === tx && v === ty);
      if (hit) enemy = Math.max(0, enemy - a.move.power);
      status.textContent =
        a.move.effect === 'heal'
          ? 'Recovered HP.'
          : hit
            ? 'Hit for ' + a.move.power + ' damage.'
            : 'Missed. Move the target or try another attack.';
    }
    if (!a.stepped && age >= a.duration) {
      a.stepped = true;
      x = Math.max(0, Math.min(2, x + (a.move.step === 'retreat' ? -1 : a.move.step === 'advance' ? 1 : 0)));
    }
    if (age >= Math.max(a.duration, a.impact + 12)) action = null;
  }
  const X = (n) => 24 + 48 * n,
    Y = (n) => 83 + 32 * n;
  function rect(col, left, top, w, h) {
    ctx.fillStyle = col;
    ctx.fillRect(left, top, w, h);
  }
  function draw() {
    rect('#101d36', 0, 0, 288, 164);
    rect('#1e3856', 0, 27, 288, 32);
    for (let i = 0; i < 16; i++) rect('#294e69', i * 19, 32, 1, 27);
    const a = action,
      age = a ? tick - a.start : 0;
    const shade = elementColours[elements.indexOf(a?.move.element || form?.element || project.element)] || '#fff';
    for (let v = 0; v < 3; v++)
      for (let u = 0; u < 6; u++) {
        const flash = a?.hit && age < a.impact + 11 && a.cells.some(([b, c]) => b === u && c === v);
        rect(u < 3 ? '#a44440' : '#224d99', 48 * u + 1, 60 + 32 * v, 46, 30);
        rect(flash ? shade : u < 3 ? '#dc765b' : '#4b91d6', 48 * u + 3, 62 + 32 * v, 42, 24);
        rect('#ffffff45', 48 * u + 5, 63 + 32 * v, 38, 1);
      }
    rect('#11243a', X(tx) - 12, Y(ty) - 23, 24, 23);
    rect('#acbce1', X(tx) - 10, Y(ty) - 21, 20, 14);
    rect('#1c3445', X(tx) - 7, Y(ty) - 18, 14, 6);
    rect('#ffae49', X(tx) - 2, Y(ty) - 17, 4, 4);
    let list = a && age < a.duration ? a.list : active.get('CHARACTER_IDLE');
    if (!list?.length) list = states.get('CHARACTER_IDLE');
    let t = (a && age < a.duration ? age : tick) % frameDuration(list);
    const p = list.find((f) => (t -= Math.max(1, f.ticks)) < 0);
    if (p && !p.blank && image.naturalWidth) {
      ctx.save();
      ctx.translate(X(x), Y(y));
      ctx.scale(p.flipX ? -1 : 1, p.flipY ? -1 : 1);
      ctx.drawImage(image, p.x, p.y, p.w, p.h, -p.originx, -p.originy, p.w, p.h);
      ctx.restore();
    }
    if (a?.projectile && age >= a.fire && age < a.impact && pulse.naturalWidth)
      ctx.drawImage(pulse, X(x + 1) + (age - a.fire) * 24 - 5, Y(y) - 18, 10, 6);
    if (a?.hit && age - a.impact < 10)
      for (const [u, v] of a.cells) {
        const r = 2 + age - a.impact;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(X(u), Y(v) - 11, r, 0, 2 * Math.PI);
        ctx.stroke();
      }
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 10px monospace';
    ctx.fillText('HP ' + hp + '/' + max, 7, 17);
    ctx.fillText(Math.floor(tick / 60) + 's', 131, 17);
    ctx.fillText('Target ' + enemy, 211, 17);
  }
  screen.onclick = (e) => {
    if (action) return;
    const b = screen.getBoundingClientRect();
    const u = Math.floor(((e.clientX - b.left) * 6) / b.width),
      v = Math.floor((((e.clientY - b.top) * 164) / b.height - 60) / 32);
    if (v < 0 || v > 2) return;
    if (u < 3) {
      x = u;
      y = v;
    } else {
      tx = u;
      ty = v;
    }
  };
  for (const [key, label] of Object.entries(triggers)) buttons.append(button(label, () => start(key), 'primary'));
  const toggle = button('Pause', () => {
    paused = !paused;
    toggle.textContent = paused ? 'Resume' : 'Pause';
  });
  buttons.append(toggle, button('Reset', reset));
  tools.append(
    field('Practice form', picker),
    button('Take 25% damage', () => {
      hp = Math.max(1, hp - Math.ceil(max / 4));
    }),
    button('Skip 5 seconds', () => {
      if (!action) tick += 300;
    }),
  );
  const head = element('div', undefined, 'smart-heading');
  head.append(
    element('h2', 'Practice battle'),
    button('Close practice', () => dialog.close()),
  );
  dialog.append(
    head,
    screen,
    status,
    buttons,
    tools,
    element(
      'small',
      'Click red to position your Navi or blue to move the target. Test HP, time and Special triggers or select a form directly. This simulation uses guided moves and base damage. Use Test in HubOS for custom Lua, collisions and elemental modifiers.',
    ),
  );
  let id;
  function loop(now) {
    if (!dialog.open) return;
    if (!last || paused || now - last > 500) last = now;
    while (now - last >= 1000 / 60) {
      update();
      last += 1000 / 60;
    }
    draw();
    id = requestAnimationFrame(loop);
  }
  id = requestAnimationFrame(loop);
  dialog.addEventListener('close', () => cancelAnimationFrame(id));
}
