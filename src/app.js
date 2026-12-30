import kestrelExample from '../examples/lumen-kestrel.hubos.json';
import './style.css';
import { characterBuilder } from './character-builder.js';
import { openModZip, modZip } from './mod-zip.js';
import { overworldWizard, testOverworld } from './overworld-wizard.js';
import { practice } from './practice.js';
import { designForm } from './form-designer.js';
import { buildPlaytest, desktopControls } from './playtest.js';
import { firstMod } from './first-mod.js';
import { dependencyEditor, describeElement, linkedEffect, renderClientDetails } from './client-editor.js';
import { moreKinds } from './client-packages.js';
import { blockGrid, blockShapeEditor } from './augment-editor.js';
import { augmentModes, augmentStats, blockColors, driveSlots, equipAsBlock, equipAsDrive } from './augments.js';
import { prepareFormPortraits } from './form-portraits.js';
import { acceptedImages, importRaster } from './image-import.js';
import { installMod } from './install.js';
import { modKinds } from './mod-kinds.js';
import { renderNaviMoves } from './moves-editor.js';
import { readPackageText } from './package-files.js';
import { packageFilesEditor } from './package-files-editor.js';
import { openSpriteWorkshop } from './sprite-workshop.js';
import { button, element } from './ui.js';
import { animationTemplate, parseAnimation, stillWarning } from './animation.js';
import { generateEnemyLua, generateLua, presets } from './lua.js';
import { luaSyntaxError } from './lua-compiler.js';
import {
  assetsFor, buildPackageFiles, classes, defaultProjectile, elements, entryLua, getAnimation, hitFlags,
  hasStillOverworld, inspect, installPath, maxProjectBytes, newProject, packageManifest,
  readPng, shapeProject,
} from './project.js';
import { applyStarter, decodeImage, download, downloadImage } from './starter.js';
import { savedProjects, saveProject } from './storage.js';

const byId = (id) => document.getElementById(id);
const main = byId('main');
const preview = byId('preview');
const tabs = { details: 'Details', artwork: 'Artwork', moves: 'Moves & forms', lua: 'Advanced Lua', check: 'Review & export' };
let project;
let draftChanged = false;
let activeTab = 'details';
let activeSlot;
let focusCheck = false;
let selectedState;
let paused = false;
let previewRun = 0;
let noticeTimer;
let revision = 0;
let syntaxMessage = '';
let preparingPackage = false;
const desktop = desktopControls(() => prepareAndDeliver(false, true), reportFailure);

function announce(message, isError = false) {
  const notice = byId('notice');
  notice.textContent = message;
  notice.dataset.error = String(isError);
  notice.hidden = false;
  clearTimeout(noticeTimer);
  if (!isError) noticeTimer = setTimeout(() => { notice.hidden = true; }, 4800);
}

function reportFailure(error) {
  announce(error.message || String(error), true);
}

function canLeave() {
  return !draftChanged || confirm('Leave this project without saving your latest changes?');
}

function touch() {
  revision++;
  syntaxMessage = '';
  draftChanged = true;
  const title = byId('project-name');
  if (title) title.textContent = project.name.trim() || modKinds[project.kind].untitled;
  const status = byId('project-status');
  if (status) status.textContent = 'Unsaved changes';
  if (project.kind === 'augment') renderPreview();
}

async function refreshProjects() {
  const items = (await savedProjects()).sort((a, b) => b.savedAt - a.savedAt);
  const container = byId('project-list');
  container.replaceChildren(element('h3', 'Saved on this device'));
  if (!items.length) container.append(element('p', 'Saved projects will appear here.', 'muted'));
  for (const item of items) {
    const kind = modKinds[item.kind];
    if (!kind) continue;
    const open = button(item.name.trim() || kind.untitled, () => {
      if (item.key !== project?.key && canLeave()) showProject(shapeProject(item, item.key), true);
    }, 'saved-project');
    open.append(element('span', kind.label));
    if (item.key === project?.key) open.setAttribute('aria-current', 'true');
    container.append(open);
  }
  return items;
}

let lesson = -1;
function startBuilder() {
  if (!canLeave()) return;
  characterBuilder(draft => {
    showProject(draft);
    lesson=0;
    switchTab('artwork');
    byId('save').click();
  });
}
function tryPractice() {
  try { practice(project); } catch (error) { reportFailure(error); }
}

function tutorial() {
  const block=element('div',undefined,'kit-tutorial');
  const steps=[
    ['artwork','Check the poses','Open Draw battle sprite sheet. Pick Shoot and turn on Trace pose template. Add a layer and draw. Choose Apply artwork to keep your edits.'],
    ['artwork','Try walking','Under Overworld sprite sheet, open Walking test map. Use the Overworld wizard to change the face, size or colours.'],
    ['moves','Make an attack','Select a diagram for Charged shot. Set damage and choose what happens after the move. Try a retreat with an explosive shot.'],
    ['moves','Try a transformation','Expand a form or add a menu form. Give it a name and choose Design transformation to style its poses. Battle forms also have an activation trigger.'],
    ['moves','Test your moves','Open Practice battle. Click a blue panel to move the target, try Charged shot, then switch forms and try again.'],
    ['check','Save and share','Save project, then download an editable backup. Download mod ZIP creates the playable version. Keep both files.'],
  ];
  const [tab,title,tip]=steps[lesson];
  const row=element('div',undefined,'button-row');
  function go(i) { lesson=i;switchTab(steps[i][0]); }
  if (lesson) row.append(button('Previous tip',()=>go(lesson-1)));
  if (tab!==activeTab) row.append(button('Open '+tabs[tab],()=>go(lesson)));
  if (lesson===4) row.append(button('Start practice',tryPractice));
  if (lesson<steps.length-1) row.append(button('Next tip',()=>go(lesson+1),'primary'));
  row.append(button(lesson===steps.length-1?'Finish tutorial':'End tutorial',()=>{lesson=-1;render();},'text-button'));
  block.append(element('strong',(lesson+1)+' / '+steps.length+' · '+title),element('p',tip),row);
  return block;
}

