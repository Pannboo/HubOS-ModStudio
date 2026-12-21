import { elements, luaElement } from './elements.js';
import { packageTags } from './augments.js';

export const moreKinds = {
  encounter: {
    label: 'Encounter', untitled: 'Untitled encounter', folder: 'encounters', entry: 'encounter_init',
    help: 'Create a practice battle. Draw an enemy and place it on the grid.',
    tryIt: 'Open Sim in HubOS and select this battle. Stand in the enemy’s row to try its attack.',
    defaults: { enemyName: 'Prism', enemyHealth: 80, enemyDamage: 10, enemyDelay: 120, formation: '5,2', enemyLua: '' },
    assets: [
      { key: 'enemy', label: 'Enemy sprite', animated: true, help: 'The enemy loops its idle animation. Place the anchor at its feet.' },
      { key: 'preview', label: 'Battle preview', help: 'Artwork shown when choosing this battle.' },
    ],
  },
  status: {
    label: 'Status', untitled: 'Untitled status', folder: 'statuses', entry: 'status_init',
    help: 'Give a chip a temporary effect such as stopping movement or attacks.',
    tryIt: 'Save this project, then choose it in a damaging chip’s Linked effects. Install both mods and hit a target with the chip.',
    defaults: { flagName: 'StudioSnare', duration: 90, blocksActions: false, blocksMobility: true, ailment: true, exclusions: '', blockedBy: '', blocksFlags: '' },
    assets: [{ key: 'statusIcon', size: [14, 14], label: 'Status icon', optional: true, help: 'A small symbol for this status.' }],
  },
  tile_state: {
    label: 'Battle panel', untitled: 'Untitled panel', folder: 'tile_states', entry: 'tile_state_init',
    help: 'Design an animated floor panel that can heal, hurt or block movement.',
    tryIt: 'Save this project, then choose it in a chip’s Change panel preset. Install both mods and use the chip in battle.',
    defaults: { stateName: 'StudioBloom', lifetime: 300, hideFrame: false, hideBody: false, hole: false, panelHP: 10 },
    assets: [{ key: 'tile', size: [40, 30], label: 'Panel animation', animated: true, help: 'Draw the panel overlay in the Default state. Start with 40 × 30 pixels.' }],
  },
  resource: {
    label: 'Resource pack', untitled: 'Untitled resource pack', folder: 'resources',
    help: 'Change the main menu background, with optional replacement images and sounds.',
    tryIt: 'Enable the pack under Config in HubOS and restart. The chosen time of day controls when your background appears.',
    defaults: { period: 'ALL' },
    assets: [{ key: 'background', label: 'Menu background', animated: true, help: 'Draw or import a 240 × 160 background. Duplicate a frame to animate it.' }],
  },
  library: {
    label: 'Library', untitled: 'Untitled library', folder: 'libraries',
    help: 'Share a texture and settings with other mod creators.',
    tryIt: 'Install alongside the mod that uses this library. Add the library ID to the consuming script’s library dependencies.',
    defaults: { power: 30 },
    assets: [{ key: 'preview', label: 'Shared artwork', help: 'This library supplies the artwork as a texture for other mods.' }],
  },
  pack: {
    label: 'Mod pack', untitled: 'Untitled mod pack', folder: 'libraries',
    help: 'Group related chips, augments and other dependencies in a package list.',
    tryIt: 'Share this list with the separate mods it references. Install each dependency as well.',
    defaults: {},
    assets: [],
  },
};

