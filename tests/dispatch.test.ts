import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { createDispatcher } = require('../electron/dispatch.cjs');

function fakeWindow() {
  const sent: [string, unknown][] = [];
  let destroyed = false;
  return {
    sent,
    destroy: () => (destroyed = true),
    isDestroyed: () => destroyed,
    webContents: {
      send: (c: string, p: unknown) => {
        if (destroyed) throw new Error('Object has been destroyed');
        sent.push([c, p]);
      },
    },
  };
}

describe('delivering menu commands and opened files to the window', () => {
  it('delivers right away to a loaded window', () => {
    const d = createDispatcher(() => {});
    const w = fakeWindow();
    d.attach(w);
    d.setReady(true);
    d.send('menu', 'new');
    expect(w.sent).toEqual([['menu', 'new']]);
  });
  it('holds messages while the page loads', () => {
    const d = createDispatcher(() => {});
    const w = fakeWindow();
    d.attach(w);
    d.send('open-file', { path: '/a.plotline' });
    expect(w.sent).toEqual([]);
    d.setReady(true);
    expect(w.sent).toEqual([['open-file', { path: '/a.plotline' }]]);
  });
  it('macOS: after the window was closed, reopens it and delivers there (no crash)', () => {
    let next: ReturnType<typeof fakeWindow> | null = null;
    const open = vi.fn(() => {
      next = fakeWindow();
      d.attach(next);
    });
    const d = createDispatcher(open);
    const first = fakeWindow();
    d.attach(first);
    d.setReady(true);
    first.destroy(); // closed with ⌘W; app keeps running
    expect(() => d.send('menu', 'open')).not.toThrow();
    expect(open).toHaveBeenCalledTimes(1);
    d.send('open-file', { path: '/b.plotline' }); // second message while it opens: no second window
    expect(open).toHaveBeenCalledTimes(1);
    d.setReady(true);
    expect(next!.sent).toEqual([
      ['menu', 'open'],
      ['open-file', { path: '/b.plotline' }],
    ]);
  });
  it('also reopens after an explicit close notification', () => {
    const open = vi.fn(() => d.attach(fakeWindow()));
    const d = createDispatcher(open);
    d.attach(fakeWindow());
    d.setReady(true);
    d.closed();
    d.send('menu', 'new');
    expect(open).toHaveBeenCalledTimes(1);
  });
  it('before any window exists, asks for one and queues', () => {
    const open = vi.fn();
    const d = createDispatcher(open);
    d.send('open-file', { path: '/c.plotline' });
    expect(open).toHaveBeenCalledTimes(1);
    expect(d.window()).toBeNull();
  });
});