function showProject(next, saved = false) {
  lesson=-1;
  project = next;
  draftChanged = !saved;
  activeTab = 'details';
  activeSlot = next.kind === 'card' ? 'preview' : assetsFor(next.kind)[0]?.key;
  selectedState = undefined;
  paused = false;
  syntaxMessage = '';
  revision++;
  render();
  refreshProjects().catch(reportFailure);
}

function createProject(kind, starter) {
  if (!canLeave()) return;
  const next = newProject(kind, crypto.randomUUID());
  if (starter) applyStarter(next);
  if (!starter || moreKinds[kind]) next.id = 'studio.' + kind + '.mod-' + next.key.slice(0, 8);
  if (kind === 'status') next.flagName += next.key.slice(0, 6);
  if (kind === 'tile_state') next.stateName += next.key.slice(0, 6);
  showProject(next);
}

function renderWelcome() {
  main.replaceChildren();
  const welcome = element('section', undefined, 'welcome');
  welcome.append(
    element('h1', 'Make your first HubOS mod'),
    element('p', 'Pick a name, colours and powers. The Studio fills in the artwork and game settings, then shows you how to play.', 'muted'),
    button('Make my first mod', () => {
      revision++;
      main.replaceChildren(firstMod(async (draft) => {
        showProject(draft);
        switchTab('check');
        byId('save').click();
      }, renderWelcome));
    }, 'primary start-guide'),
  );
  const featured=element('section',undefined,'kit-feature');
  const intro=element('div');
  intro.append(element('h2','One drawing to a playable Navi'),element('p','Use your own character or mix and match equipment. Follow the guided steps to animate, transform and practise.', 'muted'));
  featured.append(intro,button('Build an animated Navi',startBuilder,'primary'));
  welcome.append(featured);
  const choices = element('div', undefined, 'choices');
  for (const [kind, label, text] of [
    ['player', 'Navi', 'Create a playable character with battle sprites, a mugshot and a buster.'],
    ['card', 'Chip', 'Make a battle chip with your own artwork, stats and an attack or recovery effect.'],
    ['augment', 'Augment', 'Make a customizer block or Switch Drive that changes a Navi’s stats.'],
    ...Object.entries(moreKinds).map(([key, entry]) => [key, entry.label, entry.help]),
  ]) {
    const card = element('article', undefined, 'panel');
    card.append(
      element('h2', label),
      element('p', text, 'muted'),
      button('Try ' + (/^[aeiou]/i.test(label) ? 'an ' : 'a ') + label + ' starter', () => createProject(kind, true), 'primary'),
      button('Start blank', () => createProject(kind, false), 'text-button'),
    );
    choices.append(card);
  }
  const example = element('article', undefined, 'panel example-project');
  const art = element('img');
  art.src = kestrelExample.assets.preview.data;
  art.alt = 'Pixel art portrait of Kestrel in teal flight armour';
  const info = element('div');
  info.append(
    element('h2', 'Lumen Kestrel'),
    element('p', 'Open a finished Navi to see how its sprite frames, three battle moves and Solar Mantle form fit together.', 'muted'),
    button('Open Kestrel example', () => {
      if (canLeave()) showProject(shapeProject(kestrelExample, crypto.randomUUID()));
    }, 'primary'),
  );
  example.append(art, info);
  welcome.append(example, element('h2', 'Explore projects'), choices);
  main.append(welcome);
}

function render() {
  desktop?.refresh(project, preparingPackage);
  byId('export').disabled = !project || preparingPackage;
  byId('save').disabled = !project;
  if (!project) {
    preview.hidden = true;
    renderWelcome();
    return;
  }

  const heading = element('div', undefined, 'project-heading');
  const kind = modKinds[project.kind];
  const category = element('span', kind.label + ' project', 'category');
  const name = element('h1', project.name.trim() || kind.untitled);
  name.id = 'project-name';
  const status = element('p', draftChanged ? 'Unsaved changes' : 'Saved on this device', 'muted');
  status.id = 'project-status';
  heading.append(category, name, status);

  const nav = element('nav', undefined, 'tabs');
  nav.setAttribute('aria-label', 'Project setup');
  for (const [key, label] of Object.entries(tabs)) {
    if (key === 'moves' && project.kind !== 'player') continue;
    if (key === 'artwork' && !assetsFor(project.kind).length) continue;
    if (key === 'lua' && project.kind === 'resource') continue;
    const tab = button(label, () => switchTab(key));
    if (key === activeTab) tab.setAttribute('aria-current', 'step');
    nav.append(tab);
  }
  const content = element('section', undefined, 'panel editor');
  content.id = 'editor';
  if (project.kind==='player') {
    if (lesson<0) nav.append(button('Guided tutorial',()=>{lesson=0;switchTab('artwork');}));
    if (project.assets.battle) nav.append(button('Practice battle',tryPractice,'practice-link'));
  }
  main.replaceChildren(heading, nav, ...(lesson>=0?[tutorial()]:[]), content);
  renderContent();
  renderPreview();
  if (focusCheck) {
    focusCheck = false;
    content.tabIndex = -1;
    content.focus();
  }
}

function switchTab(tab) {
  activeTab = tab;
  render();
  main.querySelector('[aria-current="step"]')?.focus();
}

function renderContent() {
  const content = byId('editor');
  content.replaceChildren();
  const renderers = { details: renderDetails, artwork: renderArtwork, moves: renderMoves, lua: renderLua, check: renderCheck };
  renderers[activeTab](content);
  refreshOverworldNotice();
}

function refreshOverworldNotice() {
  const content = byId('editor');
  content.querySelector('.overworld-repair')?.remove();
  if (!['details', 'artwork', 'check'].includes(activeTab) || !hasStillOverworld(project)) return;
  const notice = element('div', undefined, 'kit-feature overworld-repair');
  const help = element('div');
  help.append(element('strong', 'Overworld movement is missing'), element('p', stillWarning +
    ' Preview a walking version before you replace it. For a full sprite sheet, import its matching .animation file.'));
  notice.append(help, button('Repair overworld', editOverworld, 'primary'));
  content.prepend(notice);
}

