import { centeredBlock } from './augments.js';
import { button, element } from './ui.js';

export function blockGrid(shape, changed, color) {
  const grid = element('div', undefined, 'block-grid');
  grid.dataset.color = color ?? 'white';
  grid.setAttribute('role', changed ? 'group' : 'img');
  grid.setAttribute('aria-label', changed ? 'Draw the block shape' : 'Block shape preview');
  shape.forEach((row, y) => row.forEach((filled, x) => {
    const cell = changed
      ? button(undefined, () => {
        row[x] = 1 - row[x];
        cell.setAttribute('aria-pressed', Boolean(row[x]));
        changed();
      }, 'block-cell')
      : element('span', undefined, 'block-cell');
    if (changed) {
      const anchor = x === 3 && y === 3 ? ', centre' : '';
      cell.setAttribute('aria-label', 'Row ' + (y + 1) + ', column ' + (x + 1) + anchor);
      cell.setAttribute('aria-pressed', Boolean(filled));
    } else if (filled) {
      cell.dataset.filled = 'true';
    }
    if (x === 3 && y === 3) cell.dataset.centre = 'true';
    grid.append(cell);
  }));
  return grid;
}

export function blockShapeEditor(project, changed) {
  const section = element('section', undefined, 'block-shapes');
  const drawing = element('div');
  const chooser = element('div', undefined, 'field');
  const label = element('label', 'Block shape', 'field-name');
  const select = element('select');
  select.id = 'augment-shape';
  label.htmlFor = select.id;
  chooser.append(label, select);
  let index = 0;
  const add = button('Add shape', () => {
    index = project.shapes.push(centeredBlock()) - 1;
    changed();
    render();
    select.focus();
  });
  const remove = button('Remove shape', () => {
    if (!confirm('Remove this block shape?')) return;
    project.shapes.splice(index, 1);
    index = Math.max(0, index - 1);
    changed();
    render();
    (project.shapes.length ? select : add).focus();
  });
  const controls = element('div', undefined, 'button-row');
  controls.append(add, remove);
  section.append(chooser, element('small', 'Click squares to draw the block. The marked centre is where HubOS holds the shape.'), drawing, controls);
  select.addEventListener('change', () => {
    index = Number(select.value);
    render();
  });

  function render() {
    select.replaceChildren(...project.shapes.map((_, i) => {
      const option = element('option', 'Shape ' + (i + 1));
      option.value = i;
      return option;
    }));
    select.value = index;
    const shape = project.shapes[index];
    select.disabled = !shape;
    remove.disabled = !shape;
    drawing.replaceChildren(...(shape ? [blockGrid(shape, changed)] : []));
  }
  render();
  return section;
}
