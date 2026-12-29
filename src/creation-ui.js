import { element } from './ui.js';

export function field(title, control) {
  const wrapper = element('label', undefined, 'field');
  control.setAttribute('aria-label', title);
  wrapper.append(element('span', title, 'field-name'), control);
  return wrapper;
}

export function select(items, current) {
  const control = element('select');
  for (const item of items) {
    const [value, text] = Array.isArray(item) ? item : [item, item];
    const option = element('option', text);
    option.value = value;
    control.append(option);
  }
  control.value = current;
  return control;
}

export function input(type, value, props = {}) {
  // Set the limits first. A slider clamps its value to them straight away.
  return Object.assign(element('input'), { type }, props, { value });
}

export function group(...children) {
  const grid = element('div', undefined, 'field-grid');
  grid.append(...children);
  return grid;
}

export function modal(title) {
  const dialog = element('dialog', undefined, 'creator-dialog');
  dialog.setAttribute('aria-label', title);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