function editOverworld() {
  const owner = project;
  overworldWizard(owner, ({ asset, animation }) => {
    if (project !== owner) return;
    owner.assets.overworld = asset;
    owner.animations.overworld = animation;
    touch();
    selectArtwork('overworld');
    selectedState = 'WALK_D';
    renderContent();
    renderPreview();
    announce('Overworld applied. Save your project to keep the new layers.');
  });
}

function field(key, label, options = {}) {
  const wrapper = element('label', undefined, 'field');
  const title = element('span', label, 'field-name');
  let input;
  if (options.choices) {
    input = element('select');
    for (const item of options.choices) {
      const [value, text] = Array.isArray(item) ? item : [item, item[0].toUpperCase() + item.slice(1)];
      const option = element('option', text);
      option.value = value;
      input.append(option);
    }
  } else {
    input = element(options.multiline ? 'textarea' : 'input');
    if (input.tagName === 'INPUT') input.type = options.type ?? 'text';
    if (options.maxLength) input.maxLength = options.maxLength;
    if (options.min !== undefined) input.min = options.min;
    if (options.max !== undefined) input.max = options.max;
    if (options.placeholder) input.placeholder = options.placeholder;
  }
  input.name = key;
  input.value = project[key] ?? '';
  wrapper.append(title, input);
  if (options.help) {
    const help = element('small', options.help);
    help.id = key + '-help';
    input.setAttribute('aria-describedby', help.id);
    wrapper.append(help);
  }
  input.addEventListener('input', () => {
    project[key] = options.type === 'number' ? (input.value === '' ? null : input.valueAsNumber) : input.value;
    touch();
    if (options.refresh) {
      renderContent();
      byId('editor').querySelector('[name="' + key + '"]')?.focus();
    }
  });
  return wrapper;
}

