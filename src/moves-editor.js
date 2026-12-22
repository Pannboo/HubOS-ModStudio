import { elementChoices } from './elements.js';
import { battleStates, parseAnimation } from './animation.js';
import { acceptedImages } from './image-import.js';
import {
  battleFormTriggers, formStates, maxBattleForms, maxForms, moveEffects, newBattleForm, newForm, newMove, triggers,
} from './navi-moves.js';
import { poseLabel } from './sprite-frames.js';
import { button, element } from './ui.js';

function field(title, control, help) {
  control.setAttribute('aria-label', title);
  const wrapper = element('label', undefined, 'field');
  wrapper.append(element('span', title, 'field-name'), control);
  if (help) wrapper.append(element('small', help));
  return wrapper;
}

function input(title, current, onChange, { type = 'text', min, max, multiline, maxLength } = {}) {
  const control = element(multiline ? 'textarea' : 'input');
  if (!multiline) control.type = type;
  if (min !== undefined) control.min = min;
  if (max !== undefined) control.max = max;
  if (maxLength !== undefined) control.maxLength = maxLength;
  control.value = current ?? '';
  control.addEventListener('input', () => onChange(type === 'number' ? control.valueAsNumber || null : control.value));
  return field(title, control);
}

function select(title, choices, current, onChange) {
  const control = element('select');
  for (const [value, name] of choices) {
    const option = element('option', name);
    option.value = value;
    control.append(option);
  }
  if (current && !choices.some(([value]) => value === current)) {
    const missing = element('option', current + ' (missing)');
    missing.value = current;
    control.append(missing);
  }
  control.value = current ?? '';
  control.addEventListener('change', () => onChange(control.value));
  return field(title, control);
}

const stateChoices = (states, empty) => [
  ['', empty], ...Array.from(states.keys(), (key) => [key, poseLabel(key)]),
];

function group(...children) {
  const wrapper = element('div', undefined, 'field-grid');
  wrapper.append(...children);
  return wrapper;
}

