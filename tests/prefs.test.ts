import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../src/doc';
import { loadPrefs, savePrefs } from '../src/prefs';

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

describe('app preferences (kept apart from the graph)', () => {
  it('checks for new versions unless turned off', () => {
    expect(loadPrefs(memoryStorage()).checkUpdates).toBe(true);
  });
  it('remembers "Check for new versions" turned off', () => {
    const s = memoryStorage();
    savePrefs(s, { ...loadPrefs(s), checkUpdates: false });
    expect(loadPrefs(s).checkUpdates).toBe(false);
  });
  it('is not part of a graph, so New / Open cannot switch it back on', () => {
    expect(defaultSettings()).not.toHaveProperty('checkUpdates');
  });
  it('falls back to defaults when storage is unreadable or corrupt', () => {
    const bad = { getItem: () => '{not json', setItem: () => {} };
    expect(loadPrefs(bad).checkUpdates).toBe(true);
    const throws = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(loadPrefs(throws).checkUpdates).toBe(true);
    expect(() => savePrefs(throws, { checkUpdates: false })).not.toThrow();
  });
});
