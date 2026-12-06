import { battleStates, parseAnimation } from './animation.js';
import { acceptedImages } from './image-import.js';
import { formStates, maxForms, moveEffects, newForm, newMove, triggers } from './navi-moves.js';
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

export function renderNaviMoves(content, project, artSource, { changed, previewState, goToArtwork, upload }) {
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
        moves[trigger] = move;
      }
      changed();
      renderChoices();
    });
    const settings = element('div', undefined, 'move-settings');

    function renderChoices() {
      settings.replaceChildren();
      const move = moves[trigger];
      if (!move) return;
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
        const flinch = element('input');
        flinch.type = 'checkbox';
        flinch.checked = move.flinch;
        flinch.addEventListener('change', () => { move.flinch = flinch.checked; changed(); });
        const label = element('label', undefined, 'checkbox');
        label.append(flinch, element('span', 'Make targets flinch'));
        fields.append(label);
      }
      settings.append(element('small', description.help), fields);
      if (frames.length) settings.append(button('Preview this animation', () => previewState(form?.states[move.state] ?? move.state), 'text-button'));
    }
    renderChoices();
    panel.append(heading, effect, settings);
    return panel;
  }

  const base = element('div', undefined, 'move-section');
  for (const trigger of Object.keys(triggers)) base.append(attackEditor(project.moves, trigger, artwork));
  content.append(base, element('h2', 'Transformations', 'section-heading'),
    element('p', 'Players choose a form from HubOS’s form list during Card Select. Give it a transformed idle pose, then add other poses or override its attacks.', 'muted'));

  const forms = element('div', undefined, 'move-section');
  const add = button('Add transformation', () => {
    project.forms.push(newForm());
    changed();
    renderForms(project.forms.length - 1);
    forms.lastElementChild?.querySelector('input')?.focus();
  }, 'primary');

  function renderForms(openIndex = -1) {
    forms.replaceChildren();
    add.disabled = project.forms.length >= maxForms;
    add.textContent = add.disabled ? 'Maximum of ' + maxForms + ' transformations reached' : 'Add transformation';
    project.forms.forEach((form, index) => {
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
      body.append(identity, art);
      const formAttacks = element('details');
      const optional = element('details');
      const overrides = element('div', undefined, 'move-section');
      const overrideNames = ['CHARACTER_HIT', 'CHARACTER_MOVE', 'CHARACTER_SHOOT', 'BUSTER', 'CHARACTER_SWING_HAND', 'CHARACTER_SWING_HILT', 'CHARACTER_THROW'];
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
      body.append(mainPose, button('Preview transformed idle', () => {
        if (artwork.has(form.states.CHARACTER_IDLE)) previewState(form.states.CHARACTER_IDLE);
      }, 'text-button'), optional, formAttacks, button('Remove transformation', () => {
        if (!confirm('Remove this transformation from the project? Its sprite states stay in the artwork.')) return;
        project.forms.splice(index, 1);
        changed();
        renderForms();
        add.focus();
      }, 'text-button'));
      card.append(heading, body);
      forms.append(card);
    });
  }
  renderForms();
  content.append(forms, add);
}
