// Find a graph file among command-line arguments (double-clicked files arrive this way on
// Windows and Linux, and when a second instance forwards its arguments).
const path = require('node:path');

const WIN_ABS = /^[a-zA-Z]:[\\/]|^\\\\/;

/**
 * @param {string[]} argv process arguments
 * @param {string} cwd directory relative paths are resolved against
 * @param {boolean} isPackaged packaged apps have no script argument after the executable
 * @returns {string|null}
 */
function fileFromArgv(argv, cwd, isPackaged) {
  const args = argv.slice(isPackaged ? 1 : 2);
  for (let i = args.length - 1; i >= 0; i--) {
    let a = args[i];
    if (!a || a.startsWith('-')) continue; // flags, macOS -psn_… arguments
    if (a.startsWith('file://')) {
      try {
        a = decodeURIComponent(new URL(a).pathname);
      } catch {
        continue; // malformed URL: not something we can open
      }
      if (/^\/[a-zA-Z]:\//.test(a)) a = a.slice(1).replace(/\//g, '\\'); // file:///C:/… on Windows
    }
    if (!/\.(plotline|json)$/i.test(a)) continue;
    const p = WIN_ABS.test(a) || WIN_ABS.test(cwd) ? path.win32 : path.posix;
    return p.resolve(cwd, a);
  }
  return null;
}

module.exports = { fileFromArgv };
