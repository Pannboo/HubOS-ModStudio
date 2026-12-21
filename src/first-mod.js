import { elementChoices, elementTip } from './elements.js';
import { newProject, inspect } from './project.js';
import { applyStarter, customiseStarter } from './starter.js';
import { button, element } from './ui.js';

function choice(title, entries, value) {
  const select = element('select');
  select.setAttribute('aria-label', title);
  for (const [id, name] of entries) {
    const option = element('option', name);
    option.value = id;
    select.append(option);
  }
  select.value = value;
  return select;
}

function field(title, input) {
  const wrapper = element('label', undefined, 'field');
  wrapper.append(element('span', title, 'field-name'), input);
  return wrapper;
}

export function firstMod(openProject, cancel) {
  const section = element('section', undefined, 'first-mod panel');
  const key = crypto.randomUUID();
  const name = element('input');
  name.value = 'Comet';
  name.maxLength = 40;
  const kind = choice('Mod type', [['player', 'Playable Navi'], ['card', 'Battle chip'], ['augment', 'Equipment boost'],
    ['encounter', 'Practice battle'], ['resource', 'Menu background']], 'player');
  const power = choice('Element', elementChoices, 'fire');
  const shell = element('input');
  shell.type = 'color';
  shell.value = '#7451c6';
  const attack = choice('Attack', [['shot', 'Shoot along the row'], ['wide', 'Hit three panels ahead'], ['heal', 'Recover HP']], 'shot');
  const forms = choice('Transformations', Array.from({ length: 9 }, (_, i) => [i,
    i === 0 ? 'Base form only' : Math.min(5, i) + ' in the menu' + (i > 5 ? ' + ' + (i - 5) + ' in battle' : '')]), '1');
  const health = choice('Extra HP', [[20, '+20 HP'], [40, '+40 HP'], [100, '+100 HP']], '40');
  const preview = element('div', undefined, 'first-preview');
  const editor = element('div', undefined, 'first-fields');
  const notice = element('p', undefined, 'check-error');
  notice.setAttribute('role', 'alert');
  const progress = element('p', undefined, 'category');
  const tip = element('p', undefined, 'muted');
  const navigation = element('div', undefined, 'button-row');
  const heading = element('h1');
  let step = 0;

  function draft() {
    const project = applyStarter(newProject(kind.value, key), shell.value);
    project.name = name.value.trim();
    const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 30) || 'mod';
    project.id = 'studio.' + kind.value + '.' + slug + '-' + key.slice(0, 8);
    if (['player', 'card', 'encounter'].includes(project.kind)) project.element = power.value;
    if (project.kind === 'player') {
      customiseStarter(project, shell.value, attack.value, Number(forms.value));
      project.description = 'A Navi with a healing special and ' + forms.selectedOptions[0].textContent.toLowerCase() + '.';
    } else if (project.kind === 'card') {
      project.preset = attack.value;
      project.description = attack.selectedOptions[0].textContent + '.';
    } else if (project.kind === 'augment') {
      project.health_boost = Number(health.value);
      project.description = 'Adds ' + health.value + ' HP and one buster attack level.';
    } else if (project.kind === 'encounter') project.enemyName = project.name;
    return project;
  }

  function update() {
    const project = draft();
    const asset = project.assets.preview ?? project.assets.background;
    preview.replaceChildren();
    if (asset) {
      const image = element('img');
      image.src = asset.data;
      image.alt = project.name + ' preview';
      preview.append(image);
    } else preview.append(element('strong', '+' + project.health_boost + ' HP'));
    preview.append(element('h2', project.name || 'Choose a name'), element('p', project.description, 'muted'));
    if (['player', 'card', 'encounter'].includes(project.kind)) preview.append(element('small', elementTip(project.element)));
    if (project.kind === 'player' && step > 0) {
      const chips = element('div', undefined, 'form-samples');
      for (const [i, form] of [...project.forms, ...project.battleForms].entries()) {
        const pose = element('span');
        pose.style.backgroundImage = 'url("' + project.assets.battle.data + '")';
        pose.style.backgroundPosition = '0 -' + (i + 1) * 40 + 'px';
        pose.title = form.name;
        chips.append(pose);
      }
      preview.append(chips);
    }
    notice.textContent = '';
  }

  function drawStep() {
    progress.textContent = 'Your first mod · Step ' + (step + 1) + ' of 3';
    heading.textContent = ['What would you like to make?', 'Make it yours', 'Ready for HubOS'][step];
    editor.replaceChildren();
    if (step === 0) {
      tip.textContent = 'Choose a working example and give it a name. The Studio makes a unique ID so you can install it alongside the original.';
      editor.append(field('Mod type', kind), field('Name in HubOS', name));
    } else if (step === 1) {
      tip.textContent = kind.value === 'augment' ? 'Choose how much extra health your Navi gets. Change the block shape and other boosts later in Details.'
        : 'Every choice works with the starter art. You can redraw it later in Artwork.';
      if (['player', 'card', 'encounter'].includes(kind.value)) editor.append(field('Element', power));
      if (['player', 'encounter'].includes(kind.value)) editor.append(field('Armour colour', shell));
      if (['player', 'card'].includes(kind.value)) editor.append(field(kind.value === 'player' ? 'Charged attack' : 'Chip effect', attack));
      if (kind.value === 'player') editor.append(field('Transformations', forms),
        element('small', 'The first five appear in Form Select. The next three activate at 35% HP, after 15 seconds of battle, and when you press Special. Each gets its own colours and charged attack.'));
      if (kind.value === 'augment') editor.append(field('Extra HP', health));
      if (kind.value === 'resource') editor.append(element('p', 'Your starter replaces the menu sky at all times of day. Use Details to change the time or Artwork to draw your own background.'));
    } else {
      tip.textContent = 'Your mod has artwork and working settings. Create your project to open the final checks.';
      editor.append(element('p', window.studioDesktop
        ? 'Click Test in HubOS after creating your mod. The Studio opens a muted practice session without changing your regular save.'
        : 'Choose Install into HubOS to play it, or Export package to share it. You can come back and change anything.'));
      if (kind.value === 'player') editor.append(element('p',
        'Tap Shoot for a normal attack, or hold and release for a charged attack. ' +
        (Number(forms.value) === 8 ? 'Press Special to transform, then press it again to heal.' : 'Press Special to heal.') +
        (Number(forms.value) ? ' Press up from the top row of Card Select to see menu forms.' : '')));
    }
    const back = button(step ? 'Back' : 'Cancel', () => {
      if (step === 0) return cancel();
      step--;
      drawStep();
    });
    const forward = button(step === 2 ? 'Create my mod' : 'Next', () => {
      if (!name.value.trim()) { notice.textContent = 'Give your mod a name first.'; name.focus(); return; }
      if (step < 2) { step++; drawStep(); return; }
      const project = draft();
      const result = inspect(project);
      if (result.errors.length) { notice.textContent = result.errors[0]; return; }
      openProject(project);
    }, 'primary');
    navigation.replaceChildren(back, forward);
    update();
    heading.focus();
  }
  for (const input of [kind, name, shell, power, attack, health, forms]) input.addEventListener('input', update);
  heading.tabIndex = -1;
  const body = element('div', undefined, 'first-body');
  body.append(editor, preview);
  section.append(progress, heading, tip, body, notice, navigation);
  drawStep();
  return section;
}
