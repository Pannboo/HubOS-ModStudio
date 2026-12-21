import { dependencies, periods } from './client-packages.js';
import { elementTip } from './elements.js';
import { savedProjects } from './storage.js';
import { button, element } from './ui.js';

export function dependencyEditor(project, changed) {
  const panel = element('details', undefined, 'package-files');
  panel.open = project.kind === 'pack';
  panel.append(element('summary', project.kind === 'pack' ? 'Included mods' : 'Other required mods'),
    element('p', 'Choose saved mods or enter package IDs separated by commas. Share and install the linked mods separately.', 'muted'));
  const projects = savedProjects();
  for (const [key, title] of Object.entries(dependencies)) {
    const group = element('label', undefined, 'field');
    const input = element('input');
    input.value = project.dependencies[key];
    input.addEventListener('input', () => { project.dependencies[key] = input.value; changed(); });
    group.append(element('span', title), input);
    panel.append(group);
    const choices = element('div', undefined, 'button-row');
    panel.append(choices);
    const kinds = { cards: 'card', augments: 'augment', libraries: 'library', tile_states: 'tile_state', statuses: 'status', characters: 'encounter' };
    projects.then((items) => {
      for (const item of items) {
        if (item.kind !== kinds[key] || !item.id || item.id === project.id) continue;
        const id = item.kind === 'encounter' ? item.id + '.enemy' : item.id;
        choices.append(button('Add ' + item.name, () => {
          input.value = [...new Set([...input.value.split(/[\s,]+/).filter(Boolean), id])].join(', ');
          input.dispatchEvent(new Event('input'));
        }));
      }
    }).catch(() => choices.append(element('small', 'Type the IDs manually if saved projects are unavailable.')));
  }
  return panel;
}

export function linkedEffect(project, changed) {
  const isPanel = project.preset === 'panel';
  const key = isPanel ? 'tileKey' : 'statusKey';
  const id = isPanel ? 'tileId' : 'statusId';
  const group = element('div', undefined, 'move-section');
  const label = element('label', undefined, 'field');
  const select = element('select');
  const empty = element('option', isPanel ? 'Choose a saved battle panel' : 'No extra status');
  empty.value = '';
  select.append(empty);
  label.append(element('span', isPanel ? 'Battle panel' : 'Linked effects', 'field-name'), select);
  group.append(label, element('small', 'Save a ' + (isPanel ? 'battle panel' : 'status') + ' project to choose it here. Install both packages in HubOS.'));
  if (project[id]) {
    const option = element('option', project[key] + ' · ' + project[id]);
    option.value = project[id];
    option.dataset.symbol = project[key];
    select.append(option);
    select.value = project[id];
  }
  savedProjects().then(items => {
    for (const item of items) {
      if (item.kind !== (isPanel ? 'tile_state' : 'status') || !item.id) continue;
      const symbol = isPanel ? item.stateName : item.flagName;
      if (item.id === project[id] && symbol === project[key]) continue;
      const option = element('option', item.name + ' · ' + symbol);
      option.value = item.id;
      option.dataset.symbol = symbol;
      select.append(option);
    }
  }).catch(() => group.append(element('small', 'Saved projects could not be read.')));
  select.addEventListener('change', () => {
    project[id] = select.value;
    project[key] = select.selectedOptions[0].dataset.symbol ?? '';
    changed();
  });
  return group;
}

export function renderClientDetails(content, p, { field, grid, numberField, checkbox, changed }) {
  const check = (key, label) => checkbox(label, p[key], value => { p[key] = value; });
  switch (p.kind) {
    case 'encounter': {
      content.append(grid(field('enemyName', 'Enemy name'), numberField('enemyHealth', 'Enemy HP', 1, 9999),
        numberField('enemyDamage', 'Shot damage', 0, 9999, 'Use zero for a practice dummy.'),
        numberField('enemyDelay', 'Time between shots', 15, 3600, '60 frames is one second.')),
      element('h3', 'Enemy positions'), element('p', 'Select squares on the right side of the battlefield. Each enemy shoots along its row.', 'muted'));
      const board = element('div', undefined, 'enemy-board');
      const selected = new Set(p.formation.split(' ').filter(Boolean));
      for (let y = 1; y <= 3; y++) {
        for (let x = 1; x <= 6; x++) {
          if (x <= 3) { board.append(element('span', x === 2 && y === 2 ? 'You' : '')); continue; }
          const key = x + ',' + y;
          const place = button('', () => {
            if (selected.has(key)) selected.delete(key);
            else selected.add(key);
            p.formation = [...selected].join(' ');
            update();
            changed();
          });
          function update() {
            place.textContent = selected.has(key) ? '◆' : '+';
            place.setAttribute('aria-pressed', selected.has(key));
          }
          update();
          place.setAttribute('aria-label', 'Enemy at column ' + x + ', row ' + y);
          board.append(place);
        }
      }
      content.append(board);
      break;
    }
    case 'status':
      content.append(grid(field('flagName', 'Status key', { help: 'Keep the generated name or use letters and digits. This links your status to a chip.' }),
        numberField('duration', 'Duration in frames', 1, 36000, '60 frames is one second.')),
      check('blocksActions', 'Stop attacks and other actions'), check('blocksMobility', 'Stop movement'), check('ailment', 'Count as an ailment'));
      const conflicts = element('details');
      conflicts.append(element('summary', 'Interactions with other statuses'), element('small', 'Separate status keys with commas.'),
        field('exclusions', 'Mutually exclusive statuses'), field('blockedBy', 'Blocked by'), field('blocksFlags', 'Blocks these effects'));
      content.append(conflicts);
      break;
    case 'tile_state':
      content.append(grid(field('stateName', 'Panel key', { help: 'This name connects the panel to your chip.' }),
        numberField('lifetime', 'Lifetime in frames', 0, 36000, '60 frames is one second. Zero lasts until replaced.'),
        numberField('panelHP', 'HP on entry', -9999, 9999, 'A positive value heals. A negative value deals damage. Holes skip this effect.')),
      check('hole', 'Make this panel a hole'), check('hideFrame', 'Hide the panel border'), check('hideBody', 'Hide the original panel surface'));
      break;
    case 'resource':
      content.append(field('period', 'When should the background appear?', { choices: periods.map(time => [time, time === 'ALL' ? 'All day' : time[0] + time.slice(1).toLowerCase()]) }));
      break;
    case 'library':
      content.append(numberField('power', 'Shared power', 0, 9999, 'Other scripts can read this value alongside your element and artwork.'));
      break;
  }
}

export function describeElement(wrapper, project) {
  const input = wrapper.querySelector('select');
  const help = element('small');
  const explain = () => {
    help.textContent = project.kind === 'tile_state'
      ? 'A matching attack clears this panel. Choose None to disable cleansing.'
      : elementTip(input.value);
  };
  input.addEventListener('input', explain);
  explain();
  wrapper.append(help);
  return wrapper;
}
