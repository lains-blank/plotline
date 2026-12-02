// Plotline — Electron main process
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

const isDev = !!process.env.VITE_DEV_SERVER_URL;
let win = null;
let pendingFile = null; // file to open once the renderer has loaded
let rendererReady = false;

/** Find a graph file among command-line arguments */
function fileFromArgv(argv, cwd = process.cwd()) {
  const args = argv.slice(app.isPackaged ? 1 : 2);
  for (let i = args.length - 1; i >= 0; i--) {
    let a = args[i];
    if (!a || a.startsWith('-')) continue;
    if (a.startsWith('file://')) a = decodeURIComponent(new URL(a).pathname);
    if (!/\.(plotline|json)$/i.test(a)) continue;
    return path.resolve(cwd, a);
  }
  return null;
}

async function openPath(p) {
  let payload;
  try {
    payload = { path: p, content: await fs.readFile(p, 'utf8') };
  } catch (e) {
    payload = { path: p, error: String(e.message || e) };
  }
  if (win && rendererReady) {
    win.webContents.send('open-file', payload);
    if (win.isMinimized()) win.restore();
    win.focus();
  } else pendingFile = payload;
}

// One window: launching Plotline again with a file opens it in the running instance
const isPrimary = !!process.env.PLOTLINE_SMOKE || app.requestSingleInstanceLock();
if (!isPrimary) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv, cwd) => {
    const f = fileFromArgv(argv, cwd);
    if (f) openPath(f);
    else if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}
// macOS: files opened from Finder
app.on('open-file', (e, p) => {
  e.preventDefault();
  openPath(p);
});

function send(cmd) {
  if (win) win.webContents.send('menu', cmd);
}

function buildMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'New Graph', accelerator: 'CmdOrCtrl+N', click: () => send('new') },
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
        { type: 'separator' },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
        { label: 'Save As…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
        { label: 'Export Image…', accelerator: 'CmdOrCtrl+E', click: () => send('exportPng') },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', registerAccelerator: false, click: () => send('undo') },
        { label: 'Redo', accelerator: 'CmdOrCtrl+Shift+Z', registerAccelerator: false, click: () => send('redo') },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: () => send('zoomIn') },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => send('zoomOut') },
        { label: 'Default Viewport', accelerator: 'CmdOrCtrl+0', click: () => send('home') },
        { type: 'separator' },
        { label: 'Toggle Expression Panel', accelerator: 'CmdOrCtrl+B', click: () => send('togglePanel') },
        { label: 'Toggle Keypad', accelerator: 'CmdOrCtrl+K', click: () => send('toggleKeypad') },
        { label: 'Toggle Dark Mode', accelerator: 'CmdOrCtrl+Shift+D', click: () => send('toggleTheme') },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(isDev ? [{ role: 'toggleDevTools' }, { role: 'reload' }] : [{ role: 'toggleDevTools' }]),
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Syntax & Shortcuts', accelerator: 'F1', click: () => send('help') },
        { label: 'Examples', click: () => send('examples') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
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
    backgroundColor: '#ffffff',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.webContents.on('did-finish-load', () => {
    rendererReady = true;
    if (pendingFile) {
      win.webContents.send('open-file', pendingFile);
      pendingFile = null;
    }
  });
  win.webContents.on('did-start-loading', () => (rendererReady = false));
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
  const f = fileFromArgv(process.argv);
  if (f) openPath(f);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
