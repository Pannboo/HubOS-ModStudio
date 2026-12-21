const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

const gameName = process.platform === 'win32' ? 'hub_os.exe' : 'hub_os';
const folders = new Set(['players', 'cards', 'augments', 'encounters', 'statuses', 'tile_states', 'resources', 'libraries']);
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

async function checkGame(exe) {
  if (!exe || !path.isAbsolute(exe) || path.basename(exe).toLowerCase() !== gameName) return false;
  try {
    const file = await fs.stat(exe);
    const assets = await fs.stat(path.join(path.dirname(exe), 'resources', 'scenes'));
    return file.isFile() && assets.isDirectory();
  } catch {
    return false;
  }
}

// The renderer can send mod bytes only. The native dialog owns the executable
// choice and the main process owns all destinations and command arguments.
async function stageMods(root, packages) {
  if (!Array.isArray(packages) || packages.length < 1 || packages.length > 40) throw new Error('Invalid test package count.');
  let total = 0;
  const paths = new Set();
  for (const { folder, id, files } of packages) {
    if (!folders.has(folder) || typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]*(\.[a-z0-9][a-z0-9_-]*)*$/i.test(id) ||
        id.length > 100 || reserved.test(id) || !Object.hasOwn(files, 'package.toml')) throw new Error('Invalid package folder.');
    for (const [file, bytes] of Object.entries(files)) {
      const parts = file.split('/');
      if (file.length > 140 || !/\.(toml|lua|animation|png|ogg)$/.test(file) ||
          parts.some(part => !/^[\w](?:[\w.-]*[\w-])?$/.test(part) || reserved.test(part))) throw new Error('Invalid mod file path.');
      const target = path.join(root, 'mods', folder, id, ...parts);
      if (paths.has(target.toLowerCase())) throw new Error('Two test files use the same name.');
      paths.add(target.toLowerCase());
      if (!(bytes instanceof Uint8Array) || paths.size > 1500 || (total += bytes.byteLength) > 160 * 1024 ** 2) {
        throw new Error('Reduce the amount of artwork or linked mods in the test.');
      }
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, bytes, { flag: 'wx' });
    }
  }
}

async function launch(exe, packages, onExit) {
  if (!await checkGame(exe)) throw new Error('Select ' + gameName + ' from an extracted HubOS folder with its resources.');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hubos-studio-'));
  const cleanup = () => fs.rm(root, { recursive: true, force: true, maxRetries: 4 });
  let child;
  let log = '';
  try {
    const data = path.join(root, 'data');
    await stageMods(data, packages);
    await fs.copyFile(path.join(__dirname, 'practice.ini'), path.join(data, 'config.ini'));
    // HubOS resolves resources and log.txt relative to the working directory.
    await fs.cp(path.join(path.dirname(exe), 'resources'), path.join(root, 'resources'), { recursive: true });
    child = spawn(exe, ['--data-folder', data], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: false });
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', text => { log = (log + text).slice(-16000); });
    }
    await once(child, 'spawn');
  } catch (error) {
    await cleanup();
    throw error;
  }
  let stopped = false;
  const closed = new Promise(resolve => child.once('close', async code => {
    const errors = log.replace(/\x1b\[[0-9;]*m/g, '').split('\n')
      .filter(line => /ERROR|panicked|entry\.lua:\d+/i.test(line));
    let message = stopped ? 'Test stopped.' : code === 0 ? 'Test finished.' : 'HubOS closed unexpectedly. Check your game version and package settings.';
    if (errors.length) message += ' ' + errors.slice(-3).join(' ').slice(0, 600);
    try { await cleanup(); } catch { message += ' A temporary game folder could not be removed.'; }
    onExit(message);
    resolve();
  }));
  return {
    async stop() {
      if (!stopped && child.exitCode === null && !child.signalCode) {
        stopped = true;
        child.kill();
        const timer = setTimeout(() => {
          if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
        }, 3500);
        timer.unref();
      }
      await closed;
    },
  };
}

module.exports = { checkGame, gameName, launch, stageMods };
