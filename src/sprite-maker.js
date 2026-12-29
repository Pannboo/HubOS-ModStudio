import { acceptedImages } from './image-import.js';
import { bitmap, framePainter } from './frame-player.js';
import { sheetLooks, themeLooks } from './looks.js';
import { createPosePage, pill, trimmed } from './pose-page.js';
import { applyTheme, fromLch, hexRgb, pack, shiftGroup, unpack } from './recolour.js';
import { colorHex, hasInk, packFrames, poseLabel } from './sprite-frames.js';
import { dropSheet, keepSheet, readSheet, sheets } from './sprite-library.js';
import { characterFrom, finalColours, finishMix, freshMix, mixParts, posed, rims } from './sprite-mix.js';
import { field, input, select } from './creation-ui.js';
import { button, element } from './ui.js';

const swatches = [['Red', '#d8322f'], ['Orange', '#f0852b'], ['Yellow', '#f4c92e'], ['Green', '#3fa648'], ['Teal', '#27b3a4'], ['Sky blue', '#48b6f0'],
  ['Blue', '#2f62d8'], ['Purple', '#7a45c4'], ['Pink', '#ee72ac'], ['Brown', '#80542f'], ['White', '#e9eef5'], ['Black', '#343947']];
const kindNames = { body: 'Body', head: 'Head', extra: 'Cape' };
// Reopening the mixer on untouched artwork brings back the choices behind it.
let last;

