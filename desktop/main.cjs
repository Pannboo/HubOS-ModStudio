const { app, BrowserWindow, dialog, ipcMain, shell, session } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { checkGame, gameName, launch } = require('./session.cjs');

app.setName('HubOS Mod Studio');
app.setAppUserModelId('dev.hubos.modstudio');
const page = path.join(__dirname, 'index.html');
const settings = path.join(app.getPath('userData'), 'game.json');
let win, exe, running, starting, quitting;
let message = '';
const status = () => ({ exe, gameName, running: Boolean(running), starting: Boolean(starting), message });
function notify() {
  if (win && !win.isDestroyed()) win.webContents.send('studio:changed', status());
}

async function choose() {
  if (running) throw new Error('Stop your current test first.');
  const result = await dialog.showOpenDialog(win, {
    title: 'Choose ' + gameName + ' from the extracted HubOS game folder',
    properties: ['openFile'], defaultPath: exe,
    filters: process.platform === 'win32' ? [{ name: 'HubOS', extensions: ['exe'] }] : [],
  });
  if (result.canceled) return false;
  const selected = result.filePaths[0];
  if (!await checkGame(selected)) throw new Error('Choose ' + gameName + ' beside the game’s resources folder. Extract the game ZIP first.');
  await fs.writeFile(settings, JSON.stringify({ exe: selected }));
  exe = selected;
  message = '';
  notify();
  return true;
}

function handle(name, callback) {
  ipcMain.handle('studio:' + name, (event, ...args) => {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame ||
        event.senderFrame.url !== pathToFileURL(page).href) throw new Error('Unexpected window.');
    return callback(...args);
  });
}

app.whenReady().then(async () => {
  try {
    const saved = JSON.parse(await fs.readFile(settings, 'utf8'));
    if (await checkGame(saved.exe)) exe = saved.exe;
  } catch { /* First run or the game has moved. */ }
  win = new BrowserWindow({
    width: 1440, height: 960, minWidth: 860, minHeight: 640, backgroundColor: '#101827',
    title: 'HubOS Mod Studio', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  win.removeMenu();
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (['https://docs.hubos.dev/client/getting-started', 'https://github.com/Hub-OS/Hub-OS/releases/latest'].includes(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, respond) => respond(false));
  session.defaultSession.on('will-download', (_event, item) => {
    item.setSaveDialogOptions({ title: 'Save Studio file', defaultPath: path.basename(item.getFilename()) });
  });
  win.webContents.on('will-prevent-unload', event => {
    const answer = dialog.showMessageBoxSync(win, {
      type: 'question', buttons: ['Keep editing', 'Discard and close'], defaultId: 0, cancelId: 0,
      message: 'Close without saving your latest changes?',
    });
    if (answer === 1) event.preventDefault();
  });
  handle('status', status);
  handle('choose', async () => {
    if (!starting) await choose();
    return status();
  });
  handle('start', async packages => {
    if (running || starting) throw new Error('A test is already running.');
    message = '';
    starting = (async () => {
      if (!await checkGame(exe) && !await choose()) return;
      running = await launch(exe, packages, result => {
        running = undefined;
        message = result;
        notify();
      });
    })();
    notify();
    try { await starting; } finally { starting = undefined; notify(); }
    return status();
  });
  handle('stop', async () => {
    await running?.stop();
    return status();
  });
  await win.loadFile(page);
});

app.on('window-all-closed', async () => {
  if (quitting) return;
  quitting = true;
  try { await starting; } catch { /* Launch failed. */ }
  await running?.stop();
  app.quit();
});
