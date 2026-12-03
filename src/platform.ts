// Platform-specific presentation details for the renderer

/** Running on macOS (where shortcuts use ⌘ instead of Ctrl) */
export function isMac(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return /mac/i.test(nav.userAgentData?.platform ?? nav.platform ?? '');
}

/** Rewrite "Ctrl+Shift+Z"-style shortcut text with Mac symbols (⇧⌘Z) when `mac` is true */
export function shortcutLabel(text: string, mac: boolean): string {
  if (!mac) return text;
  return text.replace(/Ctrl\+(Shift\+)?([A-Za-z0-9=-]+)/g, (_m, shift: string | undefined, key: string) => `${shift ? '⇧' : ''}⌘${key}`);
}
