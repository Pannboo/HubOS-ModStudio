import { clientLua, enemyScript } from './client-packages.js';
import { luaElement } from './elements.js';
import { battleFormAnimationName, formAnimationName, formPortraitName, hasGuidedMoves, needsPulse } from './navi-moves.js';

export const presets = {
  panel: { label: 'Change panel', help: 'Change the panel in front of you to a saved custom panel. Install both mods.' },
  shot: { label: 'Straight shot', help: 'Travels forward and stops at the first target. Uses the chip’s damage, elements and hit flags.' },
  wide: { label: 'Wide strike', help: 'Hits the three panels in the column directly ahead of the user.' },
  heal: { label: 'Recovery', help: 'Restores the user’s HP up to their maximum.' },
};

function luaText(value) {
  return '"' + value.toWellFormed().replace(/["\\\x00-\x1f\x7f]/g, (char) => {
    if (char === '"' || char === '\\') return '\\' + char;
    return '\\' + String(char.charCodeAt(0)).padStart(3, '0');
  }) + '"';
}

function moveCode(move, trigger, object, spaces = '    ', wrapSpecial = false) {
  const special = trigger === 'special';
  if (!move && !(special && wrapSpecial)) return '';
  const options = move && (move.step || move.restore)
    ? ', ' + (move.element ? luaElement(move.element) : 'nil') + ', ' + luaText(move.step || '') + ', ' + (move.restore || 0)
    : move?.element ? ', ' + luaElement(move.element) : '';
  const callback = move && `function()
${spaces}    return custom_attack(player, "${move.effect}", ${luaText(move.state)}, ${move.frame}, ${move.power}, ${move.flinch}${options})
${spaces}end`;
  const handler = special && wrapSpecial ? `with_battle_transform(${callback || ''})` : callback;
  return `
${special ? spaces + object + ':set_special_on_input(true)\n' : ''}${spaces}${object}.${trigger}_attack_func = ${handler}
`;
}

function customAttackLua(project) {
  return (needsPulse(project) ? projectileLua(project) : '') + `local function strike_tile(user, hit_props, tile)
    if not tile or tile:is_edge() then return end
    local spell = Spell.new(user:team())
    spell:set_facing(user:facing())
    spell:set_hit_props(hit_props)
    spell.on_update_func = function()
        spell:attack_tile()
        spell:delete()
    end
    Field.spawn(spell, tile)
end

local function custom_attack(user, effect, state, frame, power, flinch, element, step, restore)
    local action = Action.new(user, state)
    local performed = false
    local function perform()
        performed = true
        if restore and restore > 0 then
            user:set_health(math.min(user:max_health(), user:health() + restore))
        end
        if effect == "heal" then
            user:set_health(math.min(user:max_health(), user:health() + power))
            return
        end

        local direction = user:facing()
        local hit_props = HitProps.new(power, flinch and Hit.Flinch or Hit.None,
            element or user:element(), user:context(), Drag.None)${needsPulse(project) ? `
        if effect == "shot" or effect == "blast" then
            local burst
            if effect == "blast" then
                burst = function(tile)
                    for _, dir in ipairs({ Direction.Up, Direction.Down, Direction.Left, Direction.Right }) do
                        strike_tile(user, hit_props, tile:get_tile(dir, 1))
                    end
                end
            end
            fire_projectile(user, hit_props, burst)
            return
        end` : ''}

        local front = user:get_tile(direction, 1)
        if not front or front:is_edge() then return end
        strike_tile(user, hit_props, front)
        if effect == "wide" then
            strike_tile(user, hit_props, front:get_tile(Direction.Up, 1))
            strike_tile(user, hit_props, front:get_tile(Direction.Down, 1))
        end
    end

    if step and step ~= "" then
        action:on_end(function()
            if not performed or user:health() <= 0 then return end
            local dir = user:facing()
            if step == "retreat" then
                dir = dir == Direction.Left and Direction.Right or Direction.Left
            end
            local tile = user:get_tile(dir, 1)
            if tile and not tile:is_edge() and user:can_move_to(tile) then user:slide(tile, 6) end
        end)
    end
    if frame == 1 then
        action:on_execute(perform)
    else
        action:on_anim_frame(frame, perform)
    end
    return action
end

`;
}

