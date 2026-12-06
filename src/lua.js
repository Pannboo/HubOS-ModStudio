import { formAnimationName, formPortraitName, hasGuidedMoves, needsPulse } from './navi-moves.js';

export const presets = {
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

function moveCode(move, trigger, object, spaces = '    ') {
  if (!move) return '';
  return `
${trigger === 'special' ? spaces + object + ':set_special_on_input(true)\n' : ''}${spaces}${object}.${trigger}_attack_func = function()
${spaces}    return custom_attack(player, "${move.effect}", ${luaText(move.state)}, ${move.frame}, ${move.power}, ${move.flinch})
${spaces}end
`;
}

function customAttackLua(project) {
  return (needsPulse(project) ? projectileLua : '') + `local function strike_tile(user, hit_props, tile)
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

local function custom_attack(user, effect, state, frame, power, flinch)
    local action = Action.new(user, state)
    local function perform()
        if effect == "heal" then
            user:set_health(math.min(user:max_health(), user:health() + power))
            return
        end

        local direction = user:facing()
        local hit_props = HitProps.new(power, flinch and Hit.Flinch or Hit.None,
            user:element(), user:context(), Drag.None)${needsPulse(project) ? `
        if effect == "shot" then
            fire_projectile(user, hit_props)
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

    if frame == 1 then
        action:on_execute(perform)
    else
        action:on_anim_frame(frame, perform)
    end
    return action
end

`;
}

function playerLua(project) {
  const forms = project.forms ?? [];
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
  const formCode = forms.map((form, index) => `
    do
        local form = player:create_form()
        form:set_description(${luaText([form.name.trim(), form.description.trim()].filter(Boolean).join("\n"))})
        form:set_mugshot_texture(${luaText(formPortraitName(index))})
        form.on_activate_func = function()
            set_battle_animation(player, "${formAnimationName(index)}")
        end
        form.on_deactivate_func = function()
            set_battle_animation(player, "battle.animation")
        end
${Object.entries(form.moves).map(([trigger, move]) => moveCode(move, trigger, 'form', '        ')).join('')}    end
`).join('');

  return `local BATTLE_TEXTURE = Resources.load_texture("battle.png")

${hasGuidedMoves(project) ? customAttackLua(project) : ''}${forms.length ? `local function set_battle_animation(player, path)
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
${normal}${charged}${moveCode(moves.special, 'special', 'player')}${formCode}end
`;
}

export function generateLua(project) {
  if (project.kind === 'player') return playerLua(project);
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
  return projectileLua + `function card_init(user, props)
    local action = Action.new(user, "CHARACTER_SHOOT")
    action:override_animation_frames({ { 1, 3 }, { 2, 4 }, { 3, 3 }, { 4, 12 } })
    action:on_anim_frame(2, function() fire_projectile(user, HitProps.from_card(props, user:context())) end)
    return action
end
`;
}

const projectileLua = `local PULSE_TEXTURE = Resources.load_texture("pulse.png")

local function fire_projectile(user, hit_props)
    local direction = user:facing()
    local front = user:get_tile(direction, 1)
    if not front or front:is_edge() then return end

    local spell = Spell.new(user:team())
    spell:set_facing(direction)
    spell:set_hit_props(hit_props)
    spell:set_texture(PULSE_TEXTURE)
    spell:set_offset(-4, -14)
    spell.on_collision_func = function() spell:delete() end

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
