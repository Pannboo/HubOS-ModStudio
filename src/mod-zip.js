import { unzipSync, strToU8 } from 'fflate';
import { parse } from 'smol-toml';
import { encodeExtraFile, readPackageText } from './package-files.js';
import {
  newProject,
  assetsFor,
  shapeProject,
  inspect,
  pngPrefix,
  entryLua,
  buildPackageFiles,
  zipPackageFiles,
} from './project.js';
import { newMove } from './navi-moves.js';

const recipe = 'studio-settings.json';
const limit = 48 * 1024 * 1024;

// Only include public game settings. No original drawing, hidden layers,
// project keys, file names or unused Lua drafts belong in the playable ZIP.
export function modZip(project, files) {
  const settings = {};
  for (const name of Object.keys(newProject(project.kind, ''))) {
    if (['assets', 'animations', 'key', 'lua', 'enemyLua', 'packageFiles', 'forms', 'battleForms'].includes(name))
      continue;
    settings[name] = project[name];
  }
  for (const key of ['forms', 'battleForms']) {
    if (project[key])
      settings[key] = project[key].map(({ name, description, element, states, moves, trigger, portrait }) => ({
        name,
        description,
        element,
        states,
        moves,
        trigger,
        hasPortrait: !!portrait,
      }));
  }
  if (project.kind === 'resource') settings.replacements = project.packageFiles.map((f) => f.path);
  settings.hasPulse = !!project.assets.pulse;
  return zipPackageFiles({ ...files, [recipe]: strToU8(JSON.stringify(settings)) });
}

function readArchive(bytes) {
  if (bytes.length < 22 || bytes.length > limit) throw new Error('Choose a valid mod ZIP up to 48 MiB.');
  const names = new Set();
  let total = 0;
  const sizes = new Map();
  const raw = unzipSync(bytes, {
    filter({ name, size, originalSize, compression }) {
      if (
        names.size >= 128 ||
        name.length > 200 ||
        !/^[a-zA-Z0-9._ /-]+$/.test(name) ||
        name
          .replace(/\/$/, '')
          .split('/')
          .some((p) => !p || ['.', '..', '__proto__', 'prototype', 'constructor'].includes(p)) ||
        names.has(name.toLowerCase())
      )
        throw new Error('Unsafe or duplicate file path in mod ZIP.');
      names.add(name.toLowerCase());
      if (
        !Number.isSafeInteger(originalSize) ||
        originalSize < 0 ||
        originalSize > 4194304 ||
        (total += originalSize) > limit ||
        size > bytes.length ||
        (!compression && size !== originalSize)
      )
        throw new Error('Mod ZIP exceeds the file size limits.');
      if (name.endsWith('/')) return false;
      sizes.set(name, originalSize);
      return true;
    },
  });
  const manifests = Object.keys(raw).filter((n) => /(^|\/)package\.toml$/.test(n));
  if (manifests.length !== 1) throw new Error('Choose one game mod ZIP containing package.toml.');
  const root = manifests[0].slice(0, -12);
  const files = new Map();
  for (const [name, data] of Object.entries(raw)) {
    if (!name.startsWith(root) || sizes.get(name) !== data.length)
      throw new Error('Damaged ZIP or files outside the package.');
    files.set(name.slice(root.length), data);
  }
  return files;
}

async function legacy(pkg, manifest, files, kestrel) {
  if (!['player', 'card'].includes(pkg.category))
    throw new Error('Older ZIPs need a standard Navi or chip. Use an editable project for other older mods.');
  const code = files.get('entry.lua');
  if (!code) throw new Error('Missing entry.lua.');
  const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', code)), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('');
  // Known v0.3 scripts have editable equivalents. Never run an imported script
  // to guess its settings, even when it has the same package ID as an example.
  const example =
    kestrel &&
    pkg.id === kestrel.id &&
    fingerprint === '5d7d75eb29d7338130905fe8965db5f219bddb5598b3613c2ba66f968072d001';
  const p = example ? structuredClone(kestrel) : newProject(pkg.category, '');
  p.customLua = !example;
  for (const key of ['health', 'element', 'damage', 'recover', 'limit', 'hidden', 'conceal'])
    if (pkg[key] !== undefined) p[key] = pkg[key];
  for (const [key, ids] of Object.entries(manifest.dependencies ?? {})) {
    if (!Object.hasOwn(p.dependencies, key) || !Array.isArray(ids)) throw new Error('Unsupported dependency group.');
    p.dependencies[key] = ids.join(', ');
  }
  if (pkg.tags) p.tags = pkg.tags.join(', ');
  if (pkg.category === 'player') {
    for (const k of ['mega', 'giga', 'dark', 'deck']) p[k] = pkg[k + '_boost'] ?? 0;
    if (
      pkg.id === 'studio.player.ruby.pixel' &&
      fingerprint === '07a2812d7ddf782880695fbd904b58265a4a1776819d46a6d1aaf45a64ced106'
    ) {
      p.customLua = false;
      p.height = 48;
      for (const [trigger, power] of [
        ['normal', 10],
        ['charged', 35],
        ['special', 25],
      ]) {
        p.moves[trigger] = { ...newMove(trigger === 'special' ? 'wide' : 'shot'), power, frame: 3 };
      }
    }
  } else {
    p.codes = (pkg.codes ?? []).join(', ');
    p.cardClass = pkg.card_class ?? 'standard';
    p.secondaryElement = pkg.secondary_element ?? 'none';
    p.timeFreeze = !!pkg.time_freeze;
    p.skipIntro = !!pkg.skip_time_freeze_intro;
    p.preventCounter = !!pkg.prevent_time_freeze_counter;
    p.flags = pkg.hit_flags ?? [];
    for (const [key, field] of [
      ['canBoost', 'can_boost'],
      ['canCharge', 'can_charge'],
      ['regular', 'regular_allowed'],
    ])
      if (typeof pkg[field] === 'boolean') p[key] = pkg[field] ? 'yes' : 'no';
    if (!files.has('pulse.png')) p.preset = 'wide';
  }
  return p;
}

