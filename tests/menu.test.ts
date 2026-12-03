import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { buildMenuTemplate } = require('../electron/menu.cjs');

const fileMenu = (t: any[]) => t.find((m) => m.label === 'File');
const all = (t: any[]): any[] => t.flatMap((m) => [m, ...(Array.isArray(m.submenu) ? all(m.submenu) : [])]);

describe('application menu per platform', () => {
  it('macOS gets the standard app and Window menus, Quit lives in the app menu', () => {
    const t = buildMenuTemplate('darwin', false, () => {});
    expect(t[0].role).toBe('appMenu');
    expect(t.some((m: any) => m.role === 'windowMenu')).toBe(true);
    expect(fileMenu(t).submenu.some((i: any) => i.role === 'quit')).toBe(false);
  });
  for (const p of ['linux', 'win32']) {
    it(`${p} keeps Quit in the File menu and has no app menu`, () => {
      const t = buildMenuTemplate(p, false, () => {});
      expect(t.some((m: any) => m.role === 'appMenu')).toBe(false);
      expect(fileMenu(t).submenu.some((i: any) => i.role === 'quit')).toBe(true);
    });
  }
  it('every platform has the file commands, and undo/redo stay with the renderer', () => {
    for (const p of ['darwin', 'linux', 'win32']) {
      const t = buildMenuTemplate(p, false, () => {});
      const labels = fileMenu(t).submenu.map((i: any) => i.label);
      expect(labels).toEqual(expect.arrayContaining(['New Graph', 'Open…', 'Save', 'Save As…', 'Export Image…']));
      for (const name of ['Undo', 'Redo']) expect(all(t).find((i) => i.label === name).registerAccelerator).toBe(false);
    }
  });
  it('menu items send their command', () => {
    const sent: string[] = [];
    const t = buildMenuTemplate('linux', false, (c: string) => sent.push(c));
    fileMenu(t).submenu.find((i: any) => i.label === 'Open…').click();
    expect(sent).toEqual(['open']);
  });
});
