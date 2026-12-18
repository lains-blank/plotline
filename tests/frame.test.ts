import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { wantsFrame } = require('../electron/frame.cjs');

const cases: [string, Record<string, string>, boolean][] = [
  ["niri", {XDG_CURRENT_DESKTOP: "niri"}, false],
  ["niri among others", {XDG_CURRENT_DESKTOP: "niri:GNOME"}, false],
  ["Sway", {XDG_CURRENT_DESKTOP: "sway"}, false],
  ["Hyprland (any case)", {XDG_CURRENT_DESKTOP: "Hyprland"}, false],
  ["river", {XDG_CURRENT_DESKTOP: "river"}, false],
  ["i3", {XDG_CURRENT_DESKTOP: "i3"}, false],
  ["Qtile", {XDG_CURRENT_DESKTOP: "qtile"}, false],
  ["bare X11 WM, named by the session only", {DESKTOP_SESSION: "bspwm"}, false],
  ["launched without desktop vars, Sway socket present", {SWAYSOCK: "/run/user/1000/sway-ipc.sock"}, false],
  ["launched without desktop vars, Hyprland present", {HYPRLAND_INSTANCE_SIGNATURE: "abc"}, false],
  ["GNOME", {XDG_CURRENT_DESKTOP: "ubuntu:GNOME"}, true],
  ["KDE", {XDG_CURRENT_DESKTOP: "KDE"}, true],
  ["Xfce", {XDG_CURRENT_DESKTOP: "XFCE"}, true],
  ["COSMIC", {XDG_CURRENT_DESKTOP: "COSMIC"}, true],
  ["nothing known", {}, true],
  ["XDG_CURRENT_DESKTOP wins over a leftover socket", {XDG_CURRENT_DESKTOP: "GNOME", SWAYSOCK: "/x"}, true],
];

describe('window frame', () => {
  it.each(cases)('%s', (_name, env, frame) => {
    expect(wantsFrame(env)).toBe(frame);
  });
  it('PLOTLINE_TITLE_BAR overrides the guess', () => {
    expect(wantsFrame({ XDG_CURRENT_DESKTOP: 'niri', PLOTLINE_TITLE_BAR: '1' })).toBe(true);
    expect(wantsFrame({ XDG_CURRENT_DESKTOP: 'GNOME', PLOTLINE_TITLE_BAR: 'off' })).toBe(false);
    expect(wantsFrame({ XDG_CURRENT_DESKTOP: 'niri', PLOTLINE_TITLE_BAR: 'maybe' })).toBe(false);
  });
});