export async function openModZip(bytes, key, kestrel) {
  const files = readArchive(bytes);
  const text = (path) => (files.has(path) ? readPackageText(files.get(path)) : '');
  const manifest = parse(text('package.toml'));
  const pkg = manifest.package;
  if (!pkg?.id || !pkg.name) throw new Error('Missing package name or ID.');
  const modern = files.has(recipe);
  const input = modern ? JSON.parse(text(recipe)) : await legacy(pkg, manifest, files, kestrel);
  if (input.kind !== pkg.category || (modern && input.id !== pkg.id))
    throw new Error('ZIP settings do not match package.toml.');
  Object.assign(input, {
    id: pkg.id,
    name: pkg.name,
    longName: pkg.long_name ?? '',
    description: pkg.description ?? '',
    longDescription: pkg.long_description ?? '',
    assets: {},
    animations: {},
    packageFiles: [],
    lua: input.customLua ? text('entry.lua') : '',
  });
  if (input.kind === 'encounter') input.enemyLua = input.customLua ? text('enemy/entry.lua') : '';
  function png(path) {
    return { name: path.split('/').pop(), data: pngPrefix + encodeExtraFile(files.get(path)) };
  }
  for (const slot of assetsFor(input.kind)) {
    let base = slot.key === 'enemy' ? 'enemy/enemy' : slot.key;
    if (input.kind === 'resource')
      base = 'resources/scenes/main_menu/BACKGROUNDS/' + (input.period === 'ALL' ? 'MORNING' : input.period);
    if (modern && slot.key === 'pulse' && !input.hasPulse) continue;
    if (files.has(base + '.png')) input.assets[slot.key] = png(base + '.png');
    if (slot.animated && files.has(base + '.animation')) input.animations[slot.key] = text(base + '.animation');
  }
  for (const [i, form] of (input.forms ?? []).entries()) {
    const path = 'form-' + (i + 1) + '.png';
    delete form.portrait;
    if ((!modern || form.hasPortrait) && files.has(path)) form.portrait = png(path);
  }
  for (const [path, data] of files) {
    if (
      path.startsWith('custom/') ||
      (input.kind === 'resource' && path.startsWith('resources/') && input.replacements?.includes(path.slice(10)))
    )
      input.packageFiles.push({ path: path.slice(path.indexOf('/') + 1), data: encodeExtraFile(data) });
  }
  const project = shapeProject(input, key);
  const report = inspect(project);
  if (report.errors.length) throw new Error('Cannot recover this mod. ' + report.errors[0]);
  if (modern && project.kind !== 'resource' && text('entry.lua') !== entryLua(project))
    throw new Error('The script has changed since export. Open the original project to keep those changes.');
  const rebuilt = buildPackageFiles(project, report);
  const extra = [...files.keys()].find((path) => path !== recipe && !Object.hasOwn(rebuilt, path));
  if (extra) throw new Error('Unsupported file ' + extra + '. Open the editable project to preserve it.');
  for (const path of Object.keys(rebuilt)) {
    if (!files.has(path)) throw new Error('Missing ' + path + '. Use the original project instead.');
    if (modern && !path.endsWith('.png') && !path.endsWith('.ogg') && text(path) !== readPackageText(rebuilt[path]))
      throw new Error('Modified file ' + path + '. Open the original project instead.');
  }
  return project;
}
