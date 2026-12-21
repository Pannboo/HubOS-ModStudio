import { encodeExtraFile, extraFileTypes, maxExtraFileBytes, packageFileBytes, readPackageText } from './package-files.js';
import { inspectPackageFiles, pngPrefix } from './project.js';
import { decodeImage, download } from './starter.js';
import { button, element } from './ui.js';

export function packageFilesEditor(project, changed) {
  const resources = project.kind === 'resource';
  const prefix = resources ? 'resources/' : 'custom/';
  const panel = element('details', undefined, 'package-files');
  const list = element('div', undefined, 'move-section');
  const status = element('p', undefined, 'muted');
  status.setAttribute('role', 'status');
  const fileInput = element('input');
  fileInput.type = 'file';
  fileInput.accept = resources ? '.png,.animation,.ogg' : extraFileTypes;
  fileInput.hidden = true;
  fileInput.setAttribute('aria-label', 'Additional package file');
  const path = element('input');
  path.type = 'text';
  path.maxLength = 120;
  path.placeholder = resources ? 'music/main_menu.ogg' : 'effects/impact.png';
  const field = element('label', undefined, 'field');
  field.append(element('span', 'Path inside ' + prefix, 'field-name'), path);
  const upload = element('div', undefined, 'move-section');
  upload.hidden = true;
  let selected;

  function say(text, error = false) {
    status.textContent = text;
    status.classList.toggle('check-error', error);
  }

  const add = button('Add to package', async () => {
    if (!selected) return;
    add.disabled = true;
    const file = selected;
    try {
      if (file.size > maxExtraFileBytes) throw new Error('Choose a file up to 4 MiB.');
      const destination = path.value.trim();
      const replaced = project.packageFiles.findIndex((entry) => entry.path === destination);
      if (replaced >= 0 && !confirm('Replace ' + prefix + destination + '?')) return;
      const data = encodeExtraFile(new Uint8Array(await file.arrayBuffer()));
      const entries = [...project.packageFiles];
      if (replaced >= 0) entries.splice(replaced, 1);
      entries.push({ path: destination, data });
      inspectPackageFiles(entries);
      if (destination.endsWith('.png')) await decodeImage(pngPrefix + data);
      if (!panel.isConnected || file !== selected) return;
      project.packageFiles = entries;
      changed();
      upload.hidden = true;
      selected = undefined;
      refresh();
      say('Added ' + prefix + destination + '.');
      choose.focus();
    } catch (error) {
      say(error.message, true);
    } finally {
      add.disabled = false;
    }
  }, 'primary');
  upload.append(field, add);

  const choose = button('Choose additional file', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    selected = fileInput.files[0];
    fileInput.value = '';
    if (!selected) return;
    path.value = selected.name.replace(/\.[^.]+$/, (extension) => extension.toLowerCase());
    upload.hidden = false;
    say('Selected ' + selected.name + '.');
    path.focus();
  });

  function refresh() {
    list.replaceChildren();
    if (!project.packageFiles.length) {
      list.append(element('p', 'No additional files.', 'muted'));
      return;
    }
    for (const entry of project.packageFiles) {
      const fullPath = prefix + entry.path;
      const row = element('div', undefined, 'package-file');
      const controls = element('div', undefined, 'button-row');
      row.append(element('code', fullPath), controls);
      if (/\.(lua|animation)$/.test(entry.path)) {
        const editor = element('details');
        const source = element('textarea', undefined, 'code');
        source.rows = 8;
        source.spellcheck = false;
        source.setAttribute('aria-label', 'Source for ' + fullPath);
        function openEditor() {
          if (editor.open && !source.dataset.loaded) {
            source.value = readPackageText(packageFileBytes(entry.data));
            source.dataset.loaded = 'true';
          }
        }
        source.addEventListener('input', () => {
          const bytes = new TextEncoder().encode(source.value);
          if (bytes.length > maxExtraFileBytes) {
            source.value = readPackageText(packageFileBytes(entry.data));
            say(fullPath + ' can use up to 4 MiB.', true);
            return;
          }
          const data = encodeExtraFile(bytes);
          try {
            inspectPackageFiles(project.packageFiles.map((file) => file === entry ? { ...entry, data } : file));
            entry.data = data;
            changed();
            say('');
          } catch (error) {
            source.value = readPackageText(packageFileBytes(entry.data));
            say(error.message, true);
          }
        });
        editor.addEventListener('toggle', openEditor);
        editor.append(element('summary', 'Edit ' + entry.path), source);
        row.append(editor);
      }
      controls.append(
        button('Download', () => download(packageFileBytes(entry.data), entry.path.split('/').at(-1), 'application/octet-stream')),
        button('Remove', () => {
          if (!confirm('Remove ' + fullPath + ' from this project?')) return;
          project.packageFiles = project.packageFiles.filter((file) => file !== entry);
          changed();
          refresh();
          choose.focus();
        }, 'text-button'),
      );
      list.append(row);
    }
  }

  panel.append(element('summary', 'Additional package files'), element('p',
    resources ? 'Replace a HubOS resource using its path under resources/. For example, use music/main_menu.ogg for menu music.' :
    'Package helper Lua, animation, PNG and Ogg files. In entry.lua, use paths such as custom/moves/fire.lua or custom/effects/hit.png. Lua files are checked for syntax on export.', 'muted'),
  list, choose, fileInput, upload, status);
  refresh();
  return panel;
}
