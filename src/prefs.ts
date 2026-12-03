// App preferences: belong to this computer, not to a graph, so opening or starting a graph
// never changes them.
export interface Prefs {
  checkUpdates: boolean;
}

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>;

const KEY = 'plotline.prefs';
const DEFAULTS: Prefs = { checkUpdates: true };

export function loadPrefs(store: KeyValueStore): Prefs {
  try {
    const saved = JSON.parse(store.getItem(KEY) ?? '{}');
    return { checkUpdates: typeof saved?.checkUpdates === 'boolean' ? saved.checkUpdates : DEFAULTS.checkUpdates };
  } catch {
    return { ...DEFAULTS };
  }
}

export function savePrefs(store: KeyValueStore, prefs: Prefs): void {
  try {
    store.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // storage unavailable: the choice lasts until the app closes
  }
}