export function openSpriteMaker({ slot, formStates, read, commit, start, byHand }) {
  const opened = read();
  const again = last?.slot === slot && last.states === opened.states ? last : null;
  const artwork = again?.artwork ?? { states: opened.states, layers: opened.layers };
  const drawn = [...artwork.states.values()].flat().some(pose => !pose.blank && hasInk(pose));
  // Finished artwork may already have a glow. Leave it until someone changes it.
  const glowing = artwork.layers.some(layer => rims.includes(layer.name));
  const fresh = base => ({ ...freshMix(base), outline: !base && glowing ? 'keep' : null });
  let mix = again?.mix ?? fresh(null), before = mix, parts, partsKey, tab = 'character', scope = 'all', chosen, selected;
  const history = [];
  let quiet = false, dragging = false;

  const dialog = element('dialog', undefined, 'smart-importer maker');
  dialog.setAttribute('aria-labelledby', 'maker-title');
  const title = element('h2', 'Sprite Mixer');
  title.id = 'maker-title';
  const file = element('input');
  Object.assign(file, { type: 'file', accept: acceptedImages, hidden: true, multiple: true });
  file.setAttribute('aria-label', 'Sprite sheets');
  const add = button('Add sprite sheet', () => file.click(), 'primary');
  const head = element('div', undefined, 'smart-heading');
  head.append(title, file, add);

  const drop = element('div', undefined, 'smart-drop');
  drop.append(element('h2', 'Drop your sprite sheets here'),
    element('p', 'Add one sheet to start. Add more to swap heads and capes between characters.'),
    element('p', 'Drop several files at once if you like.', 'muted'));

  const body = element('div', undefined, 'maker-body');
  const stage = element('div', undefined, 'maker-stage');
  const canvas = element('canvas', undefined, 'smart-player');
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Your sprite');
  const hint = element('small', undefined, 'maker-hint');
  const show = element('select');
  const playing = on => { player.play(on); play.textContent = player.playing ? 'Pause' : 'Play'; };
  const play = button('Pause', () => {
    playing(!player.playing);
    if (tab === 'poses' && !player.playing) { poses.start(player.index); refresh(); } else player.redraw();
  });
  const surprise = button('Surprise me', () => surpriseMe());
  const undo = button('Undo', () => { if (history.length) { mix = history.pop(); refresh(); } });
  const reset = button('Start again', () => change(fresh(mix.base)));
  const row = element('div', undefined, 'button-row');
  row.append(play, surprise, undo, reset);
  const showField = field('Animation', show);
  stage.append(canvas, hint, showField, row);
  const player = Object.assign(framePainter(canvas, { size: 380, most: 7, onFrame: (i, view) => { if (tab === 'poses' && result) poses.paint(i, view); } }), { canvas });
  const poses = createPosePage({
    player, slot, formStates, artwork,
    ctx: {
      get mix() { return mix; }, get parts() { return parts; }, get result() { return result; },
      animation: () => show.value,
      change: (next, remember) => change(next, remember),
      refresh: () => refresh(),
      message: (text, error) => message(text, error),
      pause: () => playing(false),
      play: () => playing(true),
      remember(was) { if (was !== mix) { history.push(was); refresh(); } },
      // Redraw the preview without rebuilding the page a slider is on.
      quietly(change) { quiet = true; try { change(); } finally { quiet = false; } },
      sameKind: (a, b) => colourKinds().get(a) === colourKinds().get(b),
    },
  });

  const panel = element('div', undefined, 'maker-panel');
  const tabs = element('div', undefined, 'maker-tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'What to change');
  const pages = [['character', 'Character'], ['parts', 'Head and cape'], ['poses', 'Poses'], ['colours', 'Colours'], ['effects', 'Effects']];
  const tabButtons = pages.map(([id, name]) => {
    const control = button(name, () => openTab(id));
    control.dataset.tab = id;
    return control;
  });
  tabs.append(...tabButtons);
  const page = element('div', undefined, 'maker-page');
  panel.append(tabs, page);
  body.append(stage, panel);

  const status = element('p', '', 'muted');
  status.setAttribute('role', 'status');
  const use = button('Use this sprite', () => { if (apply()) dialog.close(); }, 'primary');
  const hand = button('Mix by hand', () => {
    if (changed() && !apply()) return;
    dialog.close();
    byHand(mix.base ?? sheets.at(-1));
  }, 'text-button');
  hand.title = 'Choose poses, cut any part and place it yourself';
  const footer = element('div', undefined, 'smart-footer');
  footer.append(status, hand, button('Cancel', () => dialog.close()), use);
  dialog.append(head, drop, body, footer);

  function message(text, error = false) {
    status.textContent = text;
    status.className = error ? 'check-error' : 'muted';
  }
  const changed = () => mix !== before && Boolean(result);
  const people = () => sheets.map(sheet => characterFrom(sheet, slot)).filter(Boolean);
  let result;

  function change(next, remember = true) {
    if (remember) { history.push(mix); if (history.length > 60) history.shift(); }
    mix = { ...mix, ...next };
    refresh();
  }

  function openTab(id) {
    if (tab === 'poses') poses.leave();
    if (id !== tab && id === 'poses') { poses.start(); playing(false); } else if (id !== 'poses' && tab === 'poses') playing(true);
    tab = id;
    refresh();
  }
  let kindsFor, kindMap;
  function colourKinds() {
    if (kindsFor !== parts) {
      kindsFor = parts;
      kindMap = new Map();
      for (const list of Object.values(parts.groups)) list.forEach((group, i) => { for (const { value } of group.colours) if (!kindMap.has(value)) kindMap.set(value, i + ' ' + group.name); });
    }
    return kindMap;
  }

  function build() {
    if (!mix.base && !drawn) return false;
    // Colours change far more often than parts, so keep the assembled parts.
    const { base, cape, head, headX, headY, neck, extra, extraX, extraY, extraFront, outline } = mix;
    const key = [base?.id, cape, head?.id, headX, headY, neck, extra?.id, extraX, extraY, extraFront, outline === 'keep',
      ...Object.entries(mix.poses).map(([name, list]) => name + JSON.stringify(list.map(entry => entry.from)))].join();
    if (key !== partsKey) {
      parts = mixParts(mix, artwork, slot, formStates);
      partsKey = key;
    }
    result = finishMix(mix, posed(mix, parts));
    return true;
  }

  function apply() {
    if (opened.layers.some(layer => layer.locked)) { message('Some layers are locked. Unlock them in the workshop, then try again.', true); return false; }
    try {
      packFrames(result.states);
      const state = parts.touched.has(opened.state) ? opened.state : [...parts.touched][0];
      commit({ states: result.states, layers: result.layers, state, index: result.layers.length - 1 });
      last = { slot, states: read().states, artwork, mix };
      before = mix;
      return true;
    } catch (error) { message(error.message, true); return false; }
  }

  function label(name) {
    const form = formStates.get(name);
    return form ? form.form.name + ' · ' + poseLabel(form.base) : poseLabel(name);
  }
  function showPreview() {
    const names = [...parts.touched].filter(name => result.states.get(name)?.some(pose => !pose.blank && hasInk(pose)));
    const wanted = show.value || (slot === 'overworld' ? 'WALK_D' : 'all');
    const options = [...(tab === 'poses' ? [] : [['all', 'Every animation in turn']]), ...names.map(name => [name, label(name)])];
    show.replaceChildren(...select(options, '').children);
    show.value = options.some(([value]) => value === wanted) ? wanted : options.find(([value]) => /^(all|WALK_D|.*IDLE)$/.test(value))?.[0] ?? options[0][0];
    const seen = new Set();
    player.show(show.value !== 'all' ? result.states.get(show.value) : names.flatMap(name => {
      const frames = result.states.get(name);
      const id = frames.map(pose => pose.pixels);
      if (id.every(pixels => seen.has(pixels))) return [];
      id.forEach(pixels => seen.add(pixels));
      // Hold a single pose long enough to look at it.
      return frames.length > 1 ? frames : [{ ...frames[0], ticks: Math.max(40, frames[0].ticks) }];
    }), { room: tab === 'poses' ? 10 : 0, hold: dragging });
  }

  function refresh() {
    if (!dialog.isConnected) return;
    if (quiet) { build(); showPreview(); return; }
    const ready = Boolean(mix.base || drawn);
    drop.hidden = ready || Boolean(sheets.length);
    body.hidden = !drop.hidden;
    if (tab !== 'character' && !ready) tab = 'character';
    try {
      result = undefined;
      if (ready && build()) {
        showPreview();
        message(result.notes.join(' '));
      }
    } catch (error) {
      // Go back to the last choice that worked.
      const problem = error.message;
      if (history.length) { mix = history.pop(); partsKey = undefined; refresh(); }
      message(problem, true);
      return;
    }
    stage.hidden = !result;
    use.disabled = !changed();
    hand.hidden = !sheets.length && !drawn;
    undo.disabled = !history.length;
    reset.disabled = !result;
    surprise.disabled = !result;
    for (const control of tabButtons) {
      control.setAttribute('aria-pressed', String(control.dataset.tab === tab));
      control.disabled = control.dataset.tab !== 'character' && !result;
    }
    hint.textContent = tab === 'poses' ? { move: 'Drag the sprite to move it.', part: 'Tap a part, or draw around it.' }[poses.tool] ?? '' : tab === 'parts' && (mix.head || mix.extra) ? 'Drag on the sprite to move the ' + (moving() === 'extra' ? 'cape' : 'head') + ', or use the arrow keys.'
      : 'Click any colour on the sprite to change it.';
    canvas.classList.toggle('moving', tab === 'parts' && Boolean(moving()) || tab === 'poses' && poses.tool === 'move');
    const at = page.scrollTop, same = page.dataset.tab === tab;
    page.dataset.tab = tab;
    const focus = same && page.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent : '';
    page.replaceChildren(...({ character: characterPage, parts: partsPage, poses: poses.nodes, colours: coloursPage, effects: effectsPage })[tab]());
    if (same) page.scrollTop = at;
    if (focus) [...page.querySelectorAll('button, input, select')].find(node => (node.getAttribute('aria-label') ?? node.textContent) === focus)?.focus({ preventScroll: true });
  }

  function card(name, picture, on, pick, note) {
    const item = button('', pick, 'maker-card');
    item.setAttribute('aria-pressed', String(on));
    if (picture) item.append(picture);
    item.append(element('strong', name));
    if (note) item.append(element('small', note));
    return item;
  }
  const cards = (...items) => { const box = element('div', undefined, 'maker-cards'); box.append(...items); return box; };
  const more = () => card('Add another sheet', element('span', '+', 'maker-plus'), false, () => file.click());

  const elsewhere = sheet => ['battle', 'overworld'].find(other => other !== slot && characterFrom(sheet, other));
  function characterPage() {
    const items = [];
    if (drawn) {
      const pose = [...artwork.states.values()].flat().find(p => !p.blank && hasInk(p));
      items.push(card('Current artwork', trimmed(pose), !mix.base, () => mix.base && change({ base: null, poses: {}, cape: true, colours: freshMix().colours, outline: mix.outline ?? fresh(null).outline })));
    }
    for (const sheet of sheets) {
      const person = characterFrom(sheet, slot);
      const own = person && [...person.states.keys()].length;
      items.push(person
        ? card(sheet.name, trimmed(person.idle), mix.base === sheet, () => mix.base !== sheet && change({ base: sheet, poses: {}, cape: true, colours: { ...mix.colours, body: new Map() }, outline: mix.outline === 'keep' ? null : mix.outline }), own + (own === 1 ? ' animation' : ' animations'))
        : card(sheet.name, null, false, () => { dialog.close(); byHand(sheet); }, elsewhere(sheet)
          ? 'This sheet belongs in ' + elsewhere(sheet) + ' artwork. You can still choose poses by hand.'
          : 'This layout isn’t one the Studio knows. Choose its poses by hand.'));
    }
    const nodes = [element('p', 'Pick the character to start from. Every animation is set up for you.'), cards(...items, more())];
    if (sheets.length) {
      const list = element('div', undefined, 'button-row');
      for (const sheet of sheets) {
        if ([mix.base, mix.head, mix.extra].includes(sheet)) continue;
        list.append(button('Close ' + sheet.name, () => { dropSheet(sheet); refresh(); }, 'text-button'));
      }
      if (list.children.length) nodes.push(list);
    }
    return nodes;
  }

  const moving = () => selected === 'extra' && mix.extra ? 'extra' : mix.head ? 'head' : mix.extra ? 'extra' : null;
  function partsPage() {
    const all = people();
    const heads = all.filter(p => p.head && p.sheet !== mix.base);
    const capes = all.filter(p => p.cape && p.sheet !== mix.base);
    const base = mix.base && characterFrom(mix.base, slot);
    const nodes = [element('h3', 'Head')];
    nodes.push(cards(card('Keep its own', base?.head ? bitmap(base.head.part) : null, !mix.head, () => mix.head && change({ head: null, headX: 0, headY: 0, neck: 0 })),
      ...heads.map(p => card(p.name, bitmap(p.head.part), mix.head === p.sheet, () => {
        selected = 'head';
        if (mix.head !== p.sheet) change({ head: p.sheet, headX: 0, headY: 0, colours: { ...mix.colours, head: new Map() } });
      })), more()));
    if (mix.head) {
      const line = input('range', mix.neck, { min: -6, max: 6, step: 1 });
      line.addEventListener('change', () => change({ neck: line.valueAsNumber }));
      nodes.push(nudge('head'), field('Neck line, higher to lower', line));
    }
    nodes.push(element('h3', 'Cape'));
    const options = [];
    if (base?.cape) {
      options.push(card('Keep its own', trimmed({ ...base.idle, pixels: base.idle.cels[1] }), mix.cape && !mix.extra, () => change({ cape: true, extra: null })),
        card('No cape', null, !mix.cape && !mix.extra, () => change({ cape: false, extra: null })));
    } else options.push(card('No cape', null, !mix.extra, () => mix.extra && change({ extra: null })));
    options.push(...capes.map(p => card(p.name, trimmed({ ...p.idle, pixels: p.idle.cels[1] }), mix.extra === p.sheet, () => {
      selected = 'extra';
      if (mix.extra !== p.sheet) change({ extra: p.sheet, cape: false, extraX: 0, extraY: 0, colours: { ...mix.colours, extra: new Map() } });
    })));
    nodes.push(cards(...options));
    if (!base?.cape && !capes.length) nodes.push(element('small', 'Add a sheet with a caped character to borrow its cape.'));
    if (mix.extra) {
      const where = element('div', undefined, 'button-row');
      where.append(pill('Behind the body', !mix.extraFront, () => change({ extraFront: false })), pill('In front', mix.extraFront, () => change({ extraFront: true })));
      nodes.push(where, nudge('extra'));
    }
    return nodes;
  }
  function move(kind, dx, dy, remember = true) {
    selected = kind;
    const [x, y] = kind === 'head' ? ['headX', 'headY'] : ['extraX', 'extraY'];
    const limit = v => Math.max(-40, Math.min(40, v));
    change({ [x]: limit(mix[x] + dx), [y]: limit(mix[y] + dy) }, remember);
  }
  function nudge(kind) {
    const name = kind === 'head' ? 'head' : 'cape';
    const box = element('div', undefined, 'button-row');
    for (const [arrow, way, dx, dy] of [['←', 'left', -1, 0], ['→', 'right', 1, 0], ['↑', 'up', 0, -1], ['↓', 'down', 0, 1]]) {
      const control = button(arrow, () => move(kind, dx, dy));
      control.setAttribute('aria-label', 'Move ' + name + ' ' + way);
      box.append(control);
    }
    box.prepend(element('span', 'Move ' + name));
    return box;
  }

  const kinds = () => Object.keys(kindNames).filter(kind => parts.groups[kind].length);
  const inScope = () => kinds().filter(kind => scope === 'all' || kind === scope);
  function recolour(swap) {
    const colours = { ...mix.colours };
    for (const kind of inScope()) colours[kind] = new Map(swap(parts.groups[kind], mix.keepSkin, kind === 'extra' && scope === 'all'));
    change({ colours });
  }
  function paint(kind, group, rgb) {
    chosen = kind + group.base.value;
    const swaps = shiftGroup(group, rgb);
    change({ colours: { ...mix.colours, [kind]: new Map([...mix.colours[kind], ...swaps]) } });
  }
  function coloursPage() {
    const list = kinds();
    if (scope !== 'all' && !list.includes(scope)) scope = 'all';
    const nodes = [];
    if (list.length > 1) {
      const which = element('div', undefined, 'button-row');
      which.append(...['all', ...list].map(kind => pill(kind === 'all' ? 'Everything' : kindNames[kind], scope === kind, () => { scope = kind; refresh(); })));
      nodes.push(which);
    }
    const box = chips => { const look = element('div', undefined, 'look-list'); look.append(...chips); return look; };
    nodes.push(element('h3', 'Themes'), box(themeLooks(recolour)));
    const counts = new Map();
    for (const kind of inScope()) for (const [value, count] of parts.counts[kind]) counts.set(value, (counts.get(value) ?? 0) + count);
    for (const { sheet, chips } of sheetLooks(sheets, counts, recolour)) {
      const found = element('details');
      found.open = opened.palettes?.has(sheet.id) ?? false;
      found.addEventListener('toggle', () => { (opened.palettes ??= new Set())[found.open ? 'add' : 'delete'](sheet.id); });
      found.append(element('summary', 'Colours from ' + sheet.name + ' (' + chips.length + ')'), box(chips));
      nodes.push(found);
    }
    nodes.push(element('h3', 'One colour at a time'));
    for (const kind of inScope()) {
      const now = finalColours(mix, parts, kind);
      for (const group of parts.groups[kind]) {
        const id = kind + group.base.value;
        const name = (list.length > 1 ? kindNames[kind] + ' · ' : '') + group.name;
        const line = element('div', undefined, 'maker-colour');
        line.classList.toggle('current', chosen === id);
        line.dataset.group = id;
        const picker = input('color', colorHex(unpack(now.get(group.base.value) ?? group.base.value)));
        picker.setAttribute('aria-label', 'Any colour for ' + name);
        picker.addEventListener('change', () => paint(kind, group, hexRgb(picker.value)));
        const dots = element('div', undefined, 'maker-dots');
        dots.append(...swatches.map(([colour, hex]) => {
          const dot = button('', () => paint(kind, group, hexRgb(hex)), 'dot');
          dot.style.background = hex;
          dot.title = colour;
          dot.setAttribute('aria-label', name + ' to ' + colour.toLowerCase());
          return dot;
        }));
        const back = button('Reset', () => {
          const kept = new Map(mix.colours[kind]);
          for (const { value } of group.colours) kept.delete(value);
          change({ colours: { ...mix.colours, [kind]: kept } });
        }, 'text-button');
        back.disabled = !group.colours.some(({ value }) => mix.colours[kind].has(value));
        back.setAttribute('aria-label', 'Reset ' + name);
        line.append(picker, element('strong', name), back, dots);
        nodes.push(line);
      }
    }
    nodes.push(element('h3', 'All colours together'));
    const sliders = element('div', undefined, 'maker-sliders');
    for (const [key, name, low, high] of [['hue', 'Shift colours', -180, 180], ['vivid', 'Dull to vivid', -100, 100], ['light', 'Dark to light', -100, 100]]) {
      const slider = input('range', mix[key], { min: low, max: high, step: 5 });
      let from;
      // Preview while dragging, but keep one undo step for the whole drag.
      slider.addEventListener('input', () => {
        from ??= mix;
        mix = { ...mix, [key]: slider.valueAsNumber };
        build();
        showPreview();
      });
      slider.addEventListener('change', () => { if (from) history.push(from); from = undefined; refresh(); });
      sliders.append(field(name, slider));
    }
    const skin = element('label', undefined, 'checkbox');
    const keep = Object.assign(element('input'), { type: 'checkbox', checked: mix.keepSkin });
    keep.addEventListener('change', () => change({ keepSkin: keep.checked }));
    skin.append(keep, element('span', 'Leave skin tones alone'));
    const plain = button('Original colours', () => change({ colours: freshMix().colours, hue: 0, vivid: 0, light: 0 }));
    plain.disabled = !mix.hue && !mix.vivid && !mix.light && !Object.values(mix.colours).some(map => map.size);
    nodes.push(sliders, skin, plain);
    return nodes;
  }

  function effectsPage() {
    const outline = element('div', undefined, 'button-row');
    outline.append(...[...(glowing && !mix.base ? [['keep', 'As it is']] : []), [null, 'None'], ['thin', 'Outline'], ['glow', 'Glow']].map(([value, name]) => pill(name, mix.outline === value, () => change({ outline: value }))));
    const nodes = [element('h3', 'Around the sprite'), outline];
    if (mix.outline && mix.outline !== 'keep') {
      const dots = element('div', undefined, 'maker-dots');
      const picker = input('color', mix.outlineColour);
      picker.setAttribute('aria-label', 'Any outline colour');
      picker.addEventListener('change', () => change({ outlineColour: picker.value }));
      dots.append(picker, ...swatches.map(([name, hex]) => {
        const dot = button('', () => change({ outlineColour: hex }), 'dot');
        dot.style.background = hex;
        dot.title = name;
        dot.setAttribute('aria-label', name + ' outline');
        return dot;
      }));
      nodes.push(dots);
    }
    const speed = element('div', undefined, 'button-row');
    speed.append(...[[.6, 'Slow'], [1, 'Normal'], [1.4, 'Fast'], [2, 'Very fast']].map(([value, name]) => pill(name, mix.speed === value, () => change({ speed: value }))));
    nodes.push(element('h3', 'Animation speed'), speed);
    return nodes;
  }

  function surpriseMe() {
    const any = list => list[Math.floor(Math.random() * list.length)];
    const next = {};
    const others = people().filter(p => p.sheet !== mix.base);
    const heads = others.filter(p => p.head), capes = others.filter(p => p.cape);
    if (heads.length) Object.assign(next, { head: any([null, ...heads.map(p => p.sheet)]), headX: 0, headY: 0, neck: 0 });
    if (capes.length) Object.assign(next, { extra: any([null, ...capes.map(p => p.sheet)]), extraX: 0, extraY: 0 });
    const previous = mix;
    try {
      const trial = { ...mix, ...next };
      const made = mixParts(trial, artwork, slot, formStates);
      // Pick hues that sit well together instead of three random ones.
      const hue = Math.random() * 360, turn = any([30, 120, 180, 210]);
      const shade = (l, c, h) => colorHex(fromLch({ l, c, h: (h + 360) % 360 }));
      const colours = [shade(.5 + Math.random() * .25, .17, hue), shade(.42 + Math.random() * .2, .12, hue + turn), shade(.82, .11, hue - turn)];
      next.colours = {};
      Object.keys(kindNames).forEach((kind, i) => { next.colours[kind] = applyTheme(made.groups[kind], [...colours.slice(i % 2), ...colours], mix.keepSkin); });
      change({ ...next, hue: 0, vivid: 0, light: 0 });
    } catch (error) { mix = previous; refresh(); message(error.message, true); }
  }

  // Click a colour to edit it, or drag the borrowed part.
  const spot = event => {
    const box = canvas.getBoundingClientRect();
    const scale = Math.min(box.width / canvas.width, box.height / canvas.height);
    return { u: (event.clientX - box.left - (box.width - canvas.width * scale) / 2) / scale, v: (event.clientY - box.top - (box.height - canvas.height * scale) / 2) / scale, scale: scale * player.zoom };
  };
  let grab;
  canvas.addEventListener('pointerdown', event => {
    if (event.button || !result) return;
    event.preventDefault();
    canvas.focus();
    const { u, v, scale } = spot(event);
    if (tab === 'poses') {
      dragging = poses.down({ u, v });
      if (dragging) canvas.setPointerCapture(event.pointerId);
      return;
    }
    const part = tab === 'parts' && moving();
    if (part) {
      grab = { part, x: event.clientX, y: event.clientY, scale, from: mix };
      canvas.setPointerCapture(event.pointerId);
      return;
    }
    const hit = player.at(u, v);
    if (!hit) return;
    const p = (hit.y * hit.pose.w + hit.x) * 4;
    const extraLayers = result.layers.length - parts.layers.length;
    for (let i = result.layers.length - 1; i >= extraLayers; i--) {
      const cel = hit.pose.cels[i], kind = parts.kinds[i - extraLayers];
      if (!cel?.[p + 3] || !result.layers[i].visible || !kindNames[kind]) continue;
      const value = pack([cel[p], cel[p + 1], cel[p + 2]]);
      const now = finalColours(mix, parts, kind);
      const group = parts.groups[kind].find(g => g.colours.some(c => (now.get(c.value) ?? c.value) === value));
      if (!group) return;
      chosen = kind + group.base.value;
      tab = 'colours';
      if (scope !== kind) scope = 'all';
      refresh();
      const line = page.querySelector('.maker-colour.current');
      line?.scrollIntoView({ block: 'center' });
      line?.querySelector('.dot')?.focus({ preventScroll: true });
      return;
    }
  });
  canvas.addEventListener('pointermove', event => {
    if (dragging) return quietly(() => poses.move(spot(event)));
    if (!grab) return;
    const dx = Math.round((event.clientX - grab.x) / grab.scale), dy = Math.round((event.clientY - grab.y) / grab.scale);
    const [x, y] = grab.part === 'head' ? ['headX', 'headY'] : ['extraX', 'extraY'];
    const goalX = grab.from[x] + dx, goalY = grab.from[y] + dy;
    if (mix[x] !== goalX || mix[y] !== goalY) move(grab.part, goalX - mix[x], goalY - mix[y], false);
  });
  const quietly = change => { quiet = true; try { change(); } finally { quiet = false; } };
  canvas.addEventListener('lostpointercapture', () => {
    if (dragging) {
      dragging = false;
      const was = poses.up();
      if (was) history.push(was);
      refresh();
      return;
    }
    if (grab && mix !== grab.from) { history.push(grab.from); refresh(); }
    grab = undefined;
  });
  canvas.addEventListener('keydown', event => {
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    const part = tab === 'parts' && moving();
    if (delta && tab === 'poses' && poses.key(...delta)) return event.preventDefault();
    if (!delta || !part) return;
    event.preventDefault();
    move(part, ...delta);
  });

  async function addFiles(files) {
    let added;
    for (const upload of files) {
      message('Reading ' + upload.name + '…');
      await new Promise(resolve => setTimeout(resolve));
      try {
        added = keepSheet(upload.name, await readSheet(upload));
      } catch (error) { message(upload.name + ' · ' + error.message, true); return; }
      if (!dialog.isConnected) return;
      if (!mix.base && !drawn && characterFrom(added, slot)) change({ base: added }, false);
    }
    if (!added) return;
    refresh();
    if (!status.textContent) message(characterFrom(added, slot) ? added.name + ' is ready to use.' : added.name + ' has ' + added.count + ' poses to choose by hand.');
  }

  show.addEventListener('change', () => {
    if (tab === 'poses') { poses.start(); refresh(); } else if (result) showPreview();
  });
  file.addEventListener('change', () => { addFiles([...file.files]); file.value = ''; });
  dialog.addEventListener('dragover', event => event.preventDefault());
  dialog.addEventListener('drop', event => { event.preventDefault(); addFiles([...event.dataTransfer.files]); });
  dialog.addEventListener('close', () => { player.stop(); dialog.remove(); });
  document.body.append(dialog);
  dialog.showModal();
  if (!mix.base && (start || !drawn)) {
    const first = start ?? sheets.find(sheet => characterFrom(sheet, slot));
    if (first && characterFrom(first, slot)) mix = fresh(first);
  }
  refresh();
}