const battleTransformLua = `local function battle_transformations(player)
    local forms = {}
    local elapsed = 0
    local next_activation = 0
    local special_requested
    local special_ready = false

    local watcher = player:create_component(Lifetime.ActiveBattle)
    watcher.on_update_func = function()
        elapsed = elapsed + 1
        local hp = player:health()
        if hp <= 0 then return end
        if elapsed < next_activation or player:has_actions() or player:is_moving() or player:is_inactionable() then
            return
        end

        for _, entry in ipairs(forms) do
            local ready = (entry.trigger == "health" and hp * 100 <= player:max_health() * entry.value)
                or (entry.trigger == "timer" and elapsed >= entry.value * 60)
                or (entry == special_requested and special_ready)
            if not entry.used and ready then
                entry.used = true
                if entry == special_requested then
                    special_requested = nil
                    special_ready = false
                end
                next_activation = elapsed + 60
                entry.form:activate()
                return
            end
        end
    end

    local function with_battle_transform(fallback)
        return function()
            if not special_requested and player:health() > 0 then
                for _, entry in ipairs(forms) do
                    if entry.trigger == "special" and not entry.used then
                        special_requested = entry
                        special_ready = false

                        -- Reserve the button press and swap the art after this action has ended.
                        local action = Action.new(player, "CHARACTER_IDLE")
                        action:override_animation_frames({ { 1, 6 } })
                        action:on_execute(function() special_ready = true end)
                        action:on_end(function()
                            if not special_ready then special_requested = nil end
                        end)
                        return action
                    end
                end
            end
            if fallback then return fallback() end
        end
    end

    return forms, with_battle_transform
end

`;

function playerLua(project) {
  const forms = project.forms ?? [];
  const battleForms = project.battleForms ?? [];
  const buttonTrigger = battleForms.some((form) => form.trigger.kind === 'special');
  const moves = project.moves ?? {};
  const normal = moveCode(moves.normal, 'normal', 'player') || `
    player.normal_attack_func = function()
        return Buster.new(player, false, player:attack_level() * ${project.buster})
    end
`;
  const charged = moveCode(moves.charged, 'charged', 'player') || `
    player.charged_attack_func = function()
        return Buster.new(player, true, player:attack_level() * ${project.charge})
    end
`;

  function createForm(form, index, battleTriggered = false) {
    const path = battleTriggered ? battleFormAnimationName(index) : formAnimationName(index);
    const info = battleTriggered
      ? `        battle_forms[#battle_forms + 1] = { form = form, trigger = ${luaText(form.trigger.kind)}, value = ${form.trigger.value ?? 'nil'} }`
      : `        form:set_description(${luaText([form.name.trim(), form.description.trim()].filter(Boolean).join("\n"))})
        form:set_mugshot_texture(${luaText(formPortraitName(index))})`;
    return `
    do
        local form = player:${battleTriggered ? 'create_hidden_form' : 'create_form'}()
${info}
        form.on_activate_func = function()
            set_battle_animation(player, "${path}")${form.element ? '\n            player:set_element(' + luaElement(form.element) + ')' : ''}
        end
        form.on_deactivate_func = function()
            set_battle_animation(player, "battle.animation")${form.element ? '\n            player:set_element(' + luaElement(project.element) + ')' : ''}
        end
${Object.entries(form.moves).map(([trigger, move]) => moveCode(move, trigger, 'form', '        ', buttonTrigger)).join('')}    end
`;
  }

  const formCode = forms.map((form, index) => createForm(form, index)).join('');
  const battleFormCode = battleForms.map((form, index) => createForm(form, index, true)).join('');

  return `local BATTLE_TEXTURE = Resources.load_texture("battle.png")

${hasGuidedMoves(project) ? customAttackLua(project) : ''}${battleForms.length ? battleTransformLua : ''}${forms.length || battleForms.length ? `local function set_battle_animation(player, path)
    player:load_animation(path)
    local animation = player:animation()
    animation:set_state("CHARACTER_IDLE")
    animation:set_playback(Playback.Loop)
end

` : ''}function player_init(player)
    player:set_texture(BATTLE_TEXTURE)
    player:load_animation("battle.animation")
    player:set_height(${project.height})
    player:set_charge_position(0, -${Math.round(project.height * 0.55)})
${battleForms.length ? '    local battle_forms, with_battle_transform = battle_transformations(player)\n' : ''}${normal}${charged}${moveCode(moves.special, 'special', 'player', '    ', buttonTrigger)}${formCode}${battleFormCode}end
`;
}

export function generateEnemyLua(project) {
  return enemyScript(project, luaText);
}

