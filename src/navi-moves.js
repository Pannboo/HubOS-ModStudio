import { elements } from './elements.js';
import { animationIssues, battleStates, parseAnimation, writeAnimation } from './animation.js';

export const triggers = { normal: 'Normal shot', charged: 'Charged shot', special: 'Special button' };
export const moveEffects = {
  shot: { label: 'Straight projectile', state: 'CHARACTER_SHOOT', help: 'A visible shot travels forward and stops at the first target.' },
  blast: { label: 'Explosive shot', state: 'CHARACTER_SHOOT', help: 'A projectile hits its target and bursts onto the adjacent panels.' },
  strike: { label: 'Close strike', state: 'CHARACTER_SWING_HAND', help: 'Hits the panel immediately ahead.' },
  wide: { label: 'Wide strike', state: 'CHARACTER_SWING_HAND', help: 'Hits up to three panels in the column immediately ahead.' },
  heal: { label: 'Self recovery', state: 'CHARACTER_IDLE', help: 'Restores HP up to the Navi’s maximum.' },
};

export const maxForms = 5;
export const maxBattleForms = 3;

export const battleFormTriggers = {
  health: { label: 'HP at or below', unit: 'HP threshold (%)', initial: 35, min: 1, max: 99,
    help: 'Activates while alive when current HP is at or below this percentage of maximum HP.' },
  timer: { label: 'After time in battle', unit: 'Active battle time (seconds)', initial: 15, min: 1, max: 600,
    help: 'Counts time while fighting. Card Select and time freezes pause the timer.' },
  special: { label: 'Press the Special button', help: 'Uses one Special press to transform. Later presses use the current form’s Special attack if there is no other button-triggered form waiting.' },
};

export const battleFormAnimationName = (index) => 'battle-form-' + (index + 1) + '.animation';
export const formAnimationName = (index) => 'form-' + (index + 1) + '.animation';
export const formPortraitName = (index) => 'form-' + (index + 1) + '.png';

export function newMove(effect) {
  return { effect, element: '', state: moveEffects[effect].state, frame: 1, power: effect === 'heal' ? 50 : 30, flinch: false };
}

export function newForm() {
  return { name: '', description: '', element: '', states: {}, moves: {} };
}

export function newBattleForm(trigger) {
  return { ...newForm(), trigger: { kind: trigger, value: battleFormTriggers[trigger].initial ?? null } };
}

function normalizeMoves(input) {
  const moves = {};
  for (const trigger of Object.keys(triggers)) {
    const move = input?.[trigger];
    if (!move || !Object.hasOwn(moveEffects, move.effect)) continue;
    moves[trigger] = {
      ...newMove(move.effect),
      element: typeof move.element === 'string' ? move.element : '',
      state: typeof move.state === 'string' ? move.state : '',
      frame: typeof move.frame === 'number' ? move.frame : null,
      power: typeof move.power === 'number' ? move.power : null,
      flinch: move.flinch === true,
      ...(move.step ? { step: move.step } : {}),
      ...(move.restore != null ? { restore: move.restore } : {}),
    };
  }
  return moves;
}

export function normalizeNaviMoves(input, readPng) {
  function normalizeForm(form) {
    const result = newForm();
    result.name = typeof form?.name === 'string' ? form.name : '';
    result.description = typeof form?.description === 'string' ? form.description : '';
    result.element = typeof form?.element === 'string' ? form.element : '';
    result.moves = normalizeMoves(form?.moves);
    for (const state of Object.keys(battleStates)) {
      const source = form?.states?.[state];
      if (typeof source === 'string' && source) result.states[state] = source;
    }
    return result;
  }

  const forms = Array.isArray(input.forms) ? input.forms : [];
  const battleForms = Array.isArray(input.battleForms) ? input.battleForms : [];
  if (forms.length > maxForms || battleForms.length > maxBattleForms) {
    throw new Error('A Navi supports up to five menu forms and three battle-triggered forms.');
  }
  return {
    moves: normalizeMoves(input.moves),
    forms: forms.map((form) => {
      const result = normalizeForm(form);
      if (form?.portrait?.data) {
        readPng(form.portrait.data);
        result.portrait = { data: form.portrait.data, name: typeof form.portrait.name === 'string' ? form.portrait.name : 'form.png' };
      }
      return result;
    }),
    battleForms: battleForms.map((form) => ({
      ...normalizeForm(form),
      trigger: {
        kind: typeof form?.trigger?.kind === 'string' ? form.trigger.kind : '',
        value: typeof form?.trigger?.value === 'number' ? form.trigger.value : null,
      },
    })),
  };
}

const allMoves = (project) => [
  ...Object.values(project.moves ?? {}),
  ...[...(project.forms ?? []), ...(project.battleForms ?? [])].flatMap((form) => Object.values(form.moves)),
];
export const hasGuidedMoves = (project) => allMoves(project).length > 0;
export const needsPulse = (project) => allMoves(project).some((move) => ['shot','blast'].includes(move.effect));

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
  const battleForms = project.battleForms ?? [];
  if (forms.length > maxForms) errors.push('Menu forms · Use at most five forms.');
  if (battleForms.length > maxBattleForms) errors.push('Battle-triggered forms · Use at most three forms.');
  if (!source || (!hasGuidedMoves(project) && !forms.length && !battleForms.length)) return { errors, warnings, files };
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
      if (!Object.hasOwn(moveEffects, move.effect)) errors.push(title + ' · Choose an attack.');
      if (move.step && !['advance', 'retreat'].includes(move.step)) errors.push(title + ' · Choose a movement.');
      if (move.restore != null && (!Number.isInteger(move.restore) || move.restore < 0 || move.restore > 9999)) {
        errors.push(title + ' · Use 0 to 9999 bonus HP.');
      }
      if (move.element && !elements.includes(move.element)) errors.push(title + ' · Choose an attack element.');
      if (!Number.isInteger(move.power) || move.power < 1 || move.power > 9999) {
        errors.push(title + ' · Set damage or recovery to a whole number from 1 to 9999.');
      }
    }
  }

  checkMoves(project.moves, states);
  function checkForm(form, prefix, filename, battleTriggered = false) {
    const title = prefix + (form.name.trim() ? ' · ' + form.name.trim() : '');
    if (battleTriggered) {
      const trigger = form.trigger;
      if (!Object.hasOwn(battleFormTriggers, trigger?.kind)) {
        errors.push(title + ' · Choose a battle trigger.');
      } else {
        const options = battleFormTriggers[trigger.kind];
        if (options.unit && (!Number.isInteger(trigger.value) || trigger.value < options.min || trigger.value > options.max)) {
          errors.push(title + ' · Set ' + options.unit + ' to a whole number from ' + options.min + ' to ' + options.max + '.');
        }
      }
    }
    if (form.element && !elements.includes(form.element)) errors.push(title + ' · Choose a form element.');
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
    files[filename] = animation;
  }

  for (const [index, form] of forms.entries()) checkForm(form, 'Menu form ' + (index + 1), formAnimationName(index));
  for (const [index, form] of battleForms.entries()) checkForm(form, 'Battle form ' + (index + 1), battleFormAnimationName(index), true);
  return { errors, warnings, files };
}
