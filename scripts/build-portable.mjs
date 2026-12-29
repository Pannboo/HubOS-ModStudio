import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { build } from 'vite';
import { strToU8, zipSync } from 'fflate';

// Build in memory, including Wasmoon's compiler. A file:// tab must not fetch other modules.
const { output } = await build({ build: { write: false, assetsInlineLimit: 1024 * 1024 } });
const entries = new Map(output.map(file => [file.fileName, file]));
if (entries.size !== 3) throw new Error('Expected one HTML page, one script and one stylesheet.');
const script = output.find(item => item.type === 'chunk' && item.isEntry);
const css = output.find(item => item.fileName.endsWith('.css'));
const page = entries.get('index.html').source;
if (!script || !css || !page.includes('/' + script.fileName) || !page.includes('/' + css.fileName) ||
    /<\/script/i.test(script.code) || /<\/style/i.test(css.source)) throw new Error('Unexpected asset layout.');
const html = page
  .replace(/<script type="module" crossorigin src="[^"]+"><\/script>/, () => '<script type="module">' + script.code + '</script>')
  .replace(/<link rel="stylesheet" crossorigin href="[^"]+">/, () => '<style>' + css.source + '</style>')
  .replace('class="brand" href="./"', 'class="brand" href=""');
if (!html.includes('<style>') || !html.includes('<script type="module">')) throw new Error('Failed to inline the Studio.');

const name = 'HubOS Mod Studio.html';
const bundle = {
  [name]: strToU8(html),
  'Start Here.txt': strToU8(`HubOS Mod Studio

1. Extract this folder. Open HubOS Mod Studio.html in Chrome or Chromium. You can stay offline.
2. Click Animate a drawing. Use a full-body image or the built-in character.
3. Adjust joint guides, equipment, powers and forms. Try Practice battle.
4. Click Create animated Navi and follow the tutorial. Import mod ZIP also opens Kestrel or Ruby Pixel.
5. Use Artwork to draw or choose Smart Sprite Sheet Importer to import a battle sheet.
   Check the moves, then click Import into Workshop, Apply artwork and Save project.
   For walking, go to Artwork > Overworld sprite sheet. Choose Overworld wizard to build
   eight views, or Walking test map to try your current art. Move with WASD or the pad.
   Use Moves & forms to change powers.
6. In Review & export, download the editable project as a backup. Use Open project file to edit it on another computer.
7. Install into HubOS, or download the mod ZIP and follow Install from the ZIP. Restart HubOS to see your work.

The mod ZIP is for the game. Keep the editable project for your layers and settings.
The Lumen Kestrel example is under Starter projects. More instructions are in Source/README.md.
`),
  'Licenses/HubOS-Mod-Studio.txt': await readFile('LICENSE'),
  'Licenses/smol-toml.txt': await readFile('node_modules/smol-toml/LICENSE'),
  'Licenses/fflate.txt': await readFile('node_modules/fflate/LICENSE'),
  'Licenses/Wasmoon.txt': await readFile('node_modules/wasmoon/LICENSE'),
  'Licenses/Vite.md': await readFile('node_modules/vite/LICENSE.md'),
};
const files = ['README.md', 'LICENSE', 'index.html', 'package.json', 'package-lock.json',
  'scripts/build-portable.mjs', 'scripts/build-desktop.py',
  'desktop/main.cjs', 'desktop/preload.cjs', 'desktop/session.cjs', 'desktop/practice.ini', 'examples/lumen-kestrel.hubos.json'];
for (const dir of ['src', 'test']) {
  for (const file of (await readdir(dir)).sort()) {
    if (/^[\w-]+(?:\.test)?\.(js|css)$/.test(file)) files.push(dir + '/' + file);
  }
}
for (const file of files) bundle['Source/' + file] = await readFile(file);
await mkdir('dist', { recursive: true });
await writeFile('dist/' + name, html);
await writeFile('dist/HubOS-Mod-Studio-Portable.zip', zipSync(bundle));
console.log('Wrote offline HTML and portable ZIP in dist/');
