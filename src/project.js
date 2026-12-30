import { strToU8, zipSync } from 'fflate';
import { animationIssues, animationTemplate, parseAnimation, singleOverworldPose } from './animation.js';
import { generateLua, generateEnemyLua, presets } from './lua.js';
import { readPackageFiles } from './package-files.js';
import { clientMetadata, dependencies, dependencyIds, inspectClientPackage, moreKinds, periods, usesStatus } from './client-packages.js';
import { modKinds } from './mod-kinds.js';
import { augmentManifest, inspectAugment, newAugment, normalizeAugment, packageTags } from './augments.js';
import { formPortraitName, inspectNaviMoves, needsPulse, normalizeNaviMoves } from './navi-moves.js';

import { elements } from './elements.js';
export { elements };
export const classes = ['standard', 'mega', 'giga', 'dark', 'recipe'];
export const hitFlags = ['Flinch', 'Flash', 'PierceGuard', 'PierceGround', 'PierceInvis', 'Paralyze', 'Blind', 'Drain', 'NoCounter', 'RetainIntangible'];
export const maxAssetBytes = 4 * 1024 * 1024;
export const maxProjectBytes = 96 * 1024 * 1024;
export const pngPrefix = 'data:image/png;base64,';

const projectileAsset = {
  key: 'pulse', label: 'Projectile sprite', optional: true,
  help: 'Give straight-projectile moves your own image. The default pulse is used when this slot is empty.',
};

export const playerAssets = [
  { key: 'battle', label: 'Battle sprite sheet', animated: true, help: 'Use a single pose or pair a sprite sheet with its .animation file.' },
  { key: 'overworld', label: 'Overworld sprite sheet', animated: true, help: 'Used while walking around Hubs.' },
  { key: 'mug', label: 'Dialogue mugshot', animated: true, help: 'Used for talking and idle portraits.' },
  { key: 'preview', label: 'Navi selection art', help: 'Shown on the Navi selection screen.' },
  { key: 'emotions', label: 'Emotion window', animated: true, optional: true, help: 'Draw a default battle portrait and add named emotion states.' },
  { key: 'emblem', size: [16, 16], label: 'Emblem (optional)', optional: true, help: 'A small symbol for your Navi.' },
  projectileAsset,
];

export const cardAssets = [
  { key: 'icon', size: [14, 14], label: 'Chip icon', help: 'Imported images are fitted to 14 × 14 pixels for the folder and battle UI.' },
  { key: 'preview', label: 'Chip artwork', help: 'Shown when inspecting the chip.' },
  projectileAsset,
];

export function assetsFor(kind) {
  if (kind === 'player') return playerAssets;
  if (kind === 'card') return cardAssets;
  return moreKinds[kind]?.assets ?? [];
}

const idPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*(?:\.[A-Za-z0-9][A-Za-z0-9_-]*)*$/;
const reservedFile = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const list = (source) => [...new Set(source.split(/[\s,]+/).filter(Boolean))];

export function newProject(kind, key) {
  return {
    version: 1, kind, key, name: '', id: '', longName: '', description: '', longDescription: '',
    dependencies: Object.fromEntries(Object.keys(dependencies).map(key => [key, ''])),
    element: 'none', assets: {}, animations: {}, packageFiles: [], lua: '', customLua: false, libraries: '',
    ...(kind === 'player' ? {
      health: 100, height: 34, buster: 1, charge: 10, mega: 0, giga: 0, dark: 0, deck: 0, tags: '', moves: {}, forms: [], battleForms: [],
    } : kind === 'augment' ? newAugment() : kind !== 'card' ? moreKinds[kind].defaults : {
      preset: 'shot', damage: 30, recover: 50, codes: 'A, B, C', cardClass: 'standard',
      limit: 5, statusId: '', statusKey: '', tileId: '', tileKey: '', tags: '',
      hidden: false, regular: 'auto', canBoost: 'auto', canCharge: 'auto', conceal: false, skipIntro: false, preventCounter: false,
      secondaryElement: 'none', flags: [], timeFreeze: false,
    }),
  };
}