function checkbox(label, checked, apply) {
  const wrapper = element('label', undefined, 'checkbox');
  const input = element('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.addEventListener('change', () => { apply(input.checked); touch(); });
  wrapper.append(input, element('span', label));
  return wrapper;
}

function grid(...fields) {
  const row = element('div', undefined, 'field-grid');
  row.append(...fields);
  return row;
}

function numberField(key, label, min, max, help) {
  return field(key, label, { type: 'number', min, max, help });
}

function renderDetails(content) {
  const player = project.kind === 'player';
  const augment = project.kind === 'augment';
  const other = moreKinds[project.kind];
  const hasElement = ['player', 'card', 'encounter', 'tile_state', 'library'].includes(project.kind);
  if (other) content.append(element('p', other.help, 'muted'));
  content.append(
    element('h2', 'Identity'),
    grid(
      field('name', 'Display name', { maxLength: 40, placeholder: modKinds[project.kind].untitled }),
      field('id', 'Package ID', { maxLength: 100, placeholder: 'yourname.' + project.kind + '.name', help: 'Use a unique ID so HubOS can tell your mod apart from others.' }),
      field('longName', 'Full name (optional)', { maxLength: 100, help: 'Used in search.' }),
      ...(hasElement ? [describeElement(field('element', project.kind === 'tile_state' ? 'Cleansing element' : 'Element', { choices: elements }), project)] : []),
    ),
    field('description', 'Short description', { maxLength: 180, multiline: true, help: 'Shown in the package preview.' }),
    ...(!other ? [field('longDescription', 'Long description (optional)', { maxLength: 1200, multiline: true })] : []),
    element('h2', modKinds[project.kind].label + (other ? ' settings' : ' stats'), 'section-heading'),
  );

  if (player) {
    content.append(grid(
      numberField('health', 'Starting HP', 1, 9999),
      numberField('height', 'Battle height (pixels)', 1, 2048, 'Sets where some effects appear on the sprite.'),
      numberField('buster', 'Buster damage multiplier', 1, 200),
      numberField('charge', 'Charged shot multiplier', 1, 200),
    ));
    const bonuses = element('details');
    bonuses.append(element('summary', 'Folder and chip limit bonuses'), grid(
      numberField('mega', 'Mega chip bonus', -128, 127),
      numberField('giga', 'Giga chip bonus', -128, 127),
      numberField('dark', 'Dark chip bonus', -128, 127),
      numberField('deck', 'Folder size bonus', -128, 127),
    ));
    content.append(bonuses, field('tags', 'Navi tags (optional)', {
      help: 'Add comma-separated tags if you want augments to be able to target this Navi.',
    }));
  } else if (other) {
    renderClientDetails(content, project, { field, grid, numberField, checkbox, changed: touch });
    if (project.kind === 'resource') content.append(packageFilesEditor(project, touch));
  } else if (augment) {
    renderAugmentDetails(content);
  } else {
    const preset = Object.hasOwn(presets, project.preset) ? presets[project.preset] : undefined;
    content.append(field('preset', 'Behaviour preset', {
      choices: Object.entries(presets).map(([key, meta]) => [key, meta.label]),
      help: preset?.help, refresh: true,
    }));
    if (project.customLua) content.append(element('p', 'Custom Lua is enabled. The preset supplies the starting script when you copy it in the Lua tab.', 'muted'));
    const stats = [
      field('cardClass', 'Chip class', { choices: classes }),
      field('codes', 'Chip codes', { help: 'Separate letters or * with commas.' }),
      numberField('limit', 'Copies per folder', 1, 30),
      field('secondaryElement', 'Secondary element', { choices: elements }),
    ];
    if (project.preset === 'heal' || project.customLua) stats.unshift(numberField('recover', 'HP restored', 0, 9999));
    if (['wide', 'shot'].includes(project.preset) || project.customLua) stats.unshift(numberField('damage', 'Damage', 0, 9999));
    content.append(grid(...stats));
    if (['wide', 'shot'].includes(project.preset) || project.customLua) {
      const flags = element('fieldset');
      flags.append(element('legend', 'Hit effects'));
      for (const flag of hitFlags) {
        flags.append(checkbox(flag, project.flags.includes(flag), (checked) => {
          project.flags = checked ? [...project.flags, flag] : project.flags.filter((current) => current !== flag);
        }));
      }
      content.append(flags);
    }
    if (project.preset !== 'heal') content.append(linkedEffect(project, touch));
    const options = element('details');
    const choices = [['auto', 'Game default'], ['yes', 'Yes'], ['no', 'No']];
    options.append(element('summary', 'More chip settings'), grid(
      field('regular', 'Allow as regular chip', { choices }), field('canBoost', 'Allow damage boosts', { choices }),
      field('canCharge', 'Allow charging', { choices }), field('tags', 'Chip tags (comma separated)')),
      checkbox('Hide from the library', project.hidden, checked => { project.hidden = checked; }),
      checkbox('Conceal from opponents', project.conceal, checked => { project.conceal = checked; }),
      checkbox('Skip time freeze intro', project.skipIntro, checked => { project.skipIntro = checked; }),
      checkbox('Prevent time freeze counter', project.preventCounter, checked => { project.preventCounter = checked; }));
    content.append(options);
    content.append(checkbox('Freeze time while the chip plays', project.timeFreeze, (checked) => { project.timeFreeze = checked; }));
  }
  if (project.kind !== 'resource') content.append(dependencyEditor(project, touch));
  content.append(!assetsFor(project.kind).length
    ? button('Continue to review', () => switchTab('check'), 'primary next')
    : button('Continue to artwork', () => switchTab('artwork'), 'primary next'));
}

function renderAugmentDetails(content) {
  content.append(
    element('p', 'Enter how much each stat changes. Use zero to leave it as it is.', 'muted'),
    grid(...augmentStats.slice(0, 4).map(([key, label, min, max]) => numberField(key, label, min, max))),
  );
  const chipLimits = element('details');
  chipLimits.append(element('summary', 'Chip and folder limits'),
    grid(...augmentStats.slice(4).map(([key, label, min, max]) => numberField(key, label, min, max))));
  content.append(chipLimits, element('h2', 'Equipment', 'section-heading'),
    field('equipMode', 'Equipment type', {
      choices: Object.entries(augmentModes), refresh: true,
      help: 'If you equip it as both a block and a Drive, the boosts stack.',
    }));
  if (equipAsDrive(project)) content.append(field('driveSlot', 'Switch Drive slot', { choices: driveSlots }));
  if (equipAsBlock(project)) {
    const colors = element('fieldset');
    colors.append(element('legend', 'Block colours'));
    for (const color of blockColors) {
      colors.append(checkbox(color[0].toUpperCase() + color.slice(1), project.colors.includes(color), (checked) => {
        project.colors = checked ? [...project.colors, color] : project.colors.filter((value) => value !== color);
      }));
    }
    content.append(blockShapeEditor(project, touch), colors,
      numberField('blockLimit', 'Block copies allowed', 1, 99),
      checkbox('Flat block', project.flat, (checked) => { project.flat = checked; }),
      element('small', 'Flat blocks must touch the command line. Keep plus blocks off the line to avoid bugs.'));
  }
  const options = element('details');
  options.append(element('summary', 'Compatibility and interactions'),
    field('visibleTags', 'Visible to Navi tags (optional)', { help: 'Any matching tag lets that Navi use this augment. Leave blank for all Navis.' }),
    field('tags', 'Augment tags (optional)', { help: 'Separate tags with commas.' }),
    checkbox('Prioritize this augment’s effects', project.priority, (checked) => { project.priority = checked; }));
  if (equipAsBlock(project)) options.append(
    field('byproducts', 'Byproduct augments (optional)', { help: 'Enter the package IDs of augments that can activate when this block causes a placement bug. Separate IDs with commas.' }),
    checkbox('Prevent byproducts when placing this block', project.preventByproducts, (checked) => { project.preventByproducts = checked; }),
  );
  content.append(options);
}

function renderMoves(content) {
  const battle = project.assets.battle;
  renderNaviMoves(content, project, battle && getAnimation(project, 'battle', readPng(battle.data)), {
    changed: touch,
    design(form) {
      designForm(project,form,()=>{touch();renderContent();renderPreview();announce('Form artwork created. Save the project to keep it.');}).catch(reportFailure);
    },
    previewState(state) {
      selectArtwork('battle');
      selectedState = state;
      renderPreview();
    },
    goToArtwork: () => switchTab('artwork'),
    async upload(file) {
      try {
        return await importRaster(file);
      } catch (error) {
        reportFailure(error);
      }
    },
  });
}

function fileButton(label, accept, callback) {
  const wrapper = element('span', undefined, 'file-control');
  const input = element('input');
  input.type = 'file';
  input.accept = accept;
  input.hidden = true;
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    try {
      await callback(file);
    } catch (error) {
      reportFailure(error);
    }
  });
  wrapper.append(button(label, () => input.click()), input);
  return wrapper;
}

function selectArtwork(slot) {
  if (activeSlot !== slot) selectedState = undefined;
  activeSlot = slot;
}

