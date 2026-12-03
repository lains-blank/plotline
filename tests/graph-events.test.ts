import { describe, expect, it, vi } from 'vitest';
import { GraphView } from '../src/graph/renderer';
import type { Viewport } from '../src/types';

/** A GraphView wired to a fake overlay, without a DOM or canvas */
function fakeView(lockViewport: boolean) {
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  const overlay = Object.assign(new EventTarget(), {
    style: {} as Record<string, string>,
    setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  });
  const changes: Viewport[] = [];
  const v = Object.create(GraphView.prototype) as GraphView;
  Object.assign(v, {
    overlay,
    W: 800,
    H: 600,
    vp: { xmin: -10, xmax: 10, ymin: -7.5, ymax: 7.5 },
    settings: { lockViewport },
    graphs: [],
    pois: [],
    pinned: [],
    curves: [],
    pointsDrawn: [],
    pointers: new Map(),
    mode: 'none',
    selected: null,
    cb: { onViewportChange: (vp: Viewport) => changes.push(vp), onSelect() {}, onDragPoint() {}, onAddPoint() {} },
  });
  (v as any).bindEvents();
  const fire = (type: string, id: number, x: number, y: number) =>
    overlay.dispatchEvent(Object.assign(new Event(type), { pointerId: id, clientX: x, clientY: y, pointerType: 'touch' }));
  /** two fingers from `d0` apart to `d1` apart, around the center */
  const pinch = (d0: number, d1: number) => {
    fire('pointerdown', 1, 400 - d0 / 2, 300);
    fire('pointerdown', 2, 400 + d0 / 2, 300);
    fire('pointermove', 1, 400 - d1 / 2, 300);
    fire('pointermove', 2, 400 + d1 / 2, 300);
    fire('pointerup', 1, 400 - d1 / 2, 300);
    fire('pointerup', 2, 400 + d1 / 2, 300);
  };
  return { v, changes, pinch, fire };
}

describe('pinch zoom', () => {
  it('zooms when the viewport is unlocked', () => {
    const { v, pinch } = fakeView(false);
    pinch(100, 200);
    expect(v.vp.xmax - v.vp.xmin).toBeCloseTo(10, 6);
  });
  it('does nothing when the viewport is locked', () => {
    const { v, changes, pinch } = fakeView(true);
    pinch(100, 400);
    expect(v.vp).toEqual({ xmin: -10, xmax: 10, ymin: -7.5, ymax: 7.5 });
    expect(changes).toEqual([]);
  });
  it('stays within the same zoom limits as the mouse wheel', () => {
    const { v, pinch } = fakeView(false);
    for (let k = 0; k < 20; k++) pinch(10, 790); // zoom in hard
    expect(v.vp.xmax - v.vp.xmin).toBeGreaterThanOrEqual(1e-12);
    for (let k = 0; k < 40; k++) pinch(790, 1); // zoom out hard
    expect(v.vp.xmax - v.vp.xmin).toBeLessThanOrEqual(1e14);
    expect(Number.isFinite(v.vp.xmin) && Number.isFinite(v.vp.ymax)).toBe(true);
  });
  it('a second finger ends a one-finger trace (its label used to stay on screen)', () => {
    const { v, fire } = fakeView(false);
    const graph = { kind: 'implicit', itemId: 'a', style: { color: '#000' } };
    (v as any).curves = [{ graph, sub: 0, lines: [[0, 300, 800, 300]] }];
    fire('pointerdown', 1, 400, 302);
    expect((v as any).trace?.graph).toBe(graph);
    fire('pointerdown', 2, 500, 200);
    fire('pointerup', 1, 400, 302);
    fire('pointerup', 2, 500, 200);
    expect((v as any).trace).toBeNull();
  });
});

describe('redraw frequency', () => {
  it('a new selection finds its points of interest without redrawing the curves', () => {
    const { v } = fakeView(false);
    const render = vi.fn();
    const computePOIs = vi.fn();
    Object.assign(v, { render, computePOIs, renderOverlay() {}, dirty: false });
    v.setSelected('a');
    (v as any).tick();
    expect(render).not.toHaveBeenCalled();
    expect(computePOIs).toHaveBeenCalledTimes(1);
    v.invalidate();
    (v as any).tick();
    expect(render).toHaveBeenCalledTimes(1);
  });
});

describe('implicit grids', () => {
  it("a region's fill and boundary share one grid evaluation", async () => {
    const { fillRegion, marchImplicit } = await import('../src/graph/plot');
    const fr = { xmin: -10, xmax: 10, ymin: -7.5, ymax: 7.5, W: 400, H: 300 };
    let evals = 0;
    const F = (x: number, y: number) => (evals++, 16 - x * x - y * y);
    const alone = marchImplicit(F, fr, 4);
    const once = evals;
    evals = 0;
    const memo = new Map();
    const ctx = new Proxy({}, { get: () => () => {} }) as CanvasRenderingContext2D;
    fillRegion(ctx, F, fr, 4, memo);
    const shared = marchImplicit(F, fr, 4, memo);
    expect(shared).toEqual(alone);
    expect(evals).toBeLessThan(once * 1.1);
  });
});
