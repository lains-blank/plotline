// Application menu template. Pure data (roles, labels, accelerators) so it can be unit tested
// without Electron; main.cjs passes it to Menu.buildFromTemplate.

/**
 * @param {string} platform process.platform
 * @param {boolean} isDev running against the Vite dev server
 * @param {(cmd: string) => void} send forwards a command to the renderer
 */
function buildMenuTemplate(platform, isDev, send) {
  const mac = platform === 'darwin';
  const item = (label, accelerator, cmd, extra = {}) => ({ label, accelerator, click: () => send(cmd), ...extra });
  const file = {
    label: 'File',
    submenu: [
      item('New Graph', 'CmdOrCtrl+N', 'new'),
      item('Open…', 'CmdOrCtrl+O', 'open'),
      { type: 'separator' },
      item('Save', 'CmdOrCtrl+S', 'save'),
      item('Save As…', 'CmdOrCtrl+Shift+S', 'saveAs'),
      item('Export Image…', 'CmdOrCtrl+E', 'exportPng'),
      { type: 'separator' },
      mac ? { role: 'close' } : { role: 'quit' },
    ],
  };
  const edit = {
    label: 'Edit',
    submenu: [
      // the renderer handles these keys itself (MathLive fields would otherwise undo twice)
      item('Undo', 'CmdOrCtrl+Z', 'undo', { registerAccelerator: false }),
      item('Redo', 'CmdOrCtrl+Shift+Z', 'redo', { registerAccelerator: false }),
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      { role: 'selectAll' },
    ],
  };
  const view = {
    label: 'View',
    submenu: [
      item('Zoom In', 'CmdOrCtrl+=', 'zoomIn'),
      item('Zoom Out', 'CmdOrCtrl+-', 'zoomOut'),
      item('Default Viewport', 'CmdOrCtrl+0', 'home'),
      { type: 'separator' },
      item('Toggle Expression Panel', 'CmdOrCtrl+B', 'togglePanel'),
      item('Toggle Keypad', 'CmdOrCtrl+K', 'toggleKeypad'),
      item('Toggle Dark Mode', 'CmdOrCtrl+Shift+D', 'toggleTheme'),
      { type: 'separator' },
      { role: 'togglefullscreen' },
      ...(isDev ? [{ role: 'toggleDevTools' }, { role: 'reload' }] : [{ role: 'toggleDevTools' }]),
    ],
  };
  const help = {
    label: 'Help',
    submenu: [item('Syntax & Shortcuts', 'F1', 'help'), item('Examples', undefined, 'examples')],
  };
  return mac ? [{ role: 'appMenu' }, file, edit, view, { role: 'windowMenu' }, help] : [file, edit, view, help];
}

module.exports = { buildMenuTemplate };