function renderArtwork(content) {
  const player = project.kind === 'player';
  content.append(
    element('h2', 'Artwork'),
    element('p', 'Choose Draw to edit a sprite in layers, or import an image. Apply artwork to keep it in this project.', 'muted'),
  );
  if(player) content.append(button('Animate a drawing as a new Navi',startBuilder,'text-button'));
  const slots = assetsFor(project.kind);
  for (const slot of slots) {
    const asset = project.assets[slot.key];
    const row = element('div', undefined, 'asset-row');
    const details = element('div');
    const title = element('h3', slot.label);
    details.append(title, element('p', slot.help, 'muted'));
    if (asset) {
      const png = readPng(asset.data);
      details.append(element('small', asset.name + ' · ' + png.width + ' × ' + png.height));
    } else {
      details.append(element('small', slot.key === 'pulse' ? 'Using the default pulse' : 'No image imported'));
    }
    const controls = element('div', undefined, 'asset-controls');
    async function editArt(tool) {
      const owner = project;
      workshop.disabled = true;
      if (importSheet) importSheet.disabled = true;
      if (mixer) mixer.disabled = true;
      try {
        await openSpriteWorkshop(owner, slot, ({ asset: edited, animation, extras, extraAnimations, state, warnings }) => {
          if (project !== owner) return;
          Object.assign(project.assets, extras, { [slot.key]: edited });
          Object.assign(project.animations, extraAnimations);
          if (slot.animated) project.animations[slot.key] = animation;
          touch();
          selectArtwork(slot.key);
          selectedState = state;
          renderContent();
          renderPreview();
          const notice = warnings.length ? 'Artwork applied with animation notes. Check Review & export.' :
            'Artwork applied. Save the project to keep it on this device.';
          announce(notice);
          byId('editor').querySelector('[data-workshop="' + slot.key + '"]')?.focus();
        }, tool);
      } catch (error) {
        reportFailure(error);
      } finally {
        workshop.disabled = false;
        if (importSheet) importSheet.disabled = false;
        if (mixer) mixer.disabled = false;
      }
    }
    const workshop = button('Draw ' + slot.label.toLowerCase(), () => editArt(''), 'primary');
    const importSheet = slot.key === 'battle' && button('Smart Sprite Sheet Importer', () => editArt('import'), 'primary');
    const mixer = ['battle', 'overworld', 'enemy'].includes(slot.key) && button('Sprite Mixer', () => editArt('mix'), 'primary');
    if (slot.key === 'overworld' && player) {
      details.append(element('small', 'Build eight views from one drawing or try walking with your current artwork.'));
      controls.append(button('Overworld wizard', editOverworld, 'primary'));
      if (asset) controls.append(button('Walking test map', () => testOverworld(project, editOverworld).catch(reportFailure)));
    }
    if (importSheet) {
      details.append(element('small', 'Have a sheet with several moves? Smart import finds the frames, clears a plain background and fits your Navi to the battlefield.'));
      controls.append(importSheet);
    }
    if (mixer) {
      details.append(element('small', 'Use Sprite Mixer to build a character from game sheets. Swap heads and capes, then recolour it.'));
      controls.append(mixer);
    }
    workshop.dataset.workshop = slot.key;
    controls.append(workshop);
    controls.append(fileButton((asset ? 'Replace ' : 'Import ') + slot.label + ' image', acceptedImages, async (file) => {
      const owner = project;
      const result = await importRaster(file, slot.key === 'icon' ? slot.size : undefined);
      if (project !== owner) return;
      if (owner.assets[slot.key]?.studio && !confirm('Replace the image and its editable layers?')) return;
      // Only reset a full-image placeholder. An imported atlas may have custom coordinates.
      if (slot.key === 'overworld' && asset && owner.animations.overworld) {
        const { width, height } = readPng(asset.data);
        if (owner.animations.overworld.trim() === animationTemplate('overworld', width, height).trim()) {
          delete owner.animations.overworld;
        }
      }
      owner.assets[slot.key] = result;
      touch();
      selectArtwork(slot.key);
      renderContent();
      renderPreview();
    }));
    if (asset) {
      controls.append(
        button('Preview ' + slot.label, () => { selectArtwork(slot.key); renderPreview(); }, 'text-button'),
        button('Download PNG', () => downloadImage(asset), 'text-button'),
      );
      if (slot.optional) controls.append(button(slot.key === 'pulse' ? 'Use default pulse' : 'Remove ' + slot.label.toLowerCase(), () => {
        delete project.assets[slot.key];
        delete project.animations[slot.key];
        touch();
        renderContent();
        renderPreview();
      }, 'text-button'));
    }
    row.append(details, controls);
    if (slot.animated && asset) row.append(animationControls(slot, asset));
    content.append(row);
  }
  if (player) content.append(button('Continue to moves & forms', () => switchTab('moves'), 'primary next'));
  content.append(button('Review package', () => switchTab('check'), 'primary next'));
}

function animationControls(slot, asset) {
  const disclosure = element('details', undefined, 'animation-tools');
  disclosure.append(element('summary', slot.label + ' animation'));
  const text = element('textarea', undefined, 'code');
  const dimensions = readPng(asset.data);
  text.value = getAnimation(project, slot.key, dimensions);
  text.setAttribute('aria-label', slot.label + ' animation source');
  text.spellcheck = false;
  text.rows = 8;
  text.addEventListener('input', () => {
    if (asset.studio) {
      if (!confirm('Editing the animation source will flatten this sheet’s layers. Continue?')) {
        text.value = getAnimation(project, slot.key, dimensions);
        return;
      }
      delete asset.studio;
    }
    project.animations[slot.key] = text.value;
    if (slot.key === 'overworld') refreshOverworldNotice();
    touch();
    selectArtwork(slot.key);
    renderPreview();
  });
  const options = element('div', undefined, 'button-row');
  options.append(
    fileButton('Import .animation', '.animation,.txt,text/plain', async (file) => {
      if (file.size > 1024 * 1024) throw new Error('Choose an animation file under 1 MiB.');
      const owner = project;
      const animation = await file.text();
      if (project !== owner) return;
      text.value = animation.replace(/^\uFEFF/, '');
      text.dispatchEvent(new Event('input'));
      if (text.value !== animation.replace(/^\uFEFF/, '')) return;
      const count = parseAnimation(text.value).states.size;
      announce('Imported ' + count + ' animation state(s).');
    }),
    button('Use single-pose template', () => {
      if (slot.key in project.animations && !confirm('Replace this animation with the single-pose template?')) return;
      text.value = animationTemplate(slot.key, dimensions.width, dimensions.height);
      text.dispatchEvent(new Event('input'));
    }),
    button('Download .animation', () => download(text.value, slot.key + '.animation', 'text/plain'), 'text-button'),
  );
  disclosure.append(element('p', 'Import or edit HubOS animation states and frame coordinates. Review checks frame bounds and required states.', 'muted'), options, text);
  return disclosure;
}

