import { acceptedImages, loadRaster } from './image-import.js';
import { gridCells } from './sheet-grid.js';
import { button, element } from './ui.js';

export function openSheetPicker({ label, minFrames, frame, commit }) {
  let source;
  let selection;
  const dialog = element('dialog', undefined, 'sprite-workshop sheet-picker');
  dialog.setAttribute('aria-labelledby', 'sheet-title');
  const title = element('h2', 'Import a grid sprite sheet');
  title.id = 'sheet-title';
  const explanation = element('p', 'Choose a sheet with equal-size cells. The importer counts cells left to right, then down to the next row.', 'muted');
  const file = element('input');
  file.hidden = true;
  file.type = 'file';
  file.accept = acceptedImages;
  file.setAttribute('aria-label', 'Sprite sheet image');
  const status = element('p');
  status.setAttribute('role', 'status');
  const canvas = element('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Sprite sheet with selected cells highlighted');
  canvas.hidden = true;
  const stage = element('div', undefined, 'workshop-surface');
  stage.hidden = true;
  stage.append(canvas);
  const frameHelp = element('p', 'Destination · ' + label + '. The selected cells will replace the frames in this state.', 'muted');
  if (minFrames > 1) frameHelp.textContent += ' This state needs at least ' + minFrames + ' frames.';
  const settings = element('div', undefined, 'field-grid');
  const controls = {};

  for (const [key, name, initial, min] of [
    ['cellWidth', 'Frame width', frame.w, 1], ['cellHeight', 'Frame height', frame.h, 1],
    ['left', 'Left margin', 0, 0], ['top', 'Top margin', 0, 0],
    ['gapX', 'Gap between columns', 0, 0], ['gapY', 'Gap between rows', 0, 0],
    ['start', 'First cell (1-based)', 1, 1], ['count', 'Number of frames', minFrames, minFrames],
  ]) {
    const input = element('input');
    input.type = 'number';
    input.min = min;
    input.value = initial;
    input.setAttribute('aria-label', name);
    input.addEventListener('input', refresh);
    controls[key] = input;
    const field = element('label', undefined, 'field');
    field.append(element('span', name, 'field-name'), input);
    settings.append(field);
  }
  const body = element('div', undefined, 'sheet-layout');
  body.append(settings, stage);
  const footer = element('div', undefined, 'button-row');
  const importButton = button('Use selected frames', () => {
    if (!selection) return;
    try {
      const pixels = source.getContext('2d');
      commit(selection.cells.map(({ x, y, w, h }) => ({ w, h, pixels: pixels.getImageData(x, y, w, h).data })));
      dialog.close();
    } catch (error) {
      message(error.message, true);
    }
  }, 'primary');

  function message(text, invalid = false) {
    status.textContent = text;
    status.classList.toggle('check-error', invalid);
  }

  function refresh() {
    importButton.disabled = true;
    selection = undefined;
    if (!source) return;
    const downscale = Math.min(1, 620 / Math.max(source.width, source.height));
    canvas.width = Math.max(1, Math.round(source.width * downscale));
    canvas.height = Math.max(1, Math.round(source.height * downscale));
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = false;
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const config = Object.fromEntries(Object.entries(controls).map(([key, input]) => [key, input.valueAsNumber]));
    try {
      if (config.count < minFrames) throw new Error('Choose at least ' + minFrames + ' frames for this state.');
      selection = gridCells(source.width, source.height, config);
      context.strokeStyle = '#86f0ff';
      context.fillStyle = '#69ecf528';
      const dx = canvas.width / source.width;
      const dy = canvas.height / source.height;
      for (const { x, y, w, h } of selection.cells) {
        context.fillRect(x * dx, y * dy, w * dx, h * dy);
        context.strokeRect(x * dx, y * dy, w * dx, h * dy);
      }
      message(selection.columns + ' columns × ' + selection.rows + ' rows · ' + selection.cells.length + ' selected');
      importButton.disabled = false;
    } catch (error) {
      message(error.message, true);
    }
  }

  file.addEventListener('change', async () => {
    const upload = file.files[0];
    file.value = '';
    if (!upload) return;
    try {
      source = (await loadRaster(upload)).canvas;
      stage.hidden = false;
      canvas.hidden = false;
      if (+controls.cellWidth.value > source.width) controls.cellWidth.value = source.width;
      if (+controls.cellHeight.value > source.height) controls.cellHeight.value = source.height;
      refresh();
    } catch (error) {
      message(error.message, true);
    }
  });
  footer.append(button('Cancel', () => dialog.close()), importButton);
  dialog.append(title, explanation, frameHelp, button('Choose sheet image', () => file.click()), file, body, status, footer);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  refresh();
  dialog.showModal();
}
