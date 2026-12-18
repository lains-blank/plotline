// Should the window draw its own frame (title bar and menu bar)? Not under a tiling window
// manager (niri, Sway, Hyprland, i3, …): it places and sizes windows itself, so a title bar is wasted
// space there. Floating desktops (GNOME, KDE, Xfce, …) keep it: it's how windows are moved there.
// PLOTLINE_TITLE_BAR=1 or =0 overrides the guess.
// Menu shortcuts keep working without the frame; the toolbar has Help and Examples.

const TILING = new Set([
  'niri', 'sway', 'hyprland', 'river', 'qtile', 'dwl', 'mango', 'miracle-wm', 'scroll',
  'i3', 'bspwm', 'awesome', 'xmonad', 'dwm', 'herbstluftwm', 'leftwm', 'spectrwm', 'ratpoison', 'stumpwm',
]);
// set by these compositors in every client's environment
const TILING_SOCKETS = ['NIRI_SOCKET', 'SWAYSOCK', 'HYPRLAND_INSTANCE_SIGNATURE', 'I3SOCK'];

const names = (v) => (v || '').split(':').map((d) => d.trim().toLowerCase()).filter(Boolean);

/** @param {Record<string, string|undefined>} env process.env */
function isTiling(env) {
  const desktop = names(env.XDG_CURRENT_DESKTOP);
  // XDG_CURRENT_DESKTOP is the standard answer; the rest only when it's missing (e.g. a bare X11 WM)
  if (desktop.length) return desktop.some((d) => TILING.has(d));
  const session = [...names(env.XDG_SESSION_DESKTOP), ...names(env.DESKTOP_SESSION)];
  return session.some((d) => TILING.has(d)) || TILING_SOCKETS.some((k) => !!env[k]);
}

/** @param {Record<string, string|undefined>} env process.env */
function wantsFrame(env) {
  const o = (env.PLOTLINE_TITLE_BAR || '').trim().toLowerCase();
  if (['1', 'yes', 'on', 'true'].includes(o)) return true;
  if (['0', 'no', 'off', 'false'].includes(o)) return false;
  return !isTiling(env);
}

module.exports = { wantsFrame, isTiling };