function renderLua(content) {
  const container = element('div');
  const enabled = checkbox('Use a custom entry.lua', project.customLua, (checked) => {
    project.customLua = checked;
    if (checked && !project.lua.trim()) project.lua = generateLua(project);
    updateLua();
  });

  function updateLua() {
    const text = element('textarea', undefined, 'code');
    text.value = entryLua(project);
    text.readOnly = !project.customLua;
    text.spellcheck = false;
    text.rows = 22;
    text.setAttribute('aria-label', 'Lua source');
    text.addEventListener('input', () => { project.lua = text.value; touch(); });

    container.replaceChildren(
      element('p', project.customLua
        ? (modKinds[project.kind].entry ? 'Keep the global ' + modKinds[project.kind].entry + ' entry point.' : 'Return the data or functions that other mods will use.')
        : 'The studio generates this script from your project settings.', 'muted'),
      text,
    );
    if (project.customLua) {
      if (project.kind === 'encounter') {
        if (!project.enemyLua) project.enemyLua = generateEnemyLua(project);
        const enemy = field('enemyLua', 'Enemy script', { multiline: true });
        enemy.querySelector('textarea').className = 'code';
        container.append(enemy, button('Reset enemy script', () => {
          if (!confirm('Replace the enemy script with the guided version?')) return;
          project.enemyLua = generateEnemyLua(project);
          touch();
          updateLua();
        }));
      }
      container.append(
        field('libraries', 'Library package IDs (optional)', { help: 'Separate dependencies with commas. Install those libraries in HubOS before using the mod.' }),
        button('Replace with generated Lua', () => {
          if (!confirm('Replace your custom script with the generated one?')) return;
          text.value = generateLua(project);
          text.dispatchEvent(new Event('input'));
        }),
      );
    }
  }

  content.append(element('h2', 'Lua script'), enabled, container, packageFilesEditor(project, touch));
  updateLua();
}

function renderCheck(content) {
  const { errors, warnings: allWarnings } = inspect(project);
  const warnings = allWarnings.filter(message => !message.endsWith(stillWarning));
  if (syntaxMessage) errors.unshift(syntaxMessage);
  content.append(element('h2', 'Package checks'));
  if (project.customLua) content.append(element('p', 'Custom Lua is active. Switch it off in Advanced Lua to use the guided script.', 'muted'));
  if (errors.length) {
    content.append(element('p', 'Fix these items before exporting.', 'check-error'));
    const items = element('ul', undefined, 'check-list');
    for (const error of errors) {
      const row = element('li', error + ' ');
      const tab = error.includes('Lua') || error.startsWith('Additional files') ? 'lua'
        : assetsFor(project.kind).some(slot => error.startsWith(slot.label + ' ·')) ? 'artwork'
        : project.kind === 'player' && /form|shot|Special button/i.test(error) ? 'moves' : 'details';
      const target = project.kind === 'resource' && tab === 'lua' ? 'details' : tab;
      row.append(button('Open ' + tabs[target], () => switchTab(target), 'text-button'));
      items.append(row);
    }
    content.append(items);
  } else {
    const checks = project.kind === 'augment' ? 'Project checks passed.' : 'Metadata and artwork checks passed.';
    if (!hasStillOverworld(project)) content.append(element('p', checks + ' Your mod is ready to install or download.', 'check-ready'));
    const test = moreKinds[project.kind]?.tryIt ?? {
      player: 'In HubOS, select your Navi from Navi → Navis. Open Sim to test a battle. Press up from the top row of Card Select to try menu forms.',
      card: 'Find the chip in Library, then add it to your folder in Folders. Try it in Sim.',
      augment: 'Open Navi → Blocks or Navi → Drives to equip the boost.',
    }[project.kind];
    if (desktop) content.append(element('p', 'To try this draft, click Test in HubOS at the top. No installation is needed. The game opens muted with a separate save.'));
    content.append(element('p', test));
    if (project.kind === 'player') {
      const guide = element('details', undefined, 'install');
      guide.append(element('summary', 'Try your first sprite and attack edit'),
        element('p', 'Open Artwork → Draw battle sprite sheet. Select Idle, add a layer, choose a colour and draw a small badge. Duplicate the frame and move the badge up one pixel. Press Play animation to see it bob.'),
        element('p', 'Choose Apply artwork, then Save project. In Moves & forms, choose a charged attack and change its damage. Return here to install the new version.'),
        button('Edit my artwork', () => switchTab('artwork')), button('Edit moves & forms', () => switchTab('moves')));
      content.append(guide);
    }
    if (project.kind === 'card' && (project.preset === 'panel' || (project.preset !== 'heal' && project.statusId))) {
      content.append(element('p', 'Install the linked mod too. Its package ID is ' + (project.preset === 'panel' ? project.tileId : project.statusId) + '.', 'muted'));
    }
    content.append(button('Download mod ZIP', () => prepareAndDeliver(false), 'primary next'));
  }
  if (warnings.length) {
    const items = element('ul', undefined, 'check-list muted');
    for (const warning of warnings) items.append(element('li', warning));
    content.append(items);
  }
  const install = element('div', undefined, 'install');
  const supported = typeof window.showDirectoryPicker === 'function' && Boolean(navigator.locks);
  install.append(element('h3', 'Install in HubOS'));
  if (supported) {
    const direct = button('Install into HubOS', () => prepareAndDeliver(true), 'primary');
    direct.id = 'install-mod';
    direct.dataset.canInstall = String(!errors.length);
    direct.disabled = preparingPackage || !!errors.length;
    install.append(
      element('p', 'In HubOS, choose Config → Open Mods Folder to find the mods folder. Select that folder when the Studio asks, then restart HubOS after installation.'),
      direct,
    );
  }
  const manual = element('details');
  manual.open = !supported;
  manual.append(
    element('summary', 'Install from the ZIP'),
    element('p', 'Open the mods folder from the HubOS config menu. Create the package folder shown below, extract the ZIP into it, and restart HubOS.'),
    element('code', installPath(project)),
  );
  install.append(manual);
  const manifest = element('details');
  manifest.append(element('summary', 'Preview package.toml'), element('pre', packageManifest(project)));
  content.append(install, manifest, button('Download editable project', downloadProject, 'next'));
}

