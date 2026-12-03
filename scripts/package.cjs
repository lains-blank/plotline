// Local Linux build (unpacked folder) for testing on this machine: offline, using the Electron
// binary already in node_modules, and verified byte-for-byte against the current build.
// Installers for every OS are built by `npm run dist:linux|dist:win|dist:mac` (see CI).
// Usage: node scripts/package.cjs   (run after `vite build`)
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const asar = require('@electron/asar');

const root = path.join(__dirname, '..');
const asarPath = path.join(root, 'release', 'linux-unpacked', 'resources', 'app.asar');

// Note: the previous package is left in place until electron-builder replaces it, so a failed
// build never leaves the installed app broken; the byte-for-byte check below catches stale output.
execFileSync(process.execPath, [path.join(root, 'node_modules', 'electron-builder', 'cli.js'), '--linux', 'dir', '-c.electronDist=node_modules/electron/dist'], {
  cwd: root,
  stdio: 'inherit',
});

if (!fs.existsSync(asarPath)) {
  console.error('✗ packaging did not produce app.asar');
  process.exit(1);
}

// Every built file must be packaged byte-for-byte
const distDir = path.join(root, 'dist');
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else files.push(path.relative(root, p));
  }
};
walk(distDir);
const stale = files.filter((f) => {
  try {
    return !asar.extractFile(asarPath, f).equals(fs.readFileSync(path.join(root, f)));
  } catch {
    return true;
  }
});
if (stale.length) {
  console.error(`✗ packaged app is out of date: ${stale.slice(0, 5).join(', ')}`);
  process.exit(1);
}
console.log(`✓ packaged app verified (${files.length} files match the current build)`);
