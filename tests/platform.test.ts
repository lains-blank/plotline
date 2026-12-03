import { describe, expect, it } from 'vitest';
import { shortcutLabel } from '../src/platform';

describe('shortcut labels', () => {
  it('use Mac symbols on macOS', () => {
    expect(shortcutLabel('Redo (Ctrl+Shift+Z)', true)).toBe('Redo (⇧⌘Z)');
    expect(shortcutLabel('Open (Ctrl+O)', true)).toBe('Open (⌘O)');
    expect(shortcutLabel('Ctrl+B / Ctrl+K', true)).toBe('⌘B / ⌘K');
  });
  it('stay unchanged elsewhere', () => {
    expect(shortcutLabel('Open (Ctrl+O)', false)).toBe('Open (Ctrl+O)');
  });
});