function renderPreview() {
  const run = ++previewRun;
  const owner = project;
  preview.hidden = false;
  if (project.kind === 'augment') {
    preview.replaceChildren(element('h2', 'Augment preview'));
    if (equipAsBlock(project) && project.shapes[0]) {
      preview.append(blockGrid(project.shapes[0], undefined, project.colors[0]));
      if (project.shapes.length > 1) preview.append(element('small', 'Shape 1 of ' + project.shapes.length));
    }
    if (equipAsDrive(project)) preview.append(element('p', project.driveSlot + ' Switch Drive'));
    const changes = element('ul', undefined, 'augment-stat-preview');
    for (const [key, label] of augmentStats) {
      const value = project[key];
      if (value) changes.append(element('li', label + ' ' + (value > 0 ? '+' : '') + value));
    }
    if (changes.childElementCount) preview.append(changes);
    return;
  }
  const slots = assetsFor(project.kind);
  if (!slots.length) { preview.hidden = true; return; }
  const title = element('h2', 'Asset preview');
  const select = element('select');
  select.setAttribute('aria-label', 'Asset to preview');
  for (const slot of slots) {
    const option = element('option', slot.label);
    option.value = slot.key;
    select.append(option);
  }
  select.value = activeSlot;
  select.addEventListener('change', () => { selectArtwork(select.value); renderPreview(); preview.querySelector('select')?.focus(); });
  const target = element('div', undefined, 'preview-stage');
  preview.replaceChildren(title, select, target);
  const asset = project.assets[activeSlot] ?? (activeSlot === 'pulse' ? defaultProjectile : undefined);
  if (!asset) {
    target.append(element('p', 'Import a PNG to see it here.', 'muted'));
    return;
  }
  const slot = slots.find((item) => item.key === activeSlot);
  const png = readPng(asset.data);
  if (!slot.animated) {
    const image = element('img');
    image.alt = slot.label;
    image.src = asset.data;
    target.append(image);
    preview.append(element('small', png.width + ' × ' + png.height + ' pixels'));
    return;
  }

  const parsed = parseAnimation(getAnimation(project, activeSlot, png));
  const states = Array.from(parsed.states.keys());
  const state = element('select');
  state.setAttribute('aria-label', 'Animation state');
  for (const key of states) state.append(element('option', key));
  selectedState = states.includes(selectedState) ? selectedState : states[0];
  state.value = selectedState ?? '';
  state.addEventListener('change', () => { selectedState = state.value; renderPreview(); preview.querySelector('[aria-label="Animation state"]')?.focus(); });
  const canvas = element('canvas');
  canvas.width = 216;
  canvas.height = 180;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', slot.label + ' animation preview');
  const frames = parsed.states.get(selectedState) ?? [];
  target.append(canvas);
  if (states.length) preview.append(state);
  if (frames.length) {
    const play = button(paused ? 'Play' : 'Pause', () => { paused = !paused; renderPreview(); preview.querySelector('button')?.focus(); });
    preview.append(play);
  }
  if (parsed.errors.length) preview.append(element('small', 'Some frames could not be read. See Review & export.', 'check-error'));
  else preview.append(element('small', png.width + ' × ' + png.height + ' pixels · ' + frames.length + ' frame(s)'));

  decodeImage(asset.data).then((image) => {
    if (run !== previewRun || owner !== project) return;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const safeFrames = frames.filter((frame) => frame.blank || (frame.w > 0 && frame.h > 0));
    const extent = safeFrames.reduce((size, frame) => frame.blank ? size : Math.max(size, frame.w, frame.h), 1);
    const scale = Math.min(4, 160 / extent);
    const total = safeFrames.reduce((sum, frame) => sum + Math.max(frame.ticks, 1), 0);
    let start;
    function paint(now) {
      if (run !== previewRun) return;
      start ??= now;
      let tick = paused ? 0 : Math.floor((now - start) * 0.06) % total;
      const frame = safeFrames.find((candidate) => {
        tick -= Math.max(candidate.ticks, 1);
        return tick < 0;
      });
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (frame && !frame.blank) {
        const centred = ['mug', 'emotions', 'tile', 'background'].includes(slot.key);
        const originX = centred ? frame.w / 2 : frame.originx;
        const originY = centred ? frame.h / 2 : frame.originy;
        ctx.save();
        ctx.translate(canvas.width / 2, centred ? canvas.height / 2 : canvas.height * 0.76);
        ctx.scale(frame.flipX ? -1 : 1, frame.flipY ? -1 : 1);
        ctx.drawImage(image, frame.x, frame.y, frame.w, frame.h, -originX * scale, -originY * scale, frame.w * scale, frame.h * scale);
        ctx.restore();
      }
      if (!paused && safeFrames.length > 1) requestAnimationFrame(paint);
    }
    paint(performance.now());
  }).catch((error) => {
    if (run === previewRun) target.replaceChildren(element('p', error.message, 'check-error'));
  });
}

function downloadProject() {
  const data = JSON.stringify(project);
  if (new Blob([data]).size > maxProjectBytes) {
    announce('The editable file exceeds 96 MiB. Save on this device or reduce the artwork size before downloading.', true);
    return;
  }
  download(data, (project.id.match(/^[\w.-]+$/) ? project.id : 'studio-project') + '.hubos.json', 'application/json');
}

