import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const b = pkg.build;

describe('installer configuration for each OS', () => {
  it('keeps the Linux-only Electron binary out of the shared config', () => {
    expect(b.electronDist).toBeUndefined();
  });
  it('Windows: one-click per-user NSIS installer', () => {
    expect(b.win.target).toEqual([{ target: 'nsis', arch: ['x64'] }]);
    expect(b.nsis.oneClick).toBe(true);
    expect(b.nsis.perMachine).toBe(false);
    expect(b.win.artifactName).toBe('Plotline-Setup-${version}.${ext}');
  });
  it('macOS: one universal dmg', () => {
    expect(b.mac.target).toEqual([{ target: 'dmg', arch: ['universal'] }]);
    expect(b.dmg.artifactName).toBe('Plotline-${version}.${ext}');
  });
  it('Linux: AppImage and deb, with the no-reply maintainer', () => {
    expect(b.linux.target).toEqual([
      { target: 'AppImage', arch: ['x64'] },
      { target: 'deb', arch: ['x64'] },
    ]);
    expect(b.linux.maintainer).toBe('lains-blank <254365850+lains-blank@users.noreply.github.com>');
  });
  it('.plotline files open in Plotline', () => {
    expect(b.fileAssociations[0]).toMatchObject({ ext: 'plotline', mimeType: 'application/x-plotline' });
  });
  it('build scripts', () => {
    expect(pkg.scripts.dist).toBe('vite build && node scripts/package.cjs');
    for (const s of ['dist:win', 'dist:mac', 'dist:linux']) expect(pkg.scripts[s]).toMatch(/^vite build && electron-builder/);
  });
  it('icon is 1024×1024 so macOS and Windows icons are sharp', () => {
    const png = readFileSync(new URL('../build/icon.png', import.meta.url));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1024, 1024]);
  });
});

describe('.plotline file icon', () => {
  // resolved exactly as electron-builder does: per-platform file name, then build resources dir or project dir
  const { getPlatformIconFileName } = createRequire(import.meta.url)('builder-util');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const resolve = (name: string) => [`${root}build/${name}`, `${root}${name}`].find((p) => existsSync(p));
  const icon = b.fileAssociations[0].icon;

  it('Windows gets a real .ico file', () => {
    const f = resolve(getPlatformIconFileName(icon, false));
    expect(f).toBeDefined();
    expect([...readFileSync(f!).subarray(0, 4)]).toEqual([0, 0, 1, 0]); // ICO header
  });
  it('macOS gets a real .icns file', () => {
    const f = resolve(getPlatformIconFileName(icon, true));
    expect(f).toBeDefined();
    expect(readFileSync(f!).subarray(0, 4).toString('latin1')).toBe('icns');
  });
});