export function readPng(data) {
  if (typeof data !== 'string' || !data.startsWith(pngPrefix) ||
      data.length > pngPrefix.length + Math.ceil(maxAssetBytes / 3) * 4) {
    throw new Error('Choose a PNG smaller than 4 MiB.');
  }
  const raw = atob(data.slice(pngPrefix.length));
  if (raw.slice(0, 8) !== '\x89PNG\r\n\x1a\n' || raw.slice(12, 16) !== 'IHDR' || raw.length < 33 || raw.length > maxAssetBytes) {
    throw new Error('Choose a valid PNG smaller than 4 MiB.');
  }
  const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0));
  const header = new DataView(bytes.buffer);
  const width = header.getUint32(16);
  const height = header.getUint32(20);
  if (!width || !height || width > 2048 || height > 2048) throw new Error('PNG dimensions must be between 1 and 2048 pixels.');
  return { bytes, width, height };
}

export function getAnimation(project, slot, dimensions) {
  return project.animations[slot] ?? animationTemplate(slot, dimensions.width, dimensions.height);
}

export function hasStillOverworld(project) {
  if (project.kind !== 'player' || !project.assets.overworld) return false;
  const text = project.animations.overworld;
  // With no animation file getAnimation supplies the single-picture template.
  return text == null || singleOverworldPose(parseAnimation(text));
}

export function shapeProject(input, key) {
  if (input?.version !== 1 || !Object.hasOwn(modKinds, input.kind)) throw new Error('Choose a Mod Studio project saved by this version.');
  const project = newProject(input.kind, key);
  for (const [field, fallback] of Object.entries(project)) {
    if (['kind', 'version', 'key', 'assets', 'animations', 'dependencies', 'packageFiles', 'flags', 'moves', 'forms', 'battleForms', 'colors', 'shapes'].includes(field)) continue;
    if (typeof fallback === 'number' && (input[field] === null || Number.isFinite(input[field]))) {
      project[field] = input[field];
    } else if (typeof input[field] === typeof fallback) {
      project[field] = input[field];
    }
  }
  for (const key of Object.keys(dependencies)) {
    if (typeof input.dependencies?.[key] === 'string') project.dependencies[key] = input.dependencies[key];
  }
  if (project.kind === 'card' && Array.isArray(input.flags)) {
    project.flags = input.flags.filter((flag) => hitFlags.includes(flag) || flag === 'Impact');
  }
  for (const slot of assetsFor(project.kind)) {
    const asset = input.assets?.[slot.key];
    if (asset) {
      readPng(asset.data);
      project.assets[slot.key] = { data: asset.data, name: typeof asset.name === 'string' ? asset.name : slot.key + '.png' };
      if (asset.studio) project.assets[slot.key].studio = structuredClone(asset.studio);
    }
    const animation = input.animations?.[slot.key];
    if (slot.animated && typeof animation === 'string' && animation.length <= 1024 * 1024) {
      project.animations[slot.key] = animation;
    }
  }
  if (project.kind === 'player') Object.assign(project, normalizeNaviMoves(input, readPng));
  if (project.kind === 'augment') normalizeAugment(project, input);
  project.packageFiles = inspectPackageFiles(input.packageFiles ?? []).map(({ path, data }) => ({ path, data }));
  return project;
}

