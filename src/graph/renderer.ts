// Graph canvas: drawing + interaction
import type { DragSpec, Graph, Pt } from '../engine';
import { formatNumber, sup } from '../math/format';
import type { Settings, Style, Viewport } from '../types';
import { fillExplicitIneq, fillRegion, Frame, fromSX, fromSY, GridMemo, gridTicks, marchImplicit, Polyline, sampleExplicit, sampleParam, toSX, toSY } from './plot';

interface Theme {
  bg: string;
  fg: string;
  minor: string;
  major: string;
  axis: string;
  label: string;
  halo: string;
  poi: string;
}
const LIGHT: Theme = {
  bg: '#ffffff',
  fg: '#000000',
  minor: 'rgba(0,0,0,0.055)',
  major: 'rgba(0,0,0,0.16)',
  axis: 'rgba(0,0,0,0.85)',
  label: '#2a2a2a',
  halo: 'rgba(255,255,255,0.92)',
  poi: '#808080',
};
const DARK: Theme = {
  bg: '#16181d',
  fg: '#ffffff',
  minor: 'rgba(255,255,255,0.05)',
  major: 'rgba(255,255,255,0.14)',
  axis: 'rgba(255,255,255,0.8)',
  label: '#d8d8d8',
  halo: 'rgba(22,24,29,0.92)',
  poi: '#9a9a9a',
};

export type Curve1D = { axis: 'x' | 'y'; f: (u: number) => number; /** exact derivative when available */ df?: (u: number) => number };
type CurveImp = { F: (x: number, y: number) => number };

/**
 * The simplest number within half a pixel of v: 0 if reachable, otherwise the multiple of the
 * largest power of ten that fits (like Desmos' trace, so scrubbing across an axis reads exactly 0).
 */
export function niceAt(v: number, unitsPerPx: number): number {
  if (!Number.isFinite(v) || !(unitsPerPx > 0)) return v;
  const lo = v - unitsPerPx / 2,
    hi = v + unitsPerPx / 2;
  if (lo <= 0 && hi >= 0) return 0;
  let q = Math.pow(10, Math.ceil(Math.log10(hi - lo)));
  for (let i = 0; i < 40; i++) {
    // nearest multiple of q to v if it fits, else the first one in range
    let m = Math.round(v / q) * q;
    if (m < lo || m > hi) m = Math.ceil(lo / q) * q;
    if (m <= hi) return Number(m.toPrecision(15));
    q /= 10;
  }
  return v;
}

/** Remove floating-point leftovers from a computed value (3·0.1 − 0.3 → 0, 0.30000000000000004 → 0.3) */
export function cleanValue(v: number, scale: number, viewSpan: number): number {
  if (!Number.isFinite(v)) return v;
  if (Math.abs(v) < Math.min(1e-12 * Math.max(1, Math.abs(scale)), 1e-6 * viewSpan)) return 0;
  return Number(v.toPrecision(13));
}

/**
 * Location of a maximum (sign 1) or minimum (sign −1) of c.f inside [a, b]. With the exact derivative
 * it is where f' changes sign, found to full precision; comparing f values alone can only pin a flat
 * peak down to ~8 digits (cos x − 1 peaks at 6.283185297 instead of 2π).
 */
export function extremumAt(c: Curve1D, a: number, b: number, sign: number): number {
  if (c.df) {
    let lo = a,
      hi = b;
    let dlo = c.df(lo);
    const dhi = c.df(hi);
    if (dlo === 0) return lo;
    if (dhi === 0) return hi;
    // rising then falling for a maximum (falling then rising for a minimum)
    if (Number.isFinite(dlo) && Number.isFinite(dhi) && sign * dlo >= 0 && sign * dhi <= 0) {
      for (let k = 0; k < 200; k++) {
        const m = (lo + hi) / 2;
        if (m === lo || m === hi) break; // adjacent floating-point numbers
        const dm = c.df(m);
        if (!Number.isFinite(dm)) break;
        if (dm === 0) return m;
        if (dm > 0 === dlo > 0) {
          lo = m;
          dlo = dm;
        } else hi = m;
      }
      return Math.abs(c.df(lo)) <= Math.abs(c.df(hi)) ? lo : hi;
    }
  }
  // no usable derivative: golden-section search on f
  let lo = a,
    hi = b;
  const gr = (Math.sqrt(5) - 1) / 2;
  for (let k = 0; k < 60; k++) {
    const m1 = hi - gr * (hi - lo),
      m2 = lo + gr * (hi - lo);
    if (sign * c.f(m1) > sign * c.f(m2)) hi = m2;
    else lo = m1;
  }
  return (lo + hi) / 2;
}

export interface POI {
  x: number;
  y: number;
  kind: string;
  itemId: string;
}

interface TraceTarget {
  graph: Graph;
  sub: number; // list index
  sx: number;
  sy: number;
  wx: number;
  wy: number;
}

interface DrawnCurve {
  graph: Graph;
  sub: number;
  lines: Polyline[];
}

export interface GraphCallbacks {
  onViewportChange(vp: Viewport): void;
  onSelect(itemId: string | null): void;
  onDragPoint(spec: DragSpec, x: number, y: number, done: boolean): void;
  /** a gray point of interest was double-clicked */
  onAddPoint(poi: POI): void;
}

function niceStep(raw: number): [number, number] {
  // returns [major, minorDivisions]
  const e = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / e;
  if (m <= 1) return [e, 5];
  if (m <= 2) return [2 * e, 4];
  if (m <= 5) return [5 * e, 5];
  return [10 * e, 5];
}

