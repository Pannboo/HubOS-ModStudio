import { animationIssues, battleStates, parseAnimation, writeAnimation } from './animation.js';

export const triggers = { normal: 'Normal shot', charged: 'Charged shot', special: 'Special button' };
export const moveEffects = {
  shot: { label: 'Straight projectile', state: 'CHARACTER_SHOOT', help: 'A visible shot travels forward and stops at the first target.' },
  strike: { label: 'Close strike', state: 'CHARACTER_SWING_HAND', help: 'Hits the panel immediately ahead.' },
  wide: { label: 'Wide strike', state: 'CHARACTER_SWING_HAND', help: 'Hits up to three panels in the column immediately ahead.' },
  heal: { label: 'Self recovery', state: 'CHARACTER_IDLE', help: 'Restores HP up to the Navi’s maximum.' },
};

export const maxForms = 5;
export const formAnimationName = (index) => 'form-' + (index + 1) + '.animation';
export const formPortraitName = (index) => 'form-' + (index + 1) + '.png';

export function newMove(effect) {
  return { effect, state: moveEffects[effect].state, frame: 1, power: effect === 'heal' ? 50 : 30, flinch: false };
}

export function newForm() {
  return { name: '', description: '', states: {}, moves: {} };
}

function normalizeMoves(input) {
  const moves = {};
  for (const trigger of Object.keys(triggers)) {
    const move = input?.[trigger];
    if (!move || !Object.hasOwn(moveEffects, move.effect)) continue;
    moves[trigger] = {
      ...newMove(move.effect),
      state: typeof move.state === 'string' ? move.state : '',
      frame: typeof move.frame === 'number' ? move.frame : null,
      power: typeof move.power === 'number' ? move.power : null,
      flinch: move.flinch === true,
    };
  }
  return moves;
}

export function normalizeNaviMoves(input, readPng) {
  const forms = Array.isArray(input.forms) ? input.forms.slice(0, maxForms).map((form) => {
    const result = newForm();
    result.name = typeof form?.name === 'string' ? form.name : '';
    result.description = typeof form?.description === 'string' ? form.description : '';
    result.moves = normalizeMoves(form?.moves);
    for (const state of Object.keys(battleStates)) {
      const source = form?.states?.[state];
      if (typeof source === 'string' && source) result.states[state] = source;
    }
    if (form?.portrait?.data) {
      readPng(form.portrait.data);
      result.portrait = { data: form.portrait.data, name: typeof form.portrait.name === 'string' ? form.portrait.name : 'form.png' };
    }
    return result;
  }) : [];
  return { moves: normalizeMoves(input.moves), forms };
}

const allMoves = (project) => [...Object.values(project.moves ?? {}), ...(project.forms ?? []).flatMap((form) => Object.values(form.moves))];
export const hasGuidedMoves = (project) => allMoves(project).length > 0;
export const needsPulse = (project) => allMoves(project).some((move) => move.effect === 'shot');

export function formStates(base, form) {
  const mapped = new Map(base);
  for (const [destination, source] of Object.entries(form.states)) {
    if (base.has(source)) mapped.set(destination, base.get(source));
  }
  return mapped;
}

export function inspectNaviMoves(project, source, png) {
  const errors = [];
  const warnings = [];
  const files = {};
  const forms = project.forms ?? [];
  if (!source || (!hasGuidedMoves(project) && !forms.length)) return { errors, warnings, files };
  const { states } = parseAnimation(source);

  function checkMoves(moves, available, prefix = '', inherited = {}) {
    for (const [trigger, move] of Object.entries(moves ?? {})) {
      const title = prefix + triggers[trigger];
      const frames = available.get(move.state);
      if (!frames?.length || !/^[A-Z][A-Z0-9_]*$/.test(move.state)) {
        errors.push(title + ' · Choose a battle animation state with a name made of letters, digits, and underscores.');
      } else if (!Number.isInteger(move.frame) || move.frame < 1 || move.frame > frames.length) {
        errors.push(title + ' · Choose an effect frame from 1 to ' + frames.length + '.');
      } else if (frames.some((frame) => frame.ticks <= 0)) {
        errors.push(title + ' · Give every frame in ' + move.state + ' a positive duration in the Sprite Workshop.');
      }
      if (inherited[trigger] === move) continue;
      if (!Number.isInteger(move.power) || move.power < 1 || move.power > 9999) {
        errors.push(title + ' · Set damage or recovery to a whole number from 1 to 9999.');
      }
    }
  }

  checkMoves(project.moves, states);
  for (const [index, form] of forms.entries()) {
    const title = 'Form ' + (index + 1) + (form.name.trim() ? ' · ' + form.name.trim() : '');
    if (!form.name.trim()) errors.push(title + ' · Enter a name.');
    if (!form.states.CHARACTER_IDLE) errors.push(title + ' · Choose a transformed idle pose.');
    else if (states.get(form.states.CHARACTER_IDLE)?.every((frame) => frame.blank)) {
      errors.push(title + ' · The transformed idle state needs at least one visible frame.');
    }
    for (const [destination, source] of Object.entries(form.states)) {
      if (!states.has(source)) errors.push(title + ' · ' + destination + ' refers to a missing state (' + source + ').');
    }
    const mapped = formStates(states, form);
    const animation = writeAnimation(mapped);
    const result = animationIssues('battle', parseAnimation(animation), png.width, png.height);
    for (const error of result.errors) errors.push(title + ' · ' + error);
    for (const warning of result.warnings) warnings.push(title + ' · ' + warning);
    checkMoves({ ...project.moves, ...form.moves }, mapped, title + ' · ', project.moves);
    files[formAnimationName(index)] = animation;
  }
  return { errors, warnings, files };
}