export function inspect(project) {
  const errors = [];
  const warnings = [];
  const assets = {};
  const animations = {};
  const player = project.kind === 'player';
  const add = (label, text) => errors.push(label + ' · ' + text);
  const number = (key, label, min, max) => {
    if (!Number.isInteger(project[key]) || project[key] < min || project[key] > max) {
      add(label, 'Enter a whole number from ' + min + ' to ' + max + '.');
    }
  };

  if (!project.name.trim()) add('Display name', 'Enter a name.');
  if (!idPattern.test(project.id) || project.id.length > 100 || reservedFile.test(project.id)) {
    add('Package ID', 'Use a unique ID such as yourname.' + project.kind + '.nova.');
  }
  inspectClientPackage(project, add, number);
  if (project.kind !== 'augment' && !elements.includes(project.element)) add('Element', 'Choose an element.');
  if (player) {
    number('health', 'Starting HP', 1, 9999);
    number('height', 'Battle height', 1, 2048);
    number('buster', 'Buster multiplier', 1, 200);
    number('charge', 'Charge multiplier', 1, 200);
    for (const key of ['mega', 'giga', 'dark', 'deck']) number(key, key + ' limit boost', -128, 127);
  } else if (project.kind === 'augment') {
    const augment = inspectAugment(project);
    errors.push(...augment.errors);
    warnings.push(...augment.warnings);
  } else if (project.kind === 'card') {
    if (!Object.hasOwn(presets, project.preset)) add('Behaviour', 'Choose a preset.');
    if (project.preset === 'heal' || project.customLua) number('recover', 'Recovery', project.customLua ? 0 : 1, 9999);
    if (project.preset !== 'heal' || project.customLua) number('damage', 'Damage', 0, 9999);
    number('limit', 'Folder limit', 1, 30);
    if (!elements.includes(project.secondaryElement)) add('Secondary element', 'Choose an element.');
    if (!classes.includes(project.cardClass)) add('Chip class', 'Choose a chip class.');
    if (!list(project.codes).length || list(project.codes).some((code) => !/^[A-Z*]$/.test(code))) {
      add('Chip codes', 'Enter letters A–Z or *, separated by commas.');
    }
  }

  for (const slot of assetsFor(project.kind)) {
    const asset = project.assets[slot.key];
    if (!asset) {
      if (!slot.optional) add(slot.label, 'Import a PNG.');
      continue;
    }
    try {
      const png = readPng(asset.data);
      assets[slot.key] = png;
      if (project.kind === 'card' && slot.key === 'icon' && (png.width !== 14 || png.height !== 14)) {
        add(slot.label, 'Use a 14 × 14 pixel PNG.');
      }
      if (slot.key === 'pulse' && (png.width > 128 || png.height > 128)) {
        add(slot.label, 'Use a sprite up to 128 × 128 pixels.');
      }
      if (slot.animated) {
        const text = getAnimation(project, slot.key, png);
        const result = animationIssues(slot.key, parseAnimation(text), png.width, png.height);
        animations[slot.key] = text;
        for (const message of result.errors) add(slot.label, message);
        for (const message of result.warnings) warnings.push(slot.label + ' · ' + message);
      }
    } catch (error) {
      add(slot.label, error.message);
    }
  }

  if (project.customLua) {
    const entry = modKinds[project.kind].entry;
    const entryPattern = new RegExp('\\bfunction\\s+' + entry + '\\s*\\(|\\b' + entry + '\\s*=\\s*function\\s*\\(');
    if (!project.lua.trim()) add('Custom Lua', 'Enter your script or switch to guided settings.');
    else if (entry && !entryPattern.test(project.lua)) add('Custom Lua', 'Define a global ' + entry + ' function.');
    if (list(project.libraries).some((id) => !/^[A-Za-z0-9_@.#-]+$/.test(id))) {
      add('Library IDs', 'Use a comma-separated list of HubOS package IDs.');
    }
  }
  const extraFiles = {};
  try {
    const prefix = project.kind === 'resource' ? 'resources/' : 'custom/';
    for (const file of inspectPackageFiles(project.packageFiles ?? [])) {
      if (project.kind === 'resource' && file.path.endsWith('.lua')) throw new Error('Resource packs accept images, animations and sounds.');
      extraFiles[prefix + file.path] = file.bytes;
    }
    if (project.kind === 'resource') {
      for (const path of backgroundPaths(project)) {
        if (Object.keys(extraFiles).some(name => name.toLowerCase() === path.toLowerCase())) add('Resource', path + ' is already supplied by the background editor.');
      }
    }
    if (project.kind === 'encounter') {
      extraFiles['enemy/entry.lua'] = strToU8(project.customLua && project.enemyLua ? project.enemyLua : generateEnemyLua(project));
      if (project.enemyDamage > 0) extraFiles['enemy/pulse.png'] = readPng(defaultProjectile.data).bytes;
    }
  } catch (error) {
    add('Additional files', error.message);
  }
  if (player) {
    const guided = inspectNaviMoves(project, animations.battle, assets.battle);
    errors.push(...guided.errors);
    warnings.push(...guided.warnings);
    for (const [filename, text] of Object.entries(guided.files)) extraFiles[filename] = strToU8(text);
    for (const [index, form] of (project.forms ?? []).entries()) {
      try {
        extraFiles[formPortraitName(index)] = readPng(form.portrait?.data ?? defaultFormPortrait).bytes;
      } catch (error) {
        add('Form ' + (index + 1) + ' portrait', error.message);
      }
    }
  }
  return { errors, warnings, assets, animations, extraFiles };
}

function tomlValue(value) {
  if (Array.isArray(value)) return '[' + value.map(tomlValue).join(', ') + ']';
  if (typeof value !== 'string') return String(value);
  return JSON.stringify(value.toWellFormed()).replace(/\x7f/g, '\\u007F');
}

export function packageManifest(project) {
  const player = project.kind === 'player';
  const pkg = {
    category: project.kind, id: project.id, name: project.name.trim(),
    ...(project.longName.trim() && { long_name: project.longName.trim() }),
    description: project.description, long_description: project.longDescription,
    ...((player || project.kind === 'card') && { element: project.element, preview_texture_path: 'preview.png' }),
  };

  const augment = project.kind === 'augment' ? augmentManifest(project) : undefined;
  Object.assign(pkg, moreKinds[project.kind] ? clientMetadata(project) : augment ? augment.metadata : player ? {
    ...(project.tags && { tags: packageTags(project.tags) }),
    health: project.health, mega_boost: project.mega, giga_boost: project.giga,
    dark_boost: project.dark, deck_boost: project.deck,
    overworld_texture_path: 'overworld.png', overworld_animation_path: 'overworld.animation',
    mugshot_texture_path: 'mug.png', mugshot_animation_path: 'mug.animation',
    ...(project.assets.emotions && { emotions_texture_path: 'emotions.png', emotions_animation_path: 'emotions.animation' }),
    ...(project.assets.emblem && { emblem_texture_path: 'emblem.png' }),
  } : {
    icon_texture_path: 'icon.png', codes: list(project.codes), card_class: project.cardClass,
    limit: project.limit, secondary_element: project.secondaryElement,
    ...(project.tags && { tags: packageTags(project.tags) }),
    ...(['yes', 'no'].includes(project.canCharge) && { can_charge: project.canCharge === 'yes' }),
    ...(['yes', 'no'].includes(project.canBoost) && { can_boost: project.canBoost === 'yes' }),
    ...(['yes', 'no'].includes(project.regular) && { regular_allowed: project.regular === 'yes' }),
    hidden: project.hidden, conceal: project.conceal, skip_time_freeze_intro: project.skipIntro,
    prevent_time_freeze_counter: project.preventCounter,
    damage: !project.customLua && ['heal', 'panel'].includes(project.preset) ? 0 : project.damage,
    recover: !project.customLua && project.preset !== 'heal' ? 0 : project.recover,
    hit_flags: !project.customLua && ['heal', 'panel'].includes(project.preset) ? [] : [...new Set([...project.flags, ...(usesStatus(project) ? [project.statusKey] : [])])],
    time_freeze: project.timeFreeze,
  });

  const lines = Object.entries(pkg).map(([key, value]) => key + ' = ' + tomlValue(value));
  if (project.kind === 'encounter') {
    lines.push('', '[defines]', 'characters = [{ id = ' + tomlValue(project.id + '.enemy') + ', path = "enemy" }]');
  }
  const required = packageDependencies(project);
  const groups = Object.entries(required).filter(([, ids]) => ids.length);
  if (groups.length) lines.push('', '[dependencies]');
  for (const [key, ids] of groups) lines.push(key + ' = ' + tomlValue([...new Set(ids)]));
  return '[package]\n' + lines.join('\n') + '\n';
}

export function packageDependencies(project) {
  const required = Object.fromEntries(Object.entries(project.dependencies).map(([key, ids]) => [key, dependencyIds(ids)]));
  if (project.customLua) required.libraries.push(...list(project.libraries));
  if (project.kind === 'augment') required.augments.push(...augmentManifest(project).byproducts);
  if (usesStatus(project)) required.statuses.push(project.statusId);
  if (project.kind === 'card' && project.preset === 'panel' && project.tileId) required.tile_states.push(project.tileId);
  return required;
}

export function entryLua(project) {
  return project.customLua ? project.lua : generateLua(project);
}

export function inspectPackageFiles(entries) {
  return readPackageFiles(entries, (data) => readPng(pngPrefix + data));
}

function backgroundPaths(project) {
  const targets = project.period === 'ALL' ? periods.slice(1) : [project.period];
  return targets.flatMap(period => ['png', 'animation'].map(ext => 'resources/scenes/main_menu/BACKGROUNDS/' + period + '.' + ext));
}

export function buildPackageFiles(project, validated = inspect(project)) {
  if (validated.errors.length) throw new Error(validated.errors.join('\n'));
  const files = {
    'package.toml': strToU8(packageManifest(project)),
    ...(project.kind !== 'resource' && { 'entry.lua': strToU8(entryLua(project)) }),
    ...validated.extraFiles,
  };
  if (project.kind === 'resource') {
    const animation = strToU8(validated.animations.background);
    for (const path of backgroundPaths(project)) files[path] = path.endsWith('.png') ? validated.assets.background.bytes : animation;
    return files;
  }
  for (const [slot, png] of Object.entries(validated.assets)) {
    const base = slot === 'enemy' ? 'enemy/enemy' : slot;
    files[base + '.png'] = png.bytes;
    if (validated.animations[slot]) files[base + '.animation'] = strToU8(validated.animations[slot]);
  }
  const usesProjectile = project.kind === 'card' ? project.preset === 'shot' : needsPulse(project);
  if (usesProjectile && !files['pulse.png']) files['pulse.png'] = readPng(defaultProjectile.data).bytes;
  return files;
}

export function zipPackageFiles(files) {
  return zipSync(files, { level: 6 });
}

export function buildPackage(project, validated) {
  return zipPackageFiles(buildPackageFiles(project, validated));
}

export function installPath(project) {
  return 'mods/' + modKinds[project.kind].folder + '/' + (project.id || 'your.package.id') + '/';
}

export const defaultProjectile = { name: 'Default pulse', data: pngPrefix + 'iVBORw0KGgoAAAANSUhEUgAAAAkAAAAFCAYAAACXU8ZrAAAAKklEQVR4nGNggALlnlOXkDEDOoBJRD3+/x8ZwxVjkwRhEMBQiNckYtwEAPsZVefRMFoEAAAAAElFTkSuQmCC' };
const defaultFormPortrait = pngPrefix + 'iVBORw0KGgoAAAANSUhEUgAAAEgAAAAQCAYAAAC1MDndAAAAR0lEQVR4nO3U0QnAIAxAQTfuxm7QGSwKhVgq5K8F7yDgZ3gQSwFgOOrZ+ny9xy/dcUR68YwiUhBjrN5bEyjBiSX4pBPEAZhdha1nIQ5dT5QAAAAASUVORK5CYII=';