export function renderNaviMoves(content, project, artSource, { changed, previewState, goToArtwork, upload, design }) {
  const artwork = artSource ? parseAnimation(artSource).states : new Map();
  content.append(
    element('h2', 'Battle moves'),
    element('p', 'Choose what happens when the player shoots, charges a shot or presses Special. Link each move to a state you drew in the Sprite Workshop.', 'muted'),
    button('Open battle artwork', goToArtwork, 'text-button'),
  );
  if (!artSource) content.append(element('p', 'Add battle artwork to choose and preview animation states.', 'muted'));
  if (project.customLua) content.append(element('p', 'Custom Lua is active. In the Lua tab, switch back to generated Lua or replace your script with the latest generated version to use these settings.', 'muted'));

  function attackEditor(moves, trigger, states, form) {
    const title = triggers[trigger];
    const panel = element('fieldset', undefined, 'move-editor');
    const heading = element('legend', title);
    const fallback = form ? 'Inherit base move' : trigger === 'special' ? 'No special attack' : 'Standard buster';
    const effect = select('Behaviour', [['', fallback], ...Object.entries(moveEffects).map(([key, value]) => [key, value.label])], moves[trigger]?.effect, (value) => {
      if (!value) delete moves[trigger];
      else {
        const move = newMove(value);
        if (!states.has(move.state)) move.state = states.has('CHARACTER_IDLE') ? 'CHARACTER_IDLE' : '';
        if (value !== 'heal' && states.get(move.state)?.length >= 2) move.frame=2;
        if (moves[trigger]) {
          const old = moves[trigger];
          Object.assign(move, { power:old.power, step:old.step, element:old.element, flinch:old.flinch,
            restore:value === 'heal' ? 0 : old.restore });
          if (move.state===old.state) move.frame=old.frame;
        }
        moves[trigger] = move;
      }
      changed();
      renderChoices();
    });
    const settings = element('div', undefined, 'move-settings');
    function chooseBehaviour(key) {
      const control = effect.querySelector('select');
      control.value = key;
      control.dispatchEvent(new Event('change'));
    }

    function renderChoices() {
      settings.replaceChildren();
      const move = moves[trigger];
      if (!move) {
        settings.append(button('Design '+title.toLowerCase(),()=>chooseBehaviour('shot'),'text-button'));
        return;
      }
      const description = moveEffects[move.effect];
      const fields = group(
        select('Animation state', stateChoices(states, 'Choose a state'), move.state, (value) => {
          move.state = value;
          move.frame = 1;
          changed();
          renderChoices();
          settings.querySelector('select')?.focus();
        }),
        input(move.effect === 'heal' ? 'HP restored' : 'Damage', move.power, (value) => { move.power = value; changed(); }, { type: 'number', min: 1, max: 9999 }),
      );
      const frames = states.get(move.state) ?? [];
      fields.append(select('Effect frame', [['', 'Choose a frame'], ...frames.map((_, i) => [String(i + 1), 'Frame ' + (i + 1)])],
        move.frame ? String(move.frame) : '', (value) => { move.frame = Number(value) || null; changed(); }));
      if (move.effect !== 'heal') {
        fields.append(select('Attack element', [['', 'Use active Navi element'], ...elementChoices], move.element, (value) => {
          move.element = value;
          changed();
        }));
        const flinch = element('input');
        flinch.type = 'checkbox';
        flinch.checked = move.flinch;
        flinch.addEventListener('change', () => { move.flinch = flinch.checked; changed(); });
        const label = element('label', undefined, 'checkbox');
        label.append(flinch, element('span', 'Make targets flinch'));
        fields.append(label);
      }
      fields.append(select('After the move', [['', 'Stay here'], ['advance', 'Slide forward'], ['retreat', 'Slide back']],
        move.step, value => { move.step = value; changed(); }));
      if (move.effect !== 'heal') fields.append(input('Bonus HP on use', move.restore ?? 0,
        value => { move.restore = value ?? 0; changed(); }, {type:'number',min:0,max:9999}));
      const pattern = element('div', undefined, 'attack-pattern');
      for (const [key, info] of Object.entries(moveEffects)) {
        const pick = button(info.label, () => chooseBehaviour(key));
        pick.setAttribute('aria-pressed', String(key === move.effect));
        const grid = element('span');
        for (let cell=0;cell<15;cell++) {
          const tile = element('i');
          if (cell===5) tile.className = 'self';
          if ({shot:[6,7,8],blast:[3,7,8,9,13],strike:[6],wide:[1,6,11],heal:[5]}[key].includes(cell)) tile.className='target';
          grid.append(tile);
        }
        pick.prepend(grid);
        pattern.append(pick);
      }
      settings.append(pattern, element('small', description.help + ' Movement only happens when the destination is open.'), fields);
      if (frames.length) settings.append(button('Preview this animation', () => previewState(form?.states[move.state] ?? move.state), 'text-button'));
    }
    renderChoices();
    panel.append(heading, effect, settings);
    return panel;
  }

  const base = element('div', undefined, 'move-section');
  for (const trigger of Object.keys(triggers)) base.append(attackEditor(project.moves, trigger, artwork));
  content.append(base, element('h2', 'Transformations', 'section-heading'),
    element('p', 'Build up to eight forms on one Navi. Give each a transformed idle pose, then add other poses or override its attacks.', 'muted'));

  function formGroup(entries, battleTriggered) {
    const max = battleTriggered ? maxBattleForms : maxForms;
    const description = battleTriggered
      ? 'Set an HP threshold, time in battle, or a Special button trigger. Each form can activate once per battle and replaces the current form. Ready forms activate in list order when the Navi is free, at least one second apart.'
      : 'Players choose these forms from HubOS’s Form Select menu. Each form can have different poses and attacks.';
    const section = element('section', undefined, 'move-section');
    const cards = element('div', undefined, 'move-section');
    const count = element('small');
    const add = button(battleTriggered ? 'Add battle-triggered form' : 'Add menu form', () => {
      if (entries.length >= max) return;
      const trigger = Object.keys(battleFormTriggers).find((key) => !entries.some((form) => form.trigger?.kind === key)) ?? 'health';
      entries.push(battleTriggered ? newBattleForm(trigger) : newForm());
      changed();
      renderForms(entries.length - 1);
      cards.lastElementChild?.querySelector('input')?.focus();
    }, 'primary');
    section.append(element('h3', battleTriggered ? 'Battle-triggered forms' : 'Menu forms'),
      element('p', description, 'muted'), count, cards, add);
    renderForms();
    return section;

    function renderForms(openIndex = -1) {
      cards.replaceChildren(...entries.map((form, index) => renderForm(form, index, openIndex)));
      add.disabled = entries.length >= max;
      count.textContent = entries.length + ' of ' + max + ' slots used';
    }

    function renderForm(form, index, openIndex) {
      const card = element('details', undefined, 'form-editor');
      card.open = openIndex === index;
      const heading = element('summary', form.name.trim() || 'Transformation ' + (index + 1));
      const body = element('div', undefined, 'move-section');
      const identity = group(
        input('Form name', form.name, (value) => {
          form.name = value;
          heading.textContent = value.trim() || 'Transformation ' + (index + 1);
          changed();
        }, { maxLength: 40 }),
        input('Description (optional)', form.description, (value) => { form.description = value; changed(); }, { maxLength: 180 }),
      );
      body.append(identity, select('Form element', [['', 'Use base element'], ...elementChoices], form.element, (value) => {
        form.element = value;
        changed();
      }));
      if (battleTriggered) {
        const triggerFields = element('div', undefined, 'move-settings');
        const choices = Object.entries(battleFormTriggers).map(([key, config]) => [key, config.label]);
        const selector = select('Battle trigger', [['', 'Choose a trigger'], ...choices], form.trigger.kind, (kind) => {
          form.trigger.kind = kind;
          form.trigger.value = battleFormTriggers[kind]?.initial ?? null;
          changed();
          renderTriggerDetails();
        });
        function renderTriggerDetails() {
          triggerFields.replaceChildren();
          const config = Object.hasOwn(battleFormTriggers, form.trigger.kind) ? battleFormTriggers[form.trigger.kind] : undefined;
          if (!config) return;
          if (config.unit) triggerFields.append(input(config.unit, form.trigger.value, (value) => {
            form.trigger.value = value;
            changed();
          }, { type: 'number', min: config.min, max: config.max }));
          triggerFields.append(element('small', config.help));
        }
        renderTriggerDetails();
        body.append(selector, triggerFields);
      } else {
        const art = element('div', undefined, 'form-editor-portrait');
        const file = element('input');
        file.hidden = true;
        file.type = 'file';
        file.accept = acceptedImages;
        file.setAttribute('aria-label', 'Transformation portrait image');
        const portraitContainer = element('div', undefined, 'button-row');
        const image = element('img');
        image.alt = 'Transformation portrait';

        function updatePortrait() {
          portraitContainer.replaceChildren(button(form.portrait ? 'Replace portrait image' : 'Import portrait image', () => file.click()), file);
          image.hidden = !form.portrait;
          if (form.portrait) {
            image.src = form.portrait.data;
            portraitContainer.append(button('Use generated portrait', () => {
              delete form.portrait;
              updatePortrait();
              changed();
            }, 'text-button'));
          }
        }
        file.addEventListener('change', async () => {
          const selected = file.files[0];
          file.value = '';
          if (!selected) return;
          const portrait = await upload(selected);
          if (!portrait || !card.isConnected) return;
          form.portrait = portrait;
          updatePortrait();
          changed();
        });
        updatePortrait();
        art.append(image, portraitContainer, element('small', 'Portraits fit the 72 × 16 Form Select row. With no image, the studio uses the transformed idle pose and form name.'));
        body.append(art);
      }
      const formAttacks = element('details');
      const optional = element('details');
      const overrides = element('div', undefined, 'move-section');
      const overrideNames = ['CHARACTER_HIT', 'CHARACTER_MOVE', 'CHARACTER_SHOOT', 'BUSTER', 'CHARACTER_SWING_HAND', 'CHARACTER_SWING_HILT', 'CHARACTER_THROW', 'BLADE', 'SHIELD'];
      const setPose = (destination, value) => {
        if (value) form.states[destination] = value;
        else delete form.states[destination];
        changed();
        renderAttacks();
      };
      const mainPose = select('Transformed idle pose', stateChoices(artwork, 'Choose a state'), form.states.CHARACTER_IDLE,
        (value) => setPose('CHARACTER_IDLE', value));
      optional.append(element('summary', 'More transformed poses'),
        element('p', 'Each pose inherits the base art until you choose a replacement. Move and Shoot need four frames. Shoot and Buster also need their weapon attachment points.', 'muted'),
        group(...overrideNames.map((destination) => select(poseLabel(destination), stateChoices(artwork, 'Use base pose'), form.states[destination],
          (value) => setPose(destination, value)))));
      function renderAttacks() {
        const mapped = formStates(artwork, form);
        overrides.replaceChildren(...Object.keys(triggers).map((trigger) => attackEditor(form.moves, trigger, mapped, form)));
      }
      renderAttacks();
      formAttacks.append(element('summary', 'Override attacks in this form'), overrides);
      body.append(button('Design transformation',()=>design(form),'primary'),mainPose, button('Preview transformed idle', () => {
        if (artwork.has(form.states.CHARACTER_IDLE)) previewState(form.states.CHARACTER_IDLE);
      }, 'text-button'), optional, formAttacks, button('Remove transformation', () => {
        if (!confirm('Remove this transformation from the project? Its sprite states stay in the artwork.')) return;
        entries.splice(index, 1);
        changed();
        renderForms();
        add.focus();
      }, 'text-button'));
      card.append(heading, body);
      return card;
    }
  }
  content.append(formGroup(project.forms, false), formGroup(project.battleForms, true));
}