function piStep(rawUnits: number): [number, number] {
  // step in units of π
  const cands = [1 / 12, 1 / 6, 1 / 4, 1 / 3, 1 / 2, 1, 2, 3, 5, 10, 20, 50, 100, 200, 500, 1000];
  for (const c of cands) if (c >= rawUnits) return [c, c < 1 ? 2 : c === 1 ? 4 : 5];
  return niceStep(rawUnits);
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

function piLabel(k: number, step: number): string {
  // value = k*step*π
  if (k === 0) return '0';
  if (step >= 1) {
    const n = Math.round(k * step);
    return (n === 1 ? '' : n === -1 ? '−' : formatNumber(n)) + 'π';
  }
  const den = Math.round(1 / step);
  let num = k;
  const g = gcd(Math.abs(num), den);
  num /= g;
  const d = den / g;
  const sign = num < 0 ? '−' : '';
  const a = Math.abs(num);
  const top = a === 1 ? 'π' : `${a}π`;
  return d === 1 ? sign + top : `${sign}${top}/${d}`;
}

export class GraphView {
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  octx: CanvasRenderingContext2D;
  W = 0;
  H = 0;
  dpr = 1;
  vp: Viewport = { xmin: -10, xmax: 10, ymin: -7, ymax: 7 };
  graphs: Graph[] = [];
  settings!: Settings;
  selected: string | null = null;
  cb: GraphCallbacks;
  private dirty = true;
  /** points of interest need recomputing (selection changed; curves are unchanged) */
  private poisDirty = false;
  private overlayDirty = true;
  private raf = 0;
  private curves: DrawnCurve[] = [];
  private pointsDrawn: { graph: Graph; pts: Pt[] }[] = [];
  pois: POI[] = [];
  private hoverPoi: POI | null = null;
  private pinned: POI[] = [];
  private trace: TraceTarget | null = null;
  private hoverPt: { graph: Graph; idx: number; x: number; y: number } | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private mode: 'none' | 'pan' | 'trace' | 'drag' | 'pinch' = 'none';
  private dragInfo: { spec: DragSpec; graph: Graph; moved: boolean } | null = null;
  private downAt: { x: number; y: number; t: number } | null = null;
  private pinchStart: { d: number; vp: Viewport; cx: number; cy: number } | null = null;
  lastRenderMs = 0;
  theme: Theme = LIGHT;
  /** coarse implicit grids while the user is panning/zooming */
  private fastUntil = 0;
  private settleTimer = 0;
  /** implicit-curve grid cell (px) of the current render: 6 while interacting with slow graphs, else 4 */
  private cell = 4;
  /** implicit grids evaluated so far in the current render */
  private grids: GridMemo | undefined;

  private interacting() {
    this.fastUntil = performance.now() + 150;
    clearTimeout(this.settleTimer);
    // redraw at full quality once the user stops, if the last frame was drawn coarse
    this.settleTimer = window.setTimeout(() => {
      if (this.cell !== 4) this.invalidate();
    }, 170);
  }

  constructor(el: HTMLElement, cb: GraphCallbacks) {
    this.el = el;
    this.cb = cb;
    this.canvas = document.createElement('canvas');
    this.overlay = document.createElement('canvas');
    this.canvas.className = 'graph-canvas';
    this.overlay.className = 'graph-overlay';
    el.append(this.canvas, this.overlay);
    this.ctx = this.canvas.getContext('2d')!;
    this.octx = this.overlay.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    this.bindEvents();
  }

  resize() {
    const r = this.el.getBoundingClientRect();
    const W = Math.max(1, Math.round(r.width));
    const H = Math.max(1, Math.round(r.height));
    const dpr = window.devicePixelRatio || 1;
    if (W === this.W && H === this.H && dpr === this.dpr) return;
    // keep center & scale when resizing (the first real size squares the viewport instead)
    const first = this.W <= 1 || this.H <= 1;
    if (!first) {
      const sx = (this.vp.xmax - this.vp.xmin) / this.W;
      const sy = (this.vp.ymax - this.vp.ymin) / this.H;
      const cx = (this.vp.xmin + this.vp.xmax) / 2;
      const cy = (this.vp.ymin + this.vp.ymax) / 2;
      this.vp = { xmin: cx - (sx * W) / 2, xmax: cx + (sx * W) / 2, ymin: cy - (sy * H) / 2, ymax: cy + (sy * H) / 2 };
    }
    this.W = W;
    this.H = H;
    this.dpr = dpr;
    if (first && W > 1 && H > 1) this.setViewport(this.vp, this.squareOnFirstSize);
    for (const c of [this.canvas, this.overlay]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
      c.style.width = W + 'px';
      c.style.height = H + 'px';
    }
    this.invalidate();
  }

  /** whether the first real canvas size should square up the viewport (false for fitted data views) */
  squareOnFirstSize = true;

  /** true when x and y use the same scale (circles look round) */
  isSquare(): boolean {
    if (this.W <= 1 || this.H <= 1) return true;
    const sx = (this.vp.xmax - this.vp.xmin) / this.W;
    const sy = (this.vp.ymax - this.vp.ymin) / this.H;
    return Math.abs(sx / sy - 1) < 0.02;
  }

  /** Set viewport with square aspect around a center/range */
  setViewport(vp: Viewport, keepSquare = false) {
    if (keepSquare && this.W > 0) {
      const cx = (vp.xmin + vp.xmax) / 2;
      const cy = (vp.ymin + vp.ymax) / 2;
      const s = Math.max((vp.xmax - vp.xmin) / this.W, (vp.ymax - vp.ymin) / this.H);
      vp = { xmin: cx - (s * this.W) / 2, xmax: cx + (s * this.W) / 2, ymin: cy - (s * this.H) / 2, ymax: cy + (s * this.H) / 2 };
    }
    this.vp = vp;
    this.invalidate();
  }

  defaultViewport(): Viewport {
    const s = 20 / Math.max(this.W, 1); // x from -10 to 10
    const W = this.W || 800;
    const H = this.H || 600;
    return { xmin: -(s * W) / 2, xmax: (s * W) / 2, ymin: -(s * H) / 2, ymax: (s * H) / 2 };
  }

  frame(): Frame {
    return { ...this.vp, W: this.W, H: this.H };
  }

  invalidate() {
    this.dirty = true;
    this.overlayDirty = true;
    this.schedule();
  }
  invalidateOverlay() {
    this.overlayDirty = true;
    this.schedule();
  }
  /** the selection changed: find its points of interest again without redrawing the curves */
  private invalidatePois() {
    this.poisDirty = true;
    this.invalidateOverlay();
  }
  private schedule() {
    if (!this.raf) this.raf = requestAnimationFrame(() => this.tick());
  }
  private tick() {
    this.raf = 0;
    if (this.dirty) {
      const t0 = performance.now();
      this.render();
      this.lastRenderMs = performance.now() - t0;
      this.dirty = false;
    } else if (this.poisDirty) this.computePOIs(this.frame());
    this.poisDirty = false;
    if (this.overlayDirty) {
      this.renderOverlay();
      this.overlayDirty = false;
    }
  }

  colorOf(s: Style): string {
    if (this.settings?.theme === 'dark' && (s.color === '#000000' || s.color === '#000')) return '#ffffff';
    return s.color;
  }

  // ---------- main render ----------
  render() {
    const { ctx, W, H, dpr } = this;
    const th = (this.theme = this.settings?.theme === 'dark' ? DARK : LIGHT);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = th.bg;
    ctx.fillRect(0, 0, W, H);
    const fr = this.frame();
    this.cell = performance.now() < this.fastUntil && this.lastRenderMs > 6 ? 6 : 4;
    this.grids = new Map();
    try {
      this.drawAll(fr);
    } finally {
      this.grids = undefined;
    }
  }

  private drawAll(fr: Frame) {
    if (this.settings.grid) this.drawGrid(fr, false);
    this.curves = [];
    this.pointsDrawn = [];
    // fills first
    for (const g of this.graphs) {
      try {
        if (g.kind === 'region' || g.kind === 'ineq' || g.kind === 'polygon') this.drawFill(g, fr);
      } catch (e) {
        console.warn(e);
      }
    }
    if (this.settings.axes) this.drawAxes(fr);
    // curves
    for (const g of this.graphs) {
      try {
        this.drawCurves(g, fr);
      } catch (e) {
        console.warn(e);
      }
    }
    // points on top
    for (const g of this.graphs) {
      if (g.kind === 'points') {
        try {
          this.drawPoints(g, fr);
        } catch (e) {
          console.warn(e);
        }
      }
    }
    if (this.settings.axisNumbers) this.drawGrid(fr, true);
    this.computePOIs(fr);
  }

  private steps(fr: Frame) {
    const target = 90;
    const ux = ((fr.xmax - fr.xmin) / fr.W) * target;
    const uy = ((fr.ymax - fr.ymin) / fr.H) * target;
    let xs: [number, number];
    let pi = false;
    if (this.settings.piLabels) {
      const [s, d] = piStep(ux / Math.PI);
      xs = [s * Math.PI, d];
      pi = true;
    } else xs = niceStep(ux);
    const ys = niceStep(uy);
    return { xs, ys, pi };
  }

  private drawGrid(fr: Frame, labelsOnly: boolean) {
    const { ctx } = this;
    const th = this.theme;
    const { xs, ys, pi } = this.steps(fr);
    const [mx, dx] = xs;
    const [my, dy] = ys;
    if (!labelsOnly) {
      // minor
      if (this.settings.minorGrid) {
        ctx.beginPath();
        const sx = mx / dx;
        for (const k of gridTicks(fr.xmin, fr.xmax, sx)) {
          if (k % dx === 0) continue;
          const px = Math.round(toSX(fr, k * sx)) + 0.5;
          ctx.moveTo(px, 0);
          ctx.lineTo(px, fr.H);
        }
        const sy = my / dy;
        for (const k of gridTicks(fr.ymin, fr.ymax, sy)) {
          if (k % dy === 0) continue;
          const py = Math.round(toSY(fr, k * sy)) + 0.5;
          ctx.moveTo(0, py);
          ctx.lineTo(fr.W, py);
        }
        ctx.strokeStyle = th.minor;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.beginPath();
      for (const k of gridTicks(fr.xmin, fr.xmax, mx)) {
        const px = Math.round(toSX(fr, k * mx)) + 0.5;
        ctx.moveTo(px, 0);
        ctx.lineTo(px, fr.H);
      }
      for (const k of gridTicks(fr.ymin, fr.ymax, my)) {
        const py = Math.round(toSY(fr, k * my)) + 0.5;
        ctx.moveTo(0, py);
        ctx.lineTo(fr.W, py);
      }
      ctx.strokeStyle = th.major;
      ctx.lineWidth = 1;
      ctx.stroke();
      return;
    }
    // labels
    ctx.font = '500 12.5px Inter, "Segoe UI", system-ui, sans-serif';
    ctx.lineJoin = 'round';
    const ox = toSX(fr, 0);
    const oy = toSY(fr, 0);
    const pad = 4;
    const label = (text: string, x: number, y: number, align: CanvasTextAlign, base: CanvasTextBaseline) => {
      if (align === 'center') {
        const w = ctx.measureText(text).width / 2;
        if (x - w < 2 || x + w > fr.W - 2) return;
      }
      if (base === 'middle' && (y < 8 || y > fr.H - 8)) return;
      ctx.textAlign = align;
      ctx.textBaseline = base;
      ctx.strokeStyle = th.halo;
      ctx.lineWidth = 4;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = th.label;
      ctx.fillText(text, x, y);
    };
    const fmt = (v: number, step: number) => {
      const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
      if (Math.abs(v) >= 1e6 || (Math.abs(v) < 1e-4 && v !== 0)) {
        const e = Math.floor(Math.log10(Math.abs(v)));
        const m = Math.round((v / Math.pow(10, e)) * 1000) / 1000;
        return (m === 1 ? '' : m === -1 ? '−' : formatNumber(m) + '×') + '10' + sup(e);
      }
      return formatNumber(Number(v.toFixed(Math.min(digits + 1, 15))));
    };
    // x labels along y=0 (pinned to edges)
    let ly = oy + pad;
    let xBase: CanvasTextBaseline = 'top';
    if (ly < pad) ly = pad;
    if (ly > fr.H - 18) {
      ly = fr.H - pad;
      xBase = 'bottom';
    }
    for (const k of gridTicks(fr.xmin, fr.xmax, mx)) {
      if (k === 0) continue;
      const px = toSX(fr, k * mx);
      const text = pi ? piLabel(k, mx / Math.PI) : fmt(k * mx, mx);
      label(text, px, ly, 'center', xBase);
    }
    let lx = ox - pad;
    let yAlign: CanvasTextAlign = 'right';
    if (lx < 30) {
      lx = pad;
      yAlign = 'left';
    }
    if (lx > fr.W - pad) {
      lx = fr.W - pad;
      yAlign = 'right';
    }
    for (const k of gridTicks(fr.ymin, fr.ymax, my)) {
      if (k === 0) continue;
      const py = toSY(fr, k * my);
      label(fmt(k * my, my), lx, py, yAlign, 'middle');
    }
    if (ox > 0 && ox < fr.W && oy > 0 && oy < fr.H) label('0', ox - pad, oy + pad, 'right', 'top');
    // axis titles
    const xl = this.settings.xLabel;
    const yl = this.settings.yLabel;
    ctx.font = 'italic 600 14px "Times New Roman", serif';
    if (xl) label(xl, fr.W - 8, Math.min(Math.max(oy - 8, 16), fr.H - 24), 'right', 'bottom');
    if (yl) label(yl, Math.min(Math.max(ox + 8, 8), fr.W - 40), 8, 'left', 'top');
  }

  private drawAxes(fr: Frame) {
    const { ctx } = this;
    const ox = Math.round(toSX(fr, 0)) + 0.5;
    const oy = Math.round(toSY(fr, 0)) + 0.5;
    ctx.beginPath();
    if (ox >= 0 && ox <= fr.W) {
      ctx.moveTo(ox, 0);
      ctx.lineTo(ox, fr.H);
    }
    if (oy >= 0 && oy <= fr.H) {
      ctx.moveTo(0, oy);
      ctx.lineTo(fr.W, oy);
    }
    ctx.strokeStyle = this.theme.axis;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  private setStroke(s: Style, strictDash = false) {
    const { ctx } = this;
    ctx.strokeStyle = this.colorOf(s);
    ctx.globalAlpha = s.lineOpacity;
    ctx.lineWidth = s.lineWidth;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const w = s.lineWidth;
    if (strictDash || s.lineStyle === 'dashed') ctx.setLineDash([w * 4, w * 3]);
    else if (s.lineStyle === 'dotted') ctx.setLineDash([0.1, w * 2.5]);
    else ctx.setLineDash([]);
  }

  private strokeLines(lines: Polyline[]) {
    const { ctx } = this;
    ctx.beginPath();
    for (const l of lines) {
      ctx.moveTo(l[0], l[1]);
      for (let k = 2; k < l.length; k += 2) ctx.lineTo(l[k], l[k + 1]);
    }
    ctx.stroke();
  }

  private listCount(fn: (...a: number[]) => any, probe: number[]): number {
    try {
      const v = fn(...probe);
      return Array.isArray(v) ? Math.min(v.length, 500) : 0;
    } catch {
      return 0;
    }
  }

  private drawCurves(g: Graph, fr: Frame) {
    const s = g.style;
    const { ctx } = this;
    const done = () => {
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
    };
    switch (g.kind) {
      case 'explicit': {
        const subs = g.list ? this.listCount(g.fn, [(fr.xmin + fr.xmax) / 2]) : 1;
        for (let i = 0; i < subs; i++) {
          const f = g.list ? (v: number) => g.fn(v)[i] : g.fn;
          const lines = sampleExplicit(f, fr, g.axis);
          this.curves.push({ graph: g, sub: i, lines });
          this.setStroke(s);
          this.strokeLines(lines);
        }
        done();
        break;
      }
      case 'ineq': {
        for (let i = 0; i < g.bounds.length; i++) {
          const b = g.bounds[i];
          const lines = sampleExplicit(b.fn, fr, g.axis);
          this.curves.push({ graph: g, sub: i, lines });
          this.setStroke(s, b.strict);
          this.strokeLines(lines);
        }
        done();
        break;
      }
      case 'implicit': {
        const subs = g.list ? this.listCount(g.fn, [0, 0]) : 1;
        for (let i = 0; i < subs; i++) {
          const f = g.list ? (x: number, y: number) => g.fn(x, y)[i] : g.fn;
          const lines = marchImplicit(f, fr, this.cell, this.grids);
          this.curves.push({ graph: g, sub: i, lines });
          this.setStroke(s);
          this.strokeLines(lines);
        }
        done();
        break;
      }
      case 'region': {
        g.bounds.forEach((b, i) => {
          const lines = marchImplicit(b.fn, fr, this.cell, this.grids);
          this.curves.push({ graph: g, sub: i, lines });
          this.setStroke(s, b.strict);
          this.strokeLines(lines);
        });
        done();
        break;
      }
      case 'param':
      case 'polar': {
        const [t0, t1] = g.range();
        const n0 = g.kind === 'polar' ? Math.min(6000, Math.max(400, Math.round(((t1 - t0) / (2 * Math.PI)) * 400))) : 600;
        const subs = g.list ? this.listCount(g.fn, [(t0 + t1) / 2]) : 1;
        for (let i = 0; i < subs; i++) {
          let pf: (t: number) => [number, number] | null;
          if (g.kind === 'param') {
            pf = g.list ? (t) => g.fn(t)[i] ?? null : (t) => g.fn(t);
          } else {
            const rf = g.list ? (t: number) => g.fn(t)[i] : g.fn;
            pf = (t) => {
              const r = rf(t);
              return [r * Math.cos(t), r * Math.sin(t)];
            };
          }
          const lines = sampleParam(pf, t0, t1, fr, n0);
          this.curves.push({ graph: g, sub: i, lines });
          this.setStroke(s);
          this.strokeLines(lines);
        }
        done();
        break;
      }
      case 'polygon': {
        const pts = g.get();
        if (pts.length < 2) break;
        this.setStroke(s);
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(toSX(fr, p[0]), toSY(fr, p[1])) : ctx.moveTo(toSX(fr, p[0]), toSY(fr, p[1]))));
        ctx.closePath();
        ctx.stroke();
        done();
        break;
      }
      case 'points': {
        if (!s.lines) break;
        const pts = g.get();
        const lines: Polyline[] = [];
        let cur: Polyline | null = null;
        for (const p of pts) {
          if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
            cur = null;
            continue;
          }
          if (!cur) lines.push((cur = []));
          cur.push(toSX(fr, p[0]), toSY(fr, p[1]));
        }
        this.setStroke(s);
        this.strokeLines(lines);
        done();
        break;
      }
    }
  }

  private drawFill(g: Graph, fr: Frame) {
    const { ctx } = this;
    const s = g.style;
    ctx.fillStyle = this.colorOf(s);
    ctx.globalAlpha = s.fillOpacity;
    if (g.kind === 'region') fillRegion(ctx, g.margin, fr, this.cell, this.grids);
    else if (g.kind === 'ineq') fillExplicitIneq(ctx, g.bounds, fr, g.axis, 2);
    else if (g.kind === 'polygon') {
      const pts = g.get();
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(toSX(fr, p[0]), toSY(fr, p[1])) : ctx.moveTo(toSX(fr, p[0]), toSY(fr, p[1]))));
      ctx.closePath();
    }
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  private drawPoints(g: Extract<Graph, { kind: 'points' }>, fr: Frame) {
    const { ctx } = this;
    const s = g.style;
    const pts = g.get();
    this.pointsDrawn.push({ graph: g, pts });
    const color = this.colorOf(s);
    const r = s.pointSize / 2;
    const drag = !!g.drag;
    ctx.globalAlpha = 1;
    for (const p of pts) {
      if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
      const x = toSX(fr, p[0]);
      const y = toSY(fr, p[1]);
      if (x < -20 || x > fr.W + 20 || y < -20 || y > fr.H + 20) continue;
      if (drag) {
        ctx.beginPath();
        ctx.arc(x, y, r + 7, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.25;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.beginPath();
      if (s.pointStyle === 'cross') {
        const k = r * 1.1;
        ctx.moveTo(x - k, y - k);
        ctx.lineTo(x + k, y + k);
        ctx.moveTo(x + k, y - k);
        ctx.lineTo(x - k, y + k);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([]);
        ctx.stroke();
      } else if (s.pointStyle === 'open') {
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = this.theme.bg;
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([]);
        ctx.stroke();
      } else {
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
      }
    }
    if (s.showLabel) {
      ctx.font = '500 13px Inter, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      for (const p of pts) {
        if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
        const text = s.label || `(${formatNumber(p[0], 4)}, ${formatNumber(p[1], 4)})`;
        const x = toSX(fr, p[0]) + r + 4;
        const y = toSY(fr, p[1]) - r - 2;
        ctx.strokeStyle = this.theme.halo;
        ctx.lineWidth = 4;
        ctx.strokeText(text, x, y);
        ctx.fillStyle = color;
        ctx.fillText(text, x, y);
      }
    }
  }

  // ---------- points of interest ----------
  /**
   * Break every visible graph into curves that points of interest can be found on.
   * Inequalities contribute only their boundary curves, never their shaded area.
   */
  private poiCurves(): { itemId: string; c1: Curve1D[]; ci: CurveImp[] }[] {
    const out = new Map<string, { itemId: string; c1: Curve1D[]; ci: CurveImp[] }>();
    const get = (id: string) => {
      let e = out.get(id);
      if (!e) out.set(id, (e = { itemId: id, c1: [], ci: [] }));
      return e;
    };
    for (const g of this.graphs) {
      if (g.style.hidden) continue;
      const e = get(g.itemId);
      if (g.kind === 'explicit') {
        if (!g.list) e.c1.push({ axis: g.axis, f: g.fn, df: g.dfn });
        else {
          const n = this.listCount(g.fn, [0]);
          for (let i = 0; i < Math.min(n, 20); i++) e.c1.push({ axis: g.axis, f: (u: number) => g.fn(u)[i], df: g.dfn && ((u: number) => g.dfn!(u)[i]) });
        }
      } else if (g.kind === 'ineq') {
        for (const b of g.bounds) e.c1.push({ axis: g.axis, f: b.fn, df: b.dfn });
      } else if (g.kind === 'implicit') {
        if (!g.list) e.ci.push({ F: g.fn });
        else {
          const n = this.listCount(g.fn, [0, 0]);
          for (let i = 0; i < Math.min(n, 20); i++) e.ci.push({ F: (x: number, y: number) => g.fn(x, y)[i] });
        }
      } else if (g.kind === 'region') {
        for (const b of g.bounds) e.ci.push({ F: b.fn });
      }
    }
    return [...out.values()];
  }

  private computePOIs(fr: Frame) {
    this.pois = [];
    const sel = this.selected;
    if (!sel) return;
    const all = this.poiCurves();
    const mine = all.find((e) => e.itemId === sel);
    if (!mine || (!mine.c1.length && !mine.ci.length)) return;
    const others = all.filter((e) => e.itemId !== sel);
    const otherC1 = others.flatMap((e) => e.c1);
    const otherCI = others.flatMap((e) => e.ci);

    const MAX = 400;
    // remove numerical noise from computed coordinates: 1.2e-14 → 0, 1.9999999999999 → 2
    const clean = (v: number, span: number) => {
      if (Math.abs(v) < 1e-9 * span) return 0;
      const r = Math.round(v);
      if (Math.abs(v - r) < 1e-9 * Math.max(1, Math.abs(v))) return r;
      return Number(v.toPrecision(12));
    };
    const add = (x0: number, y0: number, kind: string) => {
      if (this.pois.length >= MAX || !Number.isFinite(x0) || !Number.isFinite(y0)) return;
      const x = clean(x0, fr.xmax - fr.xmin);
      const y = clean(y0, fr.ymax - fr.ymin);
      // merge duplicates (e.g. an intercept that is also an intersection)
      const px = toSX(fr, x),
        py = toSY(fr, y);
      for (const p of this.pois) if (Math.abs(toSX(fr, p.x) - px) < 1.5 && Math.abs(toSY(fr, p.y) - py) < 1.5) return;
      this.pois.push({ x, y, kind, itemId: sel });
    };

    // world range of the independent variable for each axis
    const range = (axis: 'x' | 'y'): [number, number, number] => (axis === 'y' ? [fr.xmin, fr.xmax, fr.W] : [fr.ymin, fr.ymax, fr.H]);
    /** point on a 1-D curve at parameter u */
    const pt = (c: Curve1D, u: number): [number, number] => (c.axis === 'y' ? [u, c.f(u)] : [c.f(u), u]);

    /**
     * Roots of h on [a,b] found from sign changes between samples, refined by bisection.
     * A root only counts if h really goes to zero there (rejects poles and jumps), and a
     * function that sits on zero over a stretch (coincident curves) yields nothing.
     */
    const roots = (h: (u: number) => number, a: number, b: number, n: number): number[] => {
      const res: number[] = [];
      const us = new Float64Array(n + 1);
      const hs = new Float64Array(n + 1);
      for (let i = 0; i <= n; i++) {
        us[i] = a + ((b - a) * i) / n;
        hs[i] = h(us[i]);
      }
      let scale = 0;
      for (let i = 0; i <= n; i++) if (Number.isFinite(hs[i])) scale = Math.max(scale, Math.abs(hs[i]));
      if (scale === 0) return res;
      const tiny = scale * 1e-9;
      let zeroRun = 0;
      for (let i = 0; i <= n; i++) {
        zeroRun = Number.isFinite(hs[i]) && Math.abs(hs[i]) <= tiny ? zeroRun + 1 : 0;
        if (zeroRun > 3) return []; // curves coincide over an interval: no isolated intersections
      }
      for (let i = 0; i < n; i++) {
        const ha = hs[i],
          hb = hs[i + 1];
        if (!Number.isFinite(ha) || !Number.isFinite(hb)) continue;
        if (ha === 0) {
          res.push(us[i]);
          continue;
        }
        if (ha > 0 === hb > 0 || hb === 0) continue;
        let lo = us[i],
          hi = us[i + 1],
          hlo = ha;
        for (let k = 0; k < 64; k++) {
          const m = (lo + hi) / 2;
          const hm = h(m);
          if (hm === 0 || !Number.isFinite(hm)) {
            lo = hi = m;
            break;
          }
          if (hm > 0 === hlo > 0) {
            lo = m;
            hlo = hm;
          } else hi = m;
        }
        const r = (lo + hi) / 2;
        const hr = h(r);
        if (Number.isFinite(hr) && Math.abs(hr) <= 1e-6 * Math.max(Math.abs(ha), Math.abs(hb)) + 1e-12) res.push(r);
      }
      return res.length > 150 ? [] : res;
    };
    const samples = (axis: 'x' | 'y') => Math.ceil(range(axis)[2] / 2);

    for (const c of mine.c1) {
      const [a, b] = range(c.axis);
      const n = samples(c.axis);
      // intercepts: where the independent variable is 0, and roots of f
      if (a < 0 && b > 0) {
        const p = pt(c, 0);
        add(p[0], p[1], c.axis === 'y' ? 'y-intercept' : 'x-intercept');
      }
      for (const r of roots(c.f, a, b, n)) {
        const p = pt(c, r);
        add(p[0], p[1], c.axis === 'y' ? 'x-intercept' : 'y-intercept');
      }
      // extrema (of the dependent variable)
      const us = Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
      const vs = us.map((u) => c.f(u));
      const span = c.axis === 'y' ? fr.ymax - fr.ymin : fr.xmax - fr.xmin;
      const extremumKind = (isMax: boolean) =>
        c.axis === 'y' ? (isMax ? 'maximum' : 'minimum') : isMax ? 'rightmost point' : 'leftmost point';
      if (c.df) {
        // where the exact derivative changes sign: works at any zoom, even where f looks flat
        const ds = us.map((u) => c.df!(u));
        for (let i = 0; i < n; i++) {
          const d0 = ds[i],
            d1 = ds[i + 1];
          if (!Number.isFinite(d0) || !Number.isFinite(d1)) continue;
          const isMax = d0 > 0 && d1 <= 0;
          const isMin = d0 < 0 && d1 >= 0;
          if (!isMax && !isMin) continue;
          const sign = isMax ? 1 : -1;
          const u = extremumAt(c, us[i], us[i + 1], sign);
          const v = c.f(u);
          // must be a real peak of a continuous curve, not a pole or jump (e.g. 1/x² at 0)
          const near = isMax ? Math.max(vs[i], vs[i + 1]) : Math.min(vs[i], vs[i + 1]);
          if (!Number.isFinite(v) || !Number.isFinite(near) || Math.abs(v - near) > span * 0.05) continue;
          const P = pt(c, u);
          add(P[0], P[1], extremumKind(isMax));
        }
      } else {
        for (let i = 1; i < n; i++) {
          const p = vs[i - 1],
            q = vs[i],
            r = vs[i + 1];
          if (!Number.isFinite(p) || !Number.isFinite(q) || !Number.isFinite(r) || q === r) continue;
          const isMax = q > p && q >= r;
          const isMin = q < p && q <= r;
          if (!isMax && !isMin) continue;
          const u = extremumAt(c, us[i - 1], us[i + 1], isMax ? 1 : -1);
          const v = c.f(u);
          if (Math.abs(v - q) > span * 0.05) continue; // cusp of a discontinuity
          const P = pt(c, u);
          add(P[0], P[1], extremumKind(isMax));
        }
      }
      // intersections with other 1-D curves and with implicit curves / inequality boundaries
      for (const d of otherC1) {
        const h =
          d.axis === c.axis
            ? (u: number) => c.f(u) - d.f(u)
            : (u: number) => {
                const [x, y] = pt(c, u);
                return c.axis === 'y' ? x - d.f(y) : y - d.f(x);
              };
        for (const r of roots(h, a, b, n)) {
          const p = pt(c, r);
          add(p[0], p[1], 'intersection');
        }
      }
      for (const d of otherCI) {
        for (const r of roots((u) => {
          const [x, y] = pt(c, u);
          return d.F(x, y);
        }, a, b, n)) {
          const p = pt(c, r);
          add(p[0], p[1], 'intersection');
        }
      }
    }

    for (const C of mine.ci) {
      // axis intercepts of an implicit curve / inequality boundary
      if (fr.ymin < 0 && fr.ymax > 0) for (const r of roots((x) => C.F(x, 0), fr.xmin, fr.xmax, samples('y'))) add(r, 0, 'x-intercept');
      if (fr.xmin < 0 && fr.xmax > 0) for (const r of roots((y) => C.F(0, y), fr.ymin, fr.ymax, samples('x'))) add(0, r, 'y-intercept');
      // intersections with other 1-D curves
      for (const d of otherC1) {
        const [a, b] = range(d.axis);
        for (const r of roots((u) => {
          const [x, y] = pt(d, u);
          return C.F(x, y);
        }, a, b, samples(d.axis))) {
          const p = pt(d, r);
          add(p[0], p[1], 'intersection');
        }
      }
    }
  }

  // ---------- overlay ----------
  private renderOverlay() {
    const { octx: ctx, dpr, W, H } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const fr = this.frame();
    const th = this.theme;
    for (const p of this.pois) {
      const x = toSX(fr, p.x);
      const y = toSY(fr, p.y);
      if (x < -5 || x > W + 5 || y < -5 || y > H + 5) continue;
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = th.poi;
      ctx.fill();
    }
    const labelAt = (wx: number, wy: number, color: string, kind?: string) => {
      const x = toSX(fr, wx);
      const y = toSY(fr, wy);
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = th.bg;
      ctx.stroke();
      const text = `(${formatNumber(wx, 5)}, ${formatNumber(wy, 5)})`;
      ctx.font = '500 13px Inter, system-ui, sans-serif';
      const tw = ctx.measureText(text).width;
      const kw = kind ? ctx.measureText(kind).width : 0;
      const bw = Math.max(tw, kw) + 14;
      const bh = kind ? 38 : 24;
      let bx = x + 10;
      let by = y - bh - 8;
      if (bx + bw > W - 4) bx = x - bw - 10;
      if (by < 4) by = y + 10;
      ctx.fillStyle = th.bg;
      ctx.strokeStyle = th.major;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 6);
      ctx.fill();
      ctx.stroke();
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      if (kind) {
        ctx.fillStyle = th.poi;
        ctx.font = '500 11px Inter, system-ui, sans-serif';
        ctx.fillText(kind, bx + 7, by + 11);
        ctx.font = '500 13px Inter, system-ui, sans-serif';
        ctx.fillStyle = th.fg;
        ctx.fillText(text, bx + 7, by + 27);
      } else {
        ctx.fillStyle = th.fg;
        ctx.fillText(text, bx + 7, by + bh / 2);
      }
    };
    for (const p of this.pinned) labelAt(p.x, p.y, th.poi, p.kind);
    if (this.hoverPoi) labelAt(this.hoverPoi.x, this.hoverPoi.y, th.poi, this.hoverPoi.kind);
    if (this.trace) labelAt(this.trace.wx, this.trace.wy, this.colorOf(this.trace.graph.style));
    if (this.hoverPt && this.mode !== 'drag') labelAt(this.hoverPt.x, this.hoverPt.y, this.colorOf(this.hoverPt.graph.style));
    if (this.mode === 'drag' && this.hoverPt) labelAt(this.hoverPt.x, this.hoverPt.y, this.colorOf(this.hoverPt.graph.style));
  }

  // ---------- hit testing ----------
  private nearestCurve(sx: number, sy: number, maxDist: number): TraceTarget | null {
    const fr = this.frame();
    let best: TraceTarget | null = null;
    let bd = maxDist;
    for (const c of this.curves) {
      const g = c.graph;
      // exact evaluation for explicit graphs
      if (g.kind === 'explicit' && g.axis === 'y') {
        const wx = fromSX(fr, sx);
        const v = g.list ? g.fn(wx)[c.sub] : g.fn(wx);
        if (Number.isFinite(v)) {
          const py = toSY(fr, v);
          const d = Math.abs(py - sy);
          if (d < bd) {
            bd = d;
            best = { graph: g, sub: c.sub, sx, sy: py, wx, wy: v };
          }
        }
      }
      for (const l of c.lines) {
        for (let k = 0; k + 3 < l.length; k += 2) {
          const ax = l[k],
            ay = l[k + 1],
            bx = l[k + 2],
            by = l[k + 3];
          const dx = bx - ax,
            dy = by - ay;
          const len2 = dx * dx + dy * dy;
          let t = len2 ? ((sx - ax) * dx + (sy - ay) * dy) / len2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const px = ax + t * dx,
            py = ay + t * dy;
          const d = Math.hypot(px - sx, py - sy);
          if (d < bd) {
            bd = d;
            best = { graph: g, sub: c.sub, sx: px, sy: py, wx: fromSX(fr, px), wy: fromSY(fr, py) };
          }
        }
      }
    }
    return best;
  }

  /** Trace point on y = f(x) (or x = f(y)) under the pointer, with a clean independent coordinate */
  private traceExplicit(g: Graph, sub: number, sx: number, sy: number): TraceTarget {
    const fr = this.frame();
    const ux = (fr.xmax - fr.xmin) / fr.W;
    const uy = (fr.ymax - fr.ymin) / fr.H;
    const f = (u: number): number => {
      const r = (g as Extract<Graph, { kind: 'explicit' }>).fn(u);
      return (g as Extract<Graph, { kind: 'explicit' }>).list ? r[sub] : r;
    };
    if (g.kind === 'explicit' && g.axis === 'x') {
      const wy = niceAt(fromSY(fr, sy), uy);
      const wx = cleanValue(f(wy), wy, fr.xmax - fr.xmin);
      return { graph: g, sub, sx: toSX(fr, wx), sy: toSY(fr, wy), wx, wy };
    }
    const wx = niceAt(fromSX(fr, sx), ux);
    const wy = cleanValue(f(wx), wx, fr.ymax - fr.ymin);
    return { graph: g, sub, sx: toSX(fr, wx), sy: toSY(fr, wy), wx, wy };
  }

  /** Clean the coordinates of a trace point found on a drawn curve (implicit, parametric, polar) */
  private tidyTrace(t: TraceTarget): TraceTarget {
    const fr = this.frame();
    const wx = niceAt(t.wx, (fr.xmax - fr.xmin) / fr.W);
    const wy = niceAt(t.wy, (fr.ymax - fr.ymin) / fr.H);
    return { ...t, wx, wy, sx: toSX(fr, wx), sy: toSY(fr, wy) };
  }

  private nearestPoint(sx: number, sy: number, maxDist: number, draggableOnly: boolean) {
    const fr = this.frame();
    let best: { graph: Graph; idx: number; x: number; y: number } | null = null;
    let bd = maxDist;
    for (const pd of this.pointsDrawn) {
      if (draggableOnly && !(pd.graph.kind === 'points' && pd.graph.drag)) continue;
      pd.pts.forEach((p, idx) => {
        const d = Math.hypot(toSX(fr, p[0]) - sx, toSY(fr, p[1]) - sy);
        if (d < bd) {
          bd = d;
          best = { graph: pd.graph, idx, x: p[0], y: p[1] };
        }
      });
    }
    return best as { graph: Graph; idx: number; x: number; y: number } | null;
  }

  private nearestPoi(sx: number, sy: number): POI | null {
    const fr = this.frame();
    let best: POI | null = null;
    let bd = 10;
    for (const p of this.pois) {
      const d = Math.hypot(toSX(fr, p.x) - sx, toSY(fr, p.y) - sy);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  /** Snap a dragged coordinate to a sensible precision */
  private snap(v: number, axis: 'x' | 'y'): number {
    const fr = this.frame();
    const unitsPerPx = axis === 'x' ? (fr.xmax - fr.xmin) / fr.W : (fr.ymax - fr.ymin) / fr.H;
    const { xs, ys } = this.steps(fr);
    const minor = axis === 'x' ? xs[0] / xs[1] : ys[0] / ys[1];
    const g = Math.round(v / minor) * minor;
    if (Math.abs(g - v) / unitsPerPx < 6) return Number(g.toPrecision(12));
    const q = Math.pow(10, Math.floor(Math.log10(unitsPerPx)));
    return Number((Math.round(v / q) * q).toPrecision(12));
  }

  // ---------- events ----------
  private local(e: PointerEvent | WheelEvent | MouseEvent) {
    const r = this.overlay.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  zoomAt(sx: number, sy: number, factor: number) {
    const fr = this.frame();
    this.zoomFrom(this.vp, fromSX(fr, sx), fromSY(fr, sy), sx, sy, factor);
  }

  /**
   * Scale `base` by `factor` so the world point (wx, wy) ends up under the screen point (sx, sy).
   * Wheel, buttons and pinch share this, and with it the zoom limits.
   */
  private zoomFrom(base: Viewport, wx: number, wy: number, sx: number, sy: number, factor: number) {
    const nw = (base.xmax - base.xmin) * factor;
    const nh = (base.ymax - base.ymin) * factor;
    if (!(nw >= 1e-12 && nw <= 1e14)) return;
    const nx = wx - (sx / this.W) * nw;
    const ny = wy - ((this.H - sy) / this.H) * nh;
    this.vp = { xmin: nx, xmax: nx + nw, ymin: ny, ymax: ny + nh };
    this.interacting();
    this.invalidate();
    this.cb.onViewportChange(this.vp);
  }

  zoomCenter(factor: number) {
    this.zoomAt(this.W / 2, this.H / 2, factor);
  }

  private bindEvents() {
    const ov = this.overlay;
    ov.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.settings.lockViewport) return;
      const p = this.local(e);
      const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
      const factor = Math.exp(dy * (e.ctrlKey ? 0.01 : 0.0018));
      this.zoomAt(p.x, p.y, factor);
    }, { passive: false });

    ov.addEventListener('pointerdown', (e) => {
      ov.setPointerCapture(e.pointerId);
      const p = this.local(e);
      this.pointers.set(e.pointerId, p);
      this.downAt = { x: p.x, y: p.y, t: performance.now() };
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        // a second finger ends any one-finger trace
        this.trace = null;
        this.invalidateOverlay();
        if (this.settings.lockViewport) {
          this.mode = 'none';
          return;
        }
        this.mode = 'pinch';
        this.pinchStart = { d: Math.hypot(a.x - b.x, a.y - b.y), vp: { ...this.vp }, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
        return;
      }
      const touch = e.pointerType === 'touch';
      const pt = this.nearestPoint(p.x, p.y, touch ? 24 : 14, true);
      if (pt && pt.graph.kind === 'points' && pt.graph.drag) {
        this.mode = 'drag';
        this.dragInfo = { spec: pt.graph.drag, graph: pt.graph, moved: false };
        this.hoverPt = pt;
        this.invalidateOverlay();
        return;
      }
      const poi = this.nearestPoi(p.x, p.y);
      if (poi) {
        const i = this.pinned.indexOf(poi);
        if (i >= 0) this.pinned.splice(i, 1);
        else this.pinned.push(poi);
        this.mode = 'none';
        this.invalidateOverlay();
        return;
      }
      const t = this.nearestCurve(p.x, p.y, touch ? 20 : 10);
      const ptAny = this.nearestPoint(p.x, p.y, touch ? 20 : 10, false);
      if (t || ptAny) {
        this.mode = 'trace';
        this.trace = t && (t.graph.kind === 'explicit' ? this.traceExplicit(t.graph, t.sub, p.x, p.y) : this.tidyTrace(t));
        if (ptAny && (!t || Math.hypot(toSX(this.frame(), ptAny.x) - p.x, toSY(this.frame(), ptAny.y) - p.y) < 8)) {
          this.trace = { graph: ptAny.graph, sub: 0, sx: p.x, sy: p.y, wx: ptAny.x, wy: ptAny.y };
        }
        const id = this.trace!.graph.itemId;
        if (this.selected !== id) {
          this.selected = id;
          this.pinned = [];
          this.cb.onSelect(id);
          this.invalidatePois();
        }
        this.invalidateOverlay();
        return;
      }
      this.mode = this.settings.lockViewport ? 'none' : 'pan';
      ov.style.cursor = this.mode === 'pan' ? 'grabbing' : '';
    });

    ov.addEventListener('pointermove', (e) => {
      const p = this.local(e);
      const prev = this.pointers.get(e.pointerId);
      if (prev) this.pointers.set(e.pointerId, p);
      if (this.mode === 'pinch' && this.pinchStart && this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const s = this.pinchStart;
        // the world point under the fingers' starting midpoint follows their current midpoint
        const fr0 = { ...s.vp, W: this.W, H: this.H };
        this.zoomFrom(s.vp, fromSX(fr0, s.cx), fromSY(fr0, s.cy), (a.x + b.x) / 2, (a.y + b.y) / 2, s.d / Math.max(d, 1));
        return;
      }
      if (this.mode === 'pan' && prev) {
        const fr = this.frame();
        const dx = ((p.x - prev.x) / fr.W) * (fr.xmax - fr.xmin);
        const dy = ((p.y - prev.y) / fr.H) * (fr.ymax - fr.ymin);
        this.vp = { xmin: this.vp.xmin - dx, xmax: this.vp.xmax - dx, ymin: this.vp.ymin + dy, ymax: this.vp.ymax + dy };
        this.interacting();
        this.invalidate();
        this.cb.onViewportChange(this.vp);
        return;
      }
      if (this.mode === 'drag' && this.dragInfo) {
        // ignore jitter: a click (or the first click of a double-click) must not rewrite the point
        if (!this.dragInfo.moved && this.downAt && Math.hypot(p.x - this.downAt.x, p.y - this.downAt.y) < 3) return;
        this.dragInfo.moved = true;
        const fr = this.frame();
        const spec = this.dragInfo.spec;
        let wx = fromSX(fr, p.x);
        let wy = fromSY(fr, p.y);
        wx = this.snap(wx, 'x');
        wy = this.snap(wy, 'y');
        this.cb.onDragPoint(spec, wx, wy, false);
        // dragging a point with typed-in coordinates rebuilds its graph: read the fresh one
        const fresh = this.graphs.find((g) => g.itemId === spec.itemId && g.kind === 'points') as Extract<Graph, { kind: 'points' }> | undefined;
        if (fresh) this.dragInfo.graph = fresh;
        const cur = (this.dragInfo.graph as Extract<Graph, { kind: 'points' }>).get();
        const idx = this.hoverPt?.idx ?? 0;
        const q = cur[idx] ?? [wx, wy];
        this.hoverPt = { graph: this.dragInfo.graph, idx, x: q[0], y: q[1] };
        this.invalidateOverlay();
        return;
      }
      if (this.mode === 'trace' && this.trace) {
        const g = this.trace.graph;
        if (g.kind === 'explicit') {
          this.trace = this.traceExplicit(g, this.trace.sub, p.x, p.y);
        } else {
          // follow the same curve
          const c = this.curves.find((c) => c.graph === g && c.sub === this.trace!.sub);
          if (c) {
            const saved = this.curves;
            this.curves = [c];
            const t = this.nearestCurve(p.x, p.y, 1e9);
            this.curves = saved;
            if (t) this.trace = this.tidyTrace(t);
          }
        }
        this.invalidateOverlay();
        return;
      }
      // hover
      if (e.pointerType === 'mouse') {
        const pt = this.nearestPoint(p.x, p.y, 14, false);
        const poi = this.nearestPoi(p.x, p.y);
        const changed = pt?.graph !== this.hoverPt?.graph || pt?.idx !== this.hoverPt?.idx || poi !== this.hoverPoi;
        this.hoverPt = pt;
        this.hoverPoi = poi;
        if (changed) this.invalidateOverlay();
        const near = pt || poi || this.nearestCurve(p.x, p.y, 8);
        ov.style.cursor = pt && pt.graph.kind === 'points' && pt.graph.drag ? 'move' : near ? 'pointer' : '';
      }
    });

    const end = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      const p = this.local(e);
      if (this.mode === 'drag' && this.dragInfo && this.hoverPt && this.dragInfo.moved) {
        this.cb.onDragPoint(this.dragInfo.spec, this.hoverPt.x, this.hoverPt.y, true);
        this.hoverPt = null;
        this.invalidateOverlay();
      }
      if (this.mode === 'pan' && this.downAt && Math.hypot(p.x - this.downAt.x, p.y - this.downAt.y) < 4) {
        // click on empty space: deselect
        if (this.selected) {
          this.selected = null;
          this.pinned = [];
          this.cb.onSelect(null);
          this.invalidatePois();
        }
      }
      if (this.mode === 'trace') {
        this.trace = null;
        this.invalidateOverlay();
      }
      if (this.pointers.size === 0) {
        this.mode = 'none';
        this.dragInfo = null;
        this.pinchStart = null;
      }
      ov.style.cursor = '';
    };
    ov.addEventListener('pointerup', end);
    ov.addEventListener('pointercancel', end);
    // double-click a gray point of interest to keep it as a point in the expression list
    ov.addEventListener('dblclick', (e) => {
      const p = this.local(e);
      const poi = this.nearestPoi(p.x, p.y);
      if (!poi) return;
      e.preventDefault();
      this.cb.onAddPoint(poi);
    });
    ov.addEventListener('pointerleave', () => {
      if (this.mode === 'none' && (this.hoverPt || this.hoverPoi)) {
        this.hoverPt = null;
        this.hoverPoi = null;
        this.invalidateOverlay();
      }
    });
  }

  setSelected(id: string | null) {
    if (this.selected === id) return;
    this.selected = id;
    this.pinned = [];
    this.invalidatePois();
  }

  /** Render a high-res PNG data URL */
  exportPng(scale = 2): string {
    const prevDpr = this.dpr;
    const c = document.createElement('canvas');
    c.width = this.W * scale;
    c.height = this.H * scale;
    const savedCtx = this.ctx;
    this.ctx = c.getContext('2d')!;
    this.dpr = scale;
    this.render();
    this.ctx = savedCtx;
    this.dpr = prevDpr;
    this.invalidate();
    return c.toDataURL('image/png');
  }
}