export const periods = ['ALL', 'MORNING', 'DAY', 'SUNSET', 'NIGHT'];
export const dependencies = { augments: 'Augments', cards: 'Chips', characters: 'Enemies', libraries: 'Libraries and packs', statuses: 'Statuses', tile_states: 'Battle panels' };
export const dependencyIds = (source) => [...new Set(source.split(/[\s,]+/).filter(Boolean))];
export const validPackageId = (id) => /^[A-Za-z0-9_@.#-]+$/.test(id);
const symbol = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const builtins = ['Normal', 'Void', 'Broken', 'Cracked', 'PermaHole', 'Hole', 'None', 'All', 'Root',
  'Freeze', 'Confuse', 'Flash', 'Flinch', 'Paralyze', 'Blind', 'Drain', 'Drag', 'NoCounter', 'RetainIntangible',
  'PierceGuard', 'PierceGround', 'PierceInvis'];

export function inspectClientPackage(project, add, number) {
  const p = project;
  if (p.kind === 'encounter') {
    if (!p.enemyName.trim()) add('Enemy', 'Give your enemy a name.');
    number('enemyHealth', 'Enemy HP', 1, 9999);
    number('enemyDamage', 'Shot damage', 0, 9999);
    number('enemyDelay', 'Shot interval', 15, 3600);
    const cells = p.formation.split(' ');
    if (!cells.every(cell => /^[456],[123]$/.test(cell)) || new Set(cells).size !== cells.length) {
      add('Formation', 'Choose at least one square on the enemy side.');
    }
    if (p.customLua && p.enemyLua && !/\bfunction\s+character_init\s*\(/.test(p.enemyLua)) add('Enemy script', 'Define character_init.');
  }
  if (p.kind === 'status') {
    number('duration', 'Duration', 1, 36000);
    if (!symbol.test(p.flagName) || builtins.includes(p.flagName)) add('Status key', 'Choose a unique name such as SparkSnare.');
  }
  if (p.kind === 'tile_state') {
    number('lifetime', 'Lifetime', 0, 36000);
    number('panelHP', 'HP on entry', -9999, 9999);
    if (!symbol.test(p.stateName) || builtins.includes(p.stateName)) add('Panel key', 'Choose a unique name such as SparkPanel.');
  }
  if (p.kind === 'library') number('power', 'Shared power', 0, 9999);
  if (p.kind === 'resource' && !periods.includes(p.period)) add('Time of day', 'Choose a time of day.');
  if (p.kind === 'pack' && !Object.values(p.dependencies).some(value => dependencyIds(value).length)) {
    add('Included mods', 'Choose at least one package to include.');
  }
  if (p.kind === 'card') {
    if (p.preset === 'panel' && (!validPackageId(p.tileId) || !symbol.test(p.tileKey))) add('Panel', 'Choose a saved panel project.');
    if (usesStatus(p) && (!validPackageId(p.statusId) || !symbol.test(p.statusKey))) add('Status', 'Choose a saved status project.');
  }
  for (const [name, ids] of Object.entries(p.dependencies)) {
    if (dependencyIds(ids).some(id => !validPackageId(id) || id === p.id)) add(dependencies[name], 'Enter the IDs of other packages.');
  }
}

export const usesStatus = p => p.kind === 'card' && Boolean(p.statusId) && ['shot', 'wide'].includes(p.preset);

export function clientMetadata(p) {
  switch (p.kind) {
    case 'encounter': return { preview_texture_path: 'preview.png' };
    case 'status': return {
      flag_name: p.flagName, durations: [p.duration], blocks_actions: p.blocksActions,
      blocks_mobility: p.blocksMobility, ailment: p.ailment, mutual_exclusions: packageTags(p.exclusions),
      blocked_by: packageTags(p.blockedBy), blocks_flags: packageTags(p.blocksFlags),
      ...(p.assets.statusIcon && { icon_texture_path: 'statusIcon.png' }),
    };
    case 'tile_state': return {
      state_name: p.stateName, texture_path: 'tile.png', animation_path: 'tile.animation',
      ...(p.lifetime && { max_lifetime: p.lifetime }), hide_frame: p.hideFrame,
      hide_body: p.hideBody, hole: p.hole, cleanser_element: p.element,
    };
    case 'library': return { preview_texture_path: 'preview.png' };
    default: return {};
  }
}

export function clientLua(p, quote) {
  switch (p.kind) {
    case 'encounter': {
      const cells = p.formation.split(' ').filter(cell => /^[456],[123]$/.test(cell));
      return `function encounter_init(encounter)
    local enemy = encounter:create_spawner(${quote(p.id + '.enemy')}, Rank.V1)
${cells.map(cell => '    enemy:spawn_at(' + cell + ')').join('\n')}
end
`;
    }
    case 'tile_state': return `function tile_state_init(panel)
${p.panelHP && !p.hole ? `    panel.on_entity_enter_func = function(_, entity)
        if Living.from(entity) and entity:health() > 0 then
            entity:set_health(math.max(0, math.min(entity:max_health(), entity:health() + ${p.panelHP})))
        end
    end
` : ''}end
`;
    case 'status': return 'function status_init(status)\nend\n';
    case 'library': return `return {
    texture = Resources.load_texture("preview.png"),
    power = ${p.power},
    element = ${luaElement(elements.includes(p.element) ? p.element : 'none')}
}
`;
    case 'pack': return 'return {}\n';
    case 'resource': return '';
  }
}

export function enemyScript(p, quote) {
  const element = luaElement(elements.includes(p.element) ? p.element : 'none');
  return `function character_init(enemy)
    enemy:set_name(${quote(p.enemyName)})
    enemy:set_health(${p.enemyHealth})
    enemy:set_height(30)
    enemy:set_element(${element})
    enemy:set_texture(Resources.load_texture("enemy.png"))
    enemy:load_animation("enemy.animation")
    local animation = enemy:animation()
    animation:set_state("CHARACTER_IDLE")
    animation:set_playback(Playback.Loop)
${p.enemyDamage > 0 ? `    local timer = enemy:create_component(Lifetime.ActiveBattle)
    local ticks = 0
    timer.on_update_func = function()
        ticks = ticks + 1
        if ticks < ${p.enemyDelay} or enemy:is_inactionable() then return end
        ticks = 0
        local facing = enemy:facing()
        local tile = enemy:get_tile(facing, 1)
        if not tile or tile:is_edge() then return end
        local shot = Spell.new(enemy:team())
        shot:set_facing(facing)
        shot:set_texture(Resources.load_texture("pulse.png"))
        shot:set_offset(-4, -14)
        shot:set_hit_props(HitProps.new(${p.enemyDamage}, Hit.Flinch, ${element}, enemy:context(), Drag.None))
        shot.on_collision_func = function() shot:delete() end
        local delay = 0
        shot.on_update_func = function()
            shot:attack_tile()
            delay = delay + 1
            if delay < 5 then return end
            delay = 0
            local next_tile = shot:get_tile(facing, 1)
            if not next_tile or next_tile:is_edge() then shot:delete() else next_tile:add_entity(shot) end
        end
        Field.spawn(shot, tile)
    end
` : ''}end
`;
}
