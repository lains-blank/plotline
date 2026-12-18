// Plotline — Electron main process
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { buildMenuTemplate } = require('./menu.cjs');
const { fileFromArgv } = require('./args.cjs');
const { createDispatcher } = require('./dispatch.cjs');
const { wantsFrame } = require('./frame.cjs');

const isDev = !!process.env.VITE_DEV_SERVER_URL;
let win = null;
// menu commands and opened files go through here: held until the page loads, and on macOS
// (where closing the window keeps the app running) a new window is opened for them
const dispatcher = createDispatcher(() => {
  if (app.isReady() && !dispatcher.window()) createWindow();
});

function showWindow() {
  const w = dispatcher.window();
  if (!w) return;
  if (w.isMinimized()) w.restore();
  w.focus();
}

async function openPath(p) {
  let payload;
  try {
    payload = { path: p, content: await fs.readFile(p, 'utf8') };
  } catch (e) {
    payload = { path: p, error: String(e.message || e) };
  }
  dispatcher.send('open-file', payload);
  showWindow();
}

// One window: launching Plotline again with a file opens it in the running instance
const isPrimary = !!process.env.PLOTLINE_SMOKE || app.requestSingleInstanceLock();
if (!isPrimary) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv, cwd) => {
    const f = fileFromArgv(argv, cwd, app.isPackaged);
    if (f) openPath(f);
    else if (dispatcher.window()) showWindow();
    else if (app.isReady()) createWindow();
  });
}
// macOS: files opened from Finder
app.on('open-file', (e, p) => {
  e.preventDefault();
  openPath(p);
});

function send(cmd) {
  dispatcher.send('menu', cmd);
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildMenuTemplate(process.platform, isDev, send)));
}

const FILTERS = [
  { name: 'Plotline Graph', extensions: ['plotline', 'json'] },
  { name: 'All Files', extensions: ['*'] },
];

ipcMain.handle('file:open', async () => {
  const r = await dialog.showOpenDialog(win, { filters: FILTERS, properties: ['openFile'] });
  if (r.canceled || !r.filePaths.length) return null;
  const p = r.filePaths[0];
  return { path: p, content: await fs.readFile(p, 'utf8') };
});

ipcMain.handle('file:save', async (_e, { path: p, content, saveAs }) => {
  let target = p;
  if (!target || saveAs) {
    const r = await dialog.showSaveDialog(win, { filters: FILTERS, defaultPath: target || 'graph.plotline' });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  await fs.writeFile(target, content, 'utf8');
  return target;
});

ipcMain.handle('file:savePng', async (_e, { dataUrl }) => {
  const r = await dialog.showSaveDialog(win, {
    filters: [{ name: 'PNG Image', extensions: ['png'] }],
    defaultPath: 'graph.png',
  });
  if (r.canceled || !r.filePath) return null;
  const b64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  await fs.writeFile(r.filePath, Buffer.from(b64, 'base64'));
  return r.filePath;
});

ipcMain.on('title', (_e, title) => {
  if (win) win.setTitle(title);
});

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 700,
    minHeight: 480,
    title: 'Plotline',
    frame: wantsFrame(process.env),
    backgroundColor: '#ffffff',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const w = win;
  dispatcher.attach(w);
  w.webContents.on('did-finish-load', () => dispatcher.setReady(true));
  w.webContents.on('did-start-loading', () => dispatcher.setReady(false));
  w.on('closed', () => {
    if (win === w) {
      win = null;
      dispatcher.closed();
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  // Smoke test mode: capture the window and exit (PLOTLINE_SMOKE=/path/out.png)
  if (process.env.PLOTLINE_SMOKE) {
    win.webContents.on('console-message', (e) => {
      if (e.level === 'warning' || e.level === 'error') console.log('[renderer]', e.message);
    });
    win.webContents.on('did-finish-load', () => {
      setTimeout(async () => {
        const img = await win.webContents.capturePage();
        await fs.writeFile(process.env.PLOTLINE_SMOKE, img.toPNG());
        console.log('smoke: captured', img.getSize());
        app.quit();
      }, 2500);
    });
  }
  if (isDev) win.loadURL(process.env.VITE_DEV_SERVER_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

app.whenReady().then(() => {
  if (!isPrimary) return;
  buildMenu();
  const f = fileFromArgv(process.argv, process.cwd(), app.isPackaged);
  createWindow();
  if (f) openPath(f);
  app.on('activate', () => {
    if (!dispatcher.window()) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
