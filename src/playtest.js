import { modKinds } from './mod-kinds.js';
import { newProject, packageDependencies, shapeProject } from './project.js';
import { applyStarter } from './starter.js';
import { button, element } from './ui.js';

const dependencyKinds = { cards: ['card'], tile_states: ['tile_state'], statuses: ['status'], libraries: ['library', 'pack'], augments: ['augment'], characters: ['encounter'] };

// Include only dependencies referenced by the draft. A test never imports the
// user's normal game folder, unrelated mods, or an old save.
export function practiceProjects(project, saved, starter = kind => applyStarter(newProject(kind, 'practice'))) {
  const items = [project];
  const add = kind => {
    const item = starter(kind);
    item.id = 'studio.practice.' + kind;
    items.push(item);
    return item;
  };
  if (project.kind !== 'encounter') add('encounter');
  if (project.kind !== 'player') {
    const player = add('player');
    let chip;
    if (project.kind === 'card') chip = project;
    if (project.kind === 'status') {
      chip = add('card');
      chip.statusKey = project.flagName;
      chip.statusId = project.id;
    }
    if (project.kind === 'tile_state') {
      chip = add('card');
      chip.preset = 'panel';
      chip.tileKey = project.stateName;
      chip.tileId = project.id;
    }
    if (chip) {
      // Give the practice Navi a test shortcut, even with an empty folder.
      player.dependencies.cards = chip.id;
      player.practiceCard = { id: chip.id, code: chip.codes.split(/[\s,]+/).find(Boolean) };
    }
  }
  const matches = (item, key, id) => dependencyKinds[key].includes(item.kind) &&
    (key === 'characters' ? item.id + '.enemy' : item.id) === id;
  for (const item of items) {
    for (const [key, ids] of Object.entries(packageDependencies(item))) {
      for (const id of ids) {
        if (items.some(other => matches(other, key, id))) continue;
        const linked = saved.filter(other => matches(other, key, id));
        if (linked.length !== 1) throw new Error('Test needs one saved project with ID ' + id + '. ' +
          (linked.length ? 'Give duplicate projects different IDs.' : 'Open and save the linked project first.'));
        const dep = shapeProject(linked[0], linked[0].key);
        if ((key === 'statuses' && item.statusId === id && item.statusKey !== dep.flagName) ||
            (key === 'tile_states' && item.tileId === id && item.tileKey !== dep.stateName)) {
          throw new Error('The linked effect changed. Select it again in Details before testing.');
        }
        items.push(dep);
      }
    }
  }
  return items;
}

export async function buildPlaytest(draft, files, saved, compile) {
  const items = practiceProjects(draft, saved);
  return Promise.all(items.map(async item => {
    const output = item === draft ? files : await compile(item);
    return { folder: modKinds[item.kind].folder, id: item.id, files: output };
  }));
}

export function desktopControls(test, report) {
  const api = window.studioDesktop;
  if (!api) return;
  let state = {};
  let busy = false;
  let current;
  const start = button('Test in HubOS', async () => {
    if (state.running) {
      try { update(await api.stop()); } catch (error) { report(error); }
    } else await test();
  });
  start.id = 'playtest';
  document.querySelector('.top-actions').prepend(start);
  const settings = element('section', undefined, 'game-settings');
  const info = element('small');
  const choose = button('Choose game', async () => {
    try { update(await api.choose()); } catch (error) { report(error); }
  });
  const link = element('a', 'Get HubOS ↗', 'docs-link');
  link.href = 'https://github.com/Hub-OS/Hub-OS/releases/latest';
  link.target = '_blank';
  link.rel = 'noreferrer';
  const status = element('p', undefined, 'muted');
  status.setAttribute('role', 'status');
  settings.append(element('h3', 'Game testing'), info, choose, link, status);
  document.querySelector('.sidebar').insertBefore(settings, document.getElementById('project-list'));
  let instructions;
  function update(next = state) {
    state = next;
    start.disabled = busy || state.starting || (!current && !state.running);
    start.textContent = state.starting ? 'Starting…' : state.running ? 'Stop test' : 'Test in HubOS';
    choose.disabled = busy || state.starting || state.running;
    choose.textContent = state.exe ? 'Change game' : 'Choose game';
    info.textContent = state.exe ? 'Ready · muted test' : 'Extract HubOS, then select ' + (state.gameName || 'the game') + ' in its folder.';
    info.title = state.exe || '';
    status.textContent = state.running ? instructions || 'Test running in a separate game window.' :
      state.message || 'Tests use a temporary save and leave your regular mods alone.';
  }
  api.onStatus(update);
  api.status().then(update).catch(report);
  return {
    refresh(project, preparing) { current = project; busy = preparing; update(); },
    async launch(project, packages) {
      const sim = 'Open Sim → ' + (project.kind === 'encounter' ? project.name : 'Prism Drill') + '. Press Enter then Space at Card Select. ';
      const tips = {
        card: 'Press F to use your chip. Move next to the enemy for a close attack.',
        status: 'Press F to shoot a chip with your status.',
        tile_state: 'Press F to place your panel, then step onto it.',
        augment: 'First equip your boost in Navi → Blocks or Drives.',
        resource: 'Check the main menu background. The selected time of day must match.',
        library: 'Your library is loaded. Its effects need a mod that uses it.',
        pack: 'Your saved dependencies are loaded for this test.',
      };
      instructions = project.kind === 'resource' ? tips.resource : project.kind === 'augment'
        ? tips.augment + ' ' + sim : sim + (tips[project.kind] || 'Use arrows to move, Shift to shoot and F for Special.');
      update(await api.start(packages));
    },
  };
}
