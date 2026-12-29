import { countColours, groupColours, hexRgb, pack, recolourSheet, shiftGroup, unpack } from './recolour.js';
import { sheetLooks, themeLooks } from './looks.js';
import { colorHex, poseLabel } from './sprite-frames.js';
import { sheets } from './sprite-library.js';
import { field, input, select } from './creation-ui.js';
import { button, element } from './ui.js';
import { framePainter } from './frame-player.js';

const hex = value => colorHex(unpack(value));

export function openRecolour({ states, layers, state, active, formStates, commit }) {
  const dialog = element('dialog', undefined, 'smart-importer recolour');
  dialog.setAttribute('aria-labelledby', 'recolour-title');
  const title = element('h2', 'Recolour and themes');
  title.id = 'recolour-title';
  const form = formStates.get(state)?.form;
  const reach = select([['all', 'Every animation'], ...(form ? [['form', 'This form']] : []), ['state', 'Only ' + poseLabel(state)]], form ? 'form' : 'all');
  const layerChoice = select([['all', 'All unlocked layers'], ...layers.map((layer, i) => [i, layer.name])], 'all');
  const keepSkin = element('input');
  Object.assign(keepSkin, { type: 'checkbox', checked: true });
  const skinLabel = element('label', undefined, 'checkbox');
  skinLabel.append(keepSkin, element('span', 'Themes leave skin tones alone'));
  const head = element('div', undefined, 'smart-heading');
  head.append(title, field('Recolour', reach), field('Layer', layerChoice));

  const looks = element('div', undefined, 'recolour-looks');
  const groupList = element('div', undefined, 'recolour-groups');
  const left = element('div', undefined, 'smart-source');
  left.append(looks);
  const middle = element('div', undefined, 'smart-moves recolour-shades');
  middle.append(element('h3', 'Colour groups'), element('small', 'Pick a new colour for a whole group and its shading follows. Click a single shade to change only that one.'), groupList);
  const before = element('canvas', undefined, 'smart-player');
  const after = element('canvas', undefined, 'smart-player');
  before.setAttribute('aria-label', 'Before');
  after.setAttribute('aria-label', 'After');
  const compare = element('div', undefined, 'recolour-compare');
  for (const [name, canvas] of [['Before', before], ['After', after]]) {
    const box = element('div');
    box.append(element('small', name), canvas);
    compare.append(box);
  }
  left.prepend(compare);
  const body = element('div', undefined, 'smart-body');
  body.append(left, middle);
  const status = element('p', '', 'muted');
  status.setAttribute('role', 'status');
  const apply = button('Apply colours', () => {
    commit(recolourSheet(states, layers, changes(), includes));
    dialog.close();
  }, 'primary');
  const reset = button('Reset colours', () => { swaps = new Map(); update(); });
  const footer = element('div', undefined, 'smart-footer');
  footer.append(status, reset, button('Cancel', () => dialog.close()), apply);
  dialog.append(head, body, footer);

  let groups = [], counts = new Map(), swaps = new Map();
  const players = [framePainter(before), framePainter(after)];
  function includes(name, i) {
    if (layers[i].locked || !layers[i].visible || layerChoice.value !== 'all' && Number(layerChoice.value) !== i) return false;
    return reach.value === 'all' || name === state || reach.value === 'form' && formStates.get(name)?.form === form;
  }
  const changes = () => new Map([...swaps].filter(([from, to]) => from !== to));
  function use(next) {
    // Keep only colours in this artwork so the change count stays honest.
    swaps = new Map([...next].filter(([from]) => counts.has(from)));
    update();
  }
  function update() {
    const changed = changes();
    apply.disabled = reset.disabled = !changed.size;
    status.textContent = changed.size ? changed.size + ' of ' + counts.size + ' colours changed. You can undo this in the workshop.' : counts.size + ' colours found. Pick a theme or a group colour.';
    if (!counts.size) status.textContent = 'No visible, unlocked artwork here. Choose another layer or animation.';
    const view = new Map([[state, states.get(state)]]);
    players[0].show(view.get(state));
    players[1].show(recolourSheet(view, layers, changed, includes).get(state));
    showGroups();
  }
  function showGroups() {
    groupList.replaceChildren(...groups.map(group => {
      const row = element('div', undefined, 'recolour-group');
      const now = value => swaps.get(value) ?? value;
      const picker = input('color', hex(now(group.base.value)));
      picker.setAttribute('aria-label', 'New colour for ' + group.name);
      picker.addEventListener('change', () => {
        for (const [from, to] of shiftGroup(group, hexRgb(picker.value))) swaps.set(from, to);
        update();
      });
      const shades = element('div', undefined, 'shade-row');
      for (const { value } of group.colours) {
        const shade = input('color', hex(now(value)));
        shade.title = hex(value) + (now(value) === value ? '' : ' → ' + hex(now(value)));
        shade.setAttribute('aria-label', 'Shade ' + hex(value));
        shade.addEventListener('change', () => { swaps.set(value, pack(hexRgb(shade.value))); update(); });
        shades.append(shade);
      }
      const undo = button('Reset', () => { for (const { value } of group.colours) swaps.delete(value); update(); }, 'text-button');
      undo.disabled = !group.colours.some(({ value }) => now(value) !== value);
      undo.setAttribute('aria-label', 'Reset ' + group.name);
      row.append(picker, element('strong', group.name), undo, shades);
      return row;
    }));
  }
  function showLooks() {
    looks.replaceChildren(element('h3', 'Themes'));
    const pick = swap => use(swap(groups, keepSkin.checked));
    const list = chips => {
      const box = element('div', undefined, 'look-list');
      box.append(...chips);
      return box;
    };
    looks.append(list(themeLooks(pick)), skinLabel);
    for (const { sheet, chips } of sheetLooks(sheets, counts, pick)) looks.append(element('h3', 'Colours from ' + sheet.name), list(chips));
    if (!sheets.length) looks.append(element('small', 'Add a sheet in the Sprite Mixer to use the palettes printed on it.'));
  }
  function scan() {
    counts = countColours(states, includes);
    groups = groupColours(counts);
    swaps = new Map([...swaps].filter(([from]) => counts.has(from)));
    showLooks();
    update();
  }
  reach.addEventListener('change', scan);
  layerChoice.addEventListener('change', scan);
  dialog.addEventListener('close', () => { players.forEach(p => p.stop()); dialog.remove(); });
  document.body.append(dialog);
  dialog.showModal();
  if (layers.length > 1 && (layers[active].locked || !layers[active].visible)) layerChoice.value = 'all';
  scan();
}