byId('new-player').addEventListener('click', () => createProject('player', false));
byId('new-card').addEventListener('click', () => createProject('card', false));
byId('new-augment').addEventListener('click', () => createProject('augment', false));
byId('starters').addEventListener('click', () => {
  if (!canLeave()) return;
  project = undefined;
  draftChanged = false;
  revision++;
  previewRun++;
  render();
  refreshProjects().catch(reportFailure);
  main.querySelector('button')?.focus();
});
byId('animate').addEventListener('click',startBuilder);
byId('import-zip').addEventListener('click',()=>byId('zip-file').click());
byId('zip-file').addEventListener('change',async(event)=>{
  const file=event.target.files[0];
  event.target.value='';
  if(!file || !canLeave())return;
  const start=revision;
  try {
    if(file.size>48*1024*1024) throw new Error('Choose a mod ZIP up to 48 MiB.');
    const imported=await openModZip(new Uint8Array(await file.arrayBuffer()),crypto.randomUUID(),kestrelExample);
    await Promise.all(Object.values(imported.assets).map(a=>decodeImage(a.data)));
    if(start!==revision) throw new Error('Project changed during import. Try again.');
    if((imported.customLua || imported.packageFiles.some(f=>f.path.endsWith('.lua'))) &&
      !confirm('This package contains custom Lua. Only test or install scripts you trust. Import as an editable copy?'))return;
    showProject(imported);
    announce('Imported a copy with flattened artwork. Change its package ID before installing alongside the original.');
  }catch(error){reportFailure(error);}
});
byId('open').addEventListener('click', () => byId('project-file').click());
byId('project-file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || !canLeave()) return;
  const startRevision = revision;
  try {
    if (file.size > maxProjectBytes) throw new Error('Choose a project file smaller than 96 MiB.');
    const imported = shapeProject(JSON.parse(await file.text()), crypto.randomUUID());
    const portraits = (imported.forms ?? []).map((form) => form.portrait).filter(Boolean);
    await Promise.all([...Object.values(imported.assets), ...portraits].map((asset) => decodeImage(asset.data)));
    if (revision !== startRevision) throw new Error('The project changed while opening the file. Try opening it again.');
    showProject(imported);
    announce('Project file opened. Save it to keep a copy on this device.');
  } catch (error) {
    reportFailure(error);
  }
});

byId('save').addEventListener('click', async () => {
  const owner = project;
  const startRevision = revision;
  try {
    await saveProject(owner);
    if (revision === startRevision) {
      draftChanged = false;
      byId('project-status').textContent = 'Saved on this device';
      announce('Project saved.');
    }
    await refreshProjects();
  } catch (error) {
    reportFailure(error);
  }
});

function showExportIssues(message = '') {
  syntaxMessage = message;
  activeTab = 'check';
  focusCheck = true;
  render();
  announce(message || 'Check the listed items before exporting.', true);
}

function updatePackageButtons() {
  desktop?.refresh(project, preparingPackage);
  byId('export').disabled = !project || preparingPackage;
  const install = byId('install-mod');
  if (install) install.disabled = preparingPackage || install.dataset.canInstall === 'false';
}

async function compileFiles(snapshot) {
  const result = inspect(snapshot);
  if (result.errors.length) throw new Error(snapshot.name + ' · ' + result.errors[0]);
  const scripts = snapshot.kind === 'resource' ? [] : [['entry.lua', entryLua(snapshot)]];
  for (const [path, bytes] of Object.entries(result.extraFiles)) {
    if (path.endsWith('.lua')) scripts.push([path, readPackageText(bytes)]);
  }
  for (const [path, source] of scripts) {
    const error = await luaSyntaxError(source);
    if (error) throw new Error('Lua syntax · ' + path + ' · ' + error);
  }
  Object.assign(result.extraFiles, await prepareFormPortraits(snapshot, result.animations.battle));
  return buildPackageFiles(snapshot, result);
}

async function prepareAndDeliver(install, playtest = false) {
  if (!project || preparingPackage) return;
  if (!playtest && hasStillOverworld(project) &&
      !confirm(stillWarning + ' Continue with the still image? Choose Cancel to review and repair it.')) {
    switchTab('check');
    return;
  }
  const snapshot = structuredClone(project);
  const startRevision = revision;
  const isCurrent = () => revision === startRevision;
  preparingPackage = true;
  updatePackageButtons();
  try {
    let mods;
    if (install) {
      try {
        // Open the browser's picker directly from the click, before compiling Lua.
        mods = await window.showDirectoryPicker({ mode: 'readwrite', id: 'hubos-mods' });
      } catch (error) {
        if (error.name === 'AbortError') return;
        if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
          throw new Error('The browser did not grant folder access. Choose the mods folder again or use Export package.');
        }
        throw error;
      }
    }
    if (!isCurrent()) return;
    let files;
    try {
      files = await compileFiles(snapshot);
    } catch (error) {
      if (isCurrent()) showExportIssues(inspect(snapshot).errors.length ? '' : error.message);
      return;
    }
    if (!isCurrent()) {
      announce('The project changed while preparing the package. Try again to use the latest edits.', true);
      return;
    }
    if (playtest) {
      const packages = await buildPlaytest(snapshot, files, await savedProjects(), compileFiles);
      if (!isCurrent()) throw new Error('The project changed. Click Test in HubOS to try your latest edits.');
      await desktop.launch(snapshot, packages);
      return;
    }
    if (install) {
      const outcome = await installMod(mods, snapshot, files, {
        confirmUpdate: (destination) => confirm('Update the Studio-installed mod at mods/' + destination + '?'),
        isCurrent,
      });
      if (outcome === 'cancelled' && !isCurrent()) {
        announce('The project changed before installation. Try again to use the latest edits.', true);
      } else if (outcome === 'current') {
        announce('This version is already installed at ' + installPath(snapshot));
      } else if (outcome !== 'cancelled') {
        const action = outcome === 'updated' ? 'updated' : 'installed';
        announce(snapshot.name + ' ' + action + '. Restart HubOS to load it.');
      }
    } else {
      download(modZip(snapshot,files), snapshot.id + '.zip', 'application/zip');
      announce('Package exported. Extract it into ' + installPath(snapshot));
    }
  } catch (error) {
    reportFailure(error);
  } finally {
    preparingPackage = false;
    updatePackageButtons();
  }
}

byId('export').addEventListener('click', () => prepareAndDeliver(false));

window.addEventListener('beforeunload', (event) => {
  if (!draftChanged && !preparingPackage) return;
  event.preventDefault();
  event.returnValue = '';
});

render();
refreshProjects().then((items) => {
  if (revision === 0 && !project && items.length) showProject(shapeProject(items[0], items[0].key), true);
}).catch(reportFailure);