export function generateLua(project) {
  if (project.kind === 'player') {
    const source = playerLua(project);
    if (!project.practiceCard) return source;
    const { id, code } = project.practiceCard;
    return source + `
local initialise = player_init
function player_init(player)
    initialise(player)
    player:set_special_on_input(true)
    player.special_attack_func = function()
        return Action.from_card(player, CardProperties.from_package(${luaText(id)}, ${luaText(code)}))
    end
end
`;
  }
  if (project.kind === 'augment') return 'function augment_init(augment)\nend\n';
  if (project.kind !== 'card') return clientLua(project, luaText);
  if (project.preset === 'panel') {
    return `function card_init(user, props)
    local action = Action.new(user, "CHARACTER_IDLE")
    action:override_animation_frames({ { 1, 18 } })
    action:on_execute(function()
        local tile = user:get_tile(user:facing(), 1)
        local state = TileState[${luaText(project.tileKey)}]
        if tile and not tile:is_edge() and state >= 0 then tile:set_state(state) end
    end)
    return action
end
`;
  }
  if (project.preset === 'heal') {
    return `function card_init(user, props)
    local action = Action.new(user, "CHARACTER_IDLE")
    action:override_animation_frames({ { 1, 18 } })
    action.on_execute_func = function()
        user:set_health(math.min(user:max_health(), user:health() + props.recover))
    end
    return action
end
`;
  }
  if (project.preset === 'wide') {
    return `local function strike(user, props, tile)
    if not tile or tile:is_edge() then return end

    local spell = Spell.new(user:team())
    spell:set_facing(user:facing())
    spell:set_hit_props(HitProps.from_card(props, user:context()))
    spell.on_update_func = function()
        spell:attack_tile()
        spell:delete()
    end
    Field.spawn(spell, tile)
end

function card_init(user, props)
    local state = user:animation():has_state("CHARACTER_SWING_HAND") and "CHARACTER_SWING_HAND" or "CHARACTER_IDLE"
    local action = Action.new(user, state)
    if state == "CHARACTER_SWING_HAND" then
        action:override_animation_frames({ { 1, 4 }, { 2, 4 }, { 3, 4 }, { 4, 12 } })
        action:on_anim_frame(2, function()
            local front = user:get_tile(user:facing(), 1)
            if not front then return end
            strike(user, props, front)
            strike(user, props, front:get_tile(Direction.Up, 1))
            strike(user, props, front:get_tile(Direction.Down, 1))
        end)
    else
        action:override_animation_frames({ { 1, 18 } })
        action.on_execute_func = function()
            local front = user:get_tile(user:facing(), 1)
            if not front then return end
            strike(user, props, front)
            strike(user, props, front:get_tile(Direction.Up, 1))
            strike(user, props, front:get_tile(Direction.Down, 1))
        end
    end
    return action
end
`;
  }
  return projectileLua(project) + `function card_init(user, props)
    local action = Action.new(user, "CHARACTER_SHOOT")
    action:override_animation_frames({ { 1, 3 }, { 2, 4 }, { 3, 3 }, { 4, 12 } })
    action:on_anim_frame(2, function() fire_projectile(user, HitProps.from_card(props, user:context())) end)
    return action
end
`;
}

const projectileLua = (project) => `local PULSE_TEXTURE = Resources.load_texture("pulse.png")

local function fire_projectile(user, hit_props, burst)
    local direction = user:facing()
    local front = user:get_tile(direction, 1)
    if not front or front:is_edge() then return end

    local spell = Spell.new(user:team())
    spell:set_facing(direction)
    spell:set_hit_props(hit_props)
    spell:set_texture(PULSE_TEXTURE)
    ${project.assets?.pulse ? `local sprite = spell:sprite()
    spell:set_offset(-math.floor(sprite:width() / 2), -12 - math.floor(sprite:height() / 2))` : 'spell:set_offset(-4, -14)'}
    spell.on_collision_func = function()
        if burst then
            local explode = burst
            burst = nil
            explode(spell:current_tile())
        end
        spell:delete()
    end

    local elapsed = 0
    spell.on_update_func = function()
        spell:attack_tile()
        elapsed = elapsed + 1
        if elapsed < 2 then return end
        elapsed = 0

        local next_tile = spell:get_tile(direction, 1)
        if next_tile and not next_tile:is_edge() then
            next_tile:add_entity(spell)
        else
            spell:delete()
        end
    end
    Field.spawn(spell, front)
end

`;
