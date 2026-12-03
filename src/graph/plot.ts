// Sampling algorithms that turn functions into screen-space geometry.

export interface Frame {
  xmin: number;
  xmax: number;
  ymin: number;
  ymax: number;
  W: number;
  H: number;
}

export type Polyline = number[]; // flat [x0,y0,x1,y1,...] in screen px

const CLAMP = 1e5;
const clampPx = (v: number) => (v > CLAMP ? CLAMP : v < -CLAMP ? -CLAMP : v);

export function toSX(f: Frame, x: number) {
  return ((x - f.xmin) / (f.xmax - f.xmin)) * f.W;
}
export function toSY(f: Frame, y: number) {
  return f.H - ((y - f.ymin) / (f.ymax - f.ymin)) * f.H;
}
export function fromSX(f: Frame, sx: number) {
  return f.xmin + (sx / f.W) * (f.xmax - f.xmin);
}
export function fromSY(f: Frame, sy: number) {
  return f.ymin + ((f.H - sy) / f.H) * (f.ymax - f.ymin);
}

/**
 * Multiples k of `step` with min ≤ k·step ≤ max (grid lines and axis labels). Far from the origin
 * k can grow past where k + 1 === k, so the list also stops there and at `limit` entries.
 */
export function gridTicks(min: number, max: number, step: number, limit = 2000): number[] {
  const out: number[] = [];
  if (!(step > 0) || !Number.isFinite(min) || !Number.isFinite(max)) return out;
  for (let k = Math.ceil(min / step); k * step <= max; k++) {
    out.push(k);
    if (k + 1 === k || out.length >= limit) break;
  }
  return out;
}

/**
 * Adaptive sampling of an explicit function.
 * axis 'y': y = fn(x); axis 'x': x = fn(y).
 */
export function sampleExplicit(fn: (v: number) => number, fr: Frame, axis: 'x' | 'y', budget = 60000): Polyline[] {
  const indepPx = axis === 'y' ? fr.W : fr.H;
  const a = axis === 'y' ? fr.xmin : fr.ymin;
  const b = axis === 'y' ? fr.xmax : fr.ymax;
  // dependent axis mapping to px
  const depMin = axis === 'y' ? fr.ymin : fr.xmin;
  const depMax = axis === 'y' ? fr.ymax : fr.xmax;
  const depPx = axis === 'y' ? fr.H : fr.W;
  const dScale = depPx / (depMax - depMin);
  const uScale = indepPx / (b - a);
  const dp = (v: number) => (v - depMin) * dScale; // dependent px (increasing with value)
  const out: Polyline[] = [];
  let cur: Polyline | null = null;
  let evals = 0;
  const f = (u: number) => {
    evals++;
    const v = fn(u);
    return typeof v === 'number' ? v : NaN;
  };
  const emit = (u: number, v: number) => {
    const pu = (u - a) * uScale;
    const pv = clampPx(dp(v));
    if (!cur) {
      cur = [];
      out.push(cur);
    }
    if (axis === 'y') cur.push(pu, depPx - pv);
    else cur.push(pv, indepPx - pu);
  };
  const brk = () => {
    if (cur && cur.length < 4) out.pop();
    cur = null;
  };
  const MAXD = 14;
  const margin = depPx * 2;
  const seg = (ua: number, va: number, ub: number, vb: number, d: number) => {
    const fa = Number.isFinite(va);
    const fb = Number.isFinite(vb);
    if (!fa && !fb) {
      // look for small islands only at shallow depth
      if (d < 2 && evals < budget) {
        const um = (ua + ub) / 2;
        const vm = f(um);
        if (Number.isFinite(vm)) {
          seg(ua, va, um, vm, d + 1);
          seg(um, vm, ub, vb, d + 1);
          return;
        }
      }
      brk();
      return;
    }
    const um = (ua + ub) / 2;
    if (fa !== fb) {
      if (d < 18 && evals < budget) {
        const vm = f(um);
        seg(ua, va, um, vm, d + 1);
        seg(um, vm, ub, vb, d + 1);
      } else if (fa) brk();
      else {
        brk();
        emit(ub, vb);
      }
      return;
    }
    const pa = dp(va);
    const pb = dp(vb);
    // both far offscreen on the same side: accept without refinement
    if ((pa > depPx + margin && pb > depPx + margin) || (pa < -margin && pb < -margin)) {
      if (d > 0) {
        emit(ub, vb);
        return;
      }
      const vm = f(um);
      const pm = dp(vm);
      if (Number.isFinite(vm) && ((pm > depPx + margin && pa > depPx) || (pm < -margin && pa < 0))) {
        emit(ub, vb);
        return;
      }
    }
    const vm = f(um);
    if (!Number.isFinite(vm)) {
      if (d < MAXD && evals < budget) {
        seg(ua, va, um, vm, d + 1);
        seg(um, vm, ub, vb, d + 1);
      } else {
        brk();
        emit(ub, vb);
      }
      return;
    }
    const pm = dp(vm);
    const dev = Math.abs(pm - (pa + pb) / 2);
    if (dev < 0.35) {
      emit(ub, vb);
      return;
    }
    if (d >= MAXD || evals >= budget) {
      const jump = Math.abs(pb - pa);
      const r = Math.max(Math.abs(pm - pa), Math.abs(pb - pm)) / (jump || 1);
      if (jump > 4 && r > 0.95) {
        brk();
        emit(ub, vb);
      } else emit(ub, vb);
      return;
    }
    seg(ua, va, um, vm, d + 1);
    seg(um, vm, ub, vb, d + 1);
  };
  const N = Math.max(8, Math.ceil(indepPx / 3));
  const du = (b - a) / N;
  let u0 = a - du;
  let v0 = f(u0);
  if (Number.isFinite(v0)) emit(u0, v0);
  for (let i = 0; i <= N + 1; i++) {
    const u1 = a + i * du;
    const v1 = f(u1);
    seg(u0, v0, u1, v1, 0);
    u0 = u1;
    v0 = v1;
  }
  brk();
  return out;
}

/** Adaptive sampling of a parametric curve t -> [x,y] (world coords) */
export function sampleParam(fn: (t: number) => [number, number] | null, t0: number, t1: number, fr: Frame, n0 = 500, budget = 80000): Polyline[] {
  const out: Polyline[] = [];
  let cur: Polyline | null = null;
  let evals = 0;
  const P = (t: number): [number, number] | null => {
    evals++;
    const p = fn(t);
    if (!p) return null;
    const sx = toSX(fr, p[0]);
    const sy = toSY(fr, p[1]);
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) return null;
    return [clampPx(sx), clampPx(sy)];
  };
  const emit = (p: [number, number]) => {
    if (!cur) {
      cur = [];
      out.push(cur);
    }
    cur.push(p[0], p[1]);
  };
  const brk = () => {
    if (cur && cur.length < 4) out.pop();
    cur = null;
  };
  const MAXD = 14;
  const m = Math.max(fr.W, fr.H);
  const off = (p: [number, number]) => (p[0] < -m ? 1 : p[0] > fr.W + m ? 2 : 0) | (p[1] < -m ? 4 : p[1] > fr.H + m ? 8 : 0);
  const seg = (ta: number, pa: [number, number] | null, tb: number, pb: [number, number] | null, d: number) => {
    if (!pa && !pb) {
      brk();
      return;
    }
    const tm = (ta + tb) / 2;
    if (!pa || !pb) {
      if (d < 16 && evals < budget) {
        const pm = P(tm);
        seg(ta, pa, tm, pm, d + 1);
        seg(tm, pm, tb, pb, d + 1);
      } else if (pa) brk();
      else {
        brk();
        emit(pb!);
      }
      return;
    }
    const oa = off(pa);
    if (oa && oa & off(pb) && d > 0) {
      emit(pb);
      return;
    }
    const pm = P(tm);
    if (!pm) {
      if (d < MAXD && evals < budget) {
        seg(ta, pa, tm, pm, d + 1);
        seg(tm, pm, tb, pb, d + 1);
      } else {
        brk();
        emit(pb);
      }
      return;
    }
    const dx = pb[0] - pa[0];
    const dy = pb[1] - pa[1];
    const dist = Math.hypot(dx, dy);
    const dev = Math.hypot(pm[0] - (pa[0] + pb[0]) / 2, pm[1] - (pa[1] + pb[1]) / 2);
    if (dev < 0.35 && dist < 12) {
      emit(pb);
      return;
    }
    if (d >= MAXD || evals >= budget) {
      if (dist > 40) {
        brk();
        emit(pb);
      } else emit(pb);
      return;
    }
    seg(ta, pa, tm, pm, d + 1);
    seg(tm, pm, tb, pb, d + 1);
  };
  if (!(t1 > t0) || !Number.isFinite(t0) || !Number.isFinite(t1)) return out;
  const dt = (t1 - t0) / n0;
  let ta = t0;
  let pa = P(ta);
  if (pa) emit(pa);
  for (let i = 1; i <= n0; i++) {
    const tb = t0 + i * dt;
    const pb = P(tb);
    seg(ta, pa, tb, pb, 0);
    ta = tb;
    pa = pb;
  }
  brk();
  return out;
}

// ---------- marching squares ----------
interface Grid {
  cols: number;
  rows: number;
  cell: number;
  vals: Float64Array;
  xs: Float64Array;
  ys: Float64Array;
}

function makeGrid(F: (x: number, y: number) => number, fr: Frame, cell: number): Grid {
  const cols = Math.ceil(fr.W / cell);
  const rows = Math.ceil(fr.H / cell);
  const xs = new Float64Array(cols + 1);
  const ys = new Float64Array(rows + 1);
  for (let i = 0; i <= cols; i++) xs[i] = fromSX(fr, i * cell);
  for (let j = 0; j <= rows; j++) ys[j] = fromSY(fr, j * cell);
  const vals = new Float64Array((cols + 1) * (rows + 1));
  let k = 0;
  for (let j = 0; j <= rows; j++) {
    const y = ys[j];
    for (let i = 0; i <= cols; i++) {
      const v = F(xs[i], y);
      vals[k++] = typeof v === 'number' ? v : NaN;
    }
  }
  return { cols, rows, cell, vals, xs, ys };
}

/** Grids already evaluated during one render, by function (a region's fill and boundary share one) */
export type GridMemo = Map<(x: number, y: number) => number, { grid: Grid; es: EdgeSolver }>;

function gridFor(F: (x: number, y: number) => number, fr: Frame, cell: number, memo?: GridMemo) {
  let c = memo?.get(F);
  if (!c || c.grid.cell !== cell) {
    const grid = makeGrid(F, fr, cell);
    c = { grid, es: new EdgeSolver(grid, F) };
    memo?.set(F, c);
  }
  return c;
}

// segment table: for case index (TL=8,TR=4,BR=2,BL=1) list of edge pairs; edges: 0=top 1=right 2=bottom 3=left
const CASES: number[][][] = [
  [], [[3, 2]], [[2, 1]], [[3, 1]], [[0, 1]], [[3, 0], [2, 1]], [[0, 2]], [[3, 0]],
  [[3, 0]], [[0, 2]], [[3, 2], [0, 1]], [[0, 1]], [[3, 1]], [[2, 1]], [[3, 2]], [],
];

class EdgeSolver {
  hx: Float64Array; // crossing positions for horizontal edges (screen x), NaN = not computed, -Infinity = invalid
  vy: Float64Array;
  constructor(
    public g: Grid,
    public F: (x: number, y: number) => number,
  ) {
    const { cols, rows } = g;
    this.hx = new Float64Array(cols * (rows + 1)).fill(NaN);
    this.vy = new Float64Array((cols + 1) * rows).fill(NaN);
  }
  val(i: number, j: number) {
    return this.g.vals[j * (this.g.cols + 1) + i];
  }
  /** Solve along an edge between screen coords; returns parameter in [0,1] or -1 if invalid */
  solve(fa: number, fb: number, eval1: (s: number) => number): number {
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) return 0.5;
    let a = 0,
      b = 1,
      va = fa,
      vb = fb;
    let s = va / (va - vb);
    let side = 0;
    for (let it = 0; it < 6; it++) {
      const vs = eval1(s);
      if (!Number.isFinite(vs)) return -1;
      if (Math.abs(vs) < 1e-12) return s;
      if ((vs > 0) === (va > 0)) {
        a = s;
        va = vs;
        if (side === -1) vb /= 2;
        side = -1;
      } else {
        b = s;
        vb = vs;
        if (side === 1) va /= 2;
        side = 1;
      }
      s = a + (va / (va - vb)) * (b - a);
      if (!(s >= a && s <= b)) s = (a + b) / 2;
    }
    const vf = eval1(s);
    if (!(Math.abs(vf) <= 0.25 * Math.max(Math.abs(fa), Math.abs(fb)))) return -1;
    return s;
  }
  /** Horizontal edge between (i,j) and (i+1,j): returns screen x of crossing */
  h(i: number, j: number): number {
    const k = j * this.g.cols + i;
    let v = this.hx[k];
    if (Number.isNaN(v)) {
      const y = this.g.ys[j];
      const x0 = this.g.xs[i];
      const x1 = this.g.xs[i + 1];
      const s = this.solve(this.val(i, j), this.val(i + 1, j), (t) => this.F(x0 + t * (x1 - x0), y));
      v = s < 0 ? -Infinity : (i + s) * this.g.cell;
      this.hx[k] = v;
    }
    return v;
  }
  v(i: number, j: number): number {
    const k = j * (this.g.cols + 1) + i;
    let v = this.vy[k];
    if (Number.isNaN(v)) {
      const x = this.g.xs[i];
      const y0 = this.g.ys[j];
      const y1 = this.g.ys[j + 1];
      const s = this.solve(this.val(i, j), this.val(i, j + 1), (t) => this.F(x, y0 + t * (y1 - y0)));
      v = s < 0 ? -Infinity : (j + s) * this.g.cell;
      this.vy[k] = v;
    }
    return v;
  }
  /** returns [sx, sy] for edge e of cell (i,j) or null if invalid */
  edgePoint(i: number, j: number, e: number): [number, number] | null {
    const c = this.g.cell;
    let p: [number, number];
    switch (e) {
      case 0: {
        const x = this.h(i, j);
        if (x === -Infinity) return null;
        p = [x, j * c];
        break;
      }
      case 2: {
        const x = this.h(i, j + 1);
        if (x === -Infinity) return null;
        p = [x, (j + 1) * c];
        break;
      }
      case 3: {
        const y = this.v(i, j);
        if (y === -Infinity) return null;
        p = [i * c, y];
        break;
      }
      default: {
        const y = this.v(i + 1, j);
        if (y === -Infinity) return null;
        p = [(i + 1) * c, y];
      }
    }
    return p;
  }
  edgeId(i: number, j: number, e: number): number {
    const { cols, rows } = this.g;
    const H = cols * (rows + 1);
    switch (e) {
      case 0:
        return j * cols + i;
      case 2:
        return (j + 1) * cols + i;
      case 3:
        return H + j * (cols + 1) + i;
      default:
        return H + j * (cols + 1) + i + 1;
    }
  }
}

/** Implicit curve F(x,y)=0 → polylines (screen coords) */
export function marchImplicit(F: (x: number, y: number) => number, fr: Frame, cell = 4, memo?: GridMemo): Polyline[] {
  const { grid: g, es } = gridFor(F, fr, cell, memo);
  const { cols, rows, vals } = g;
  const W1 = cols + 1;
  // Crossing points live on grid edges. An edge is shared by at most two cells and each cell joins
  // it to one other edge, so every point has at most two neighbours (slots A and B).
  const E = cols * (rows + 1) + (cols + 1) * rows;
  const px = new Float64Array(E);
  const py = new Float64Array(E);
  const nbA = new Int32Array(E).fill(-1);
  const nbB = new Int32Array(E).fill(-1);
  const order: number[] = []; // points in the order they were first linked
  const attach = (a: number, b: number) => {
    if (nbA[a] < 0) {
      nbA[a] = b;
      order.push(a);
    } else nbB[a] = b;
  };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const tl = vals[j * W1 + i];
      const tr = vals[j * W1 + i + 1];
      const br = vals[(j + 1) * W1 + i + 1];
      const bl = vals[(j + 1) * W1 + i];
      if (!(Number.isFinite(tl) && Number.isFinite(tr) && Number.isFinite(br) && Number.isFinite(bl))) continue;
      const idx = (tl > 0 ? 8 : 0) | (tr > 0 ? 4 : 0) | (br > 0 ? 2 : 0) | (bl > 0 ? 1 : 0);
      if (idx === 0 || idx === 15) continue;
      let segs = CASES[idx];
      if (idx === 5 || idx === 10) {
        const c = F(fromSX(fr, (i + 0.5) * cell), fromSY(fr, (j + 0.5) * cell));
        const centerPos = c > 0;
        // idx 5: TR & BL positive (0101). If center positive, the positives connect: separate TL and BR
        if (idx === 5) segs = centerPos ? [[0, 3], [2, 1]] : [[0, 1], [3, 2]];
        else segs = centerPos ? [[0, 1], [3, 2]] : [[3, 0], [2, 1]];
      }
      for (const [e1, e2] of segs) {
        const p1 = es.edgePoint(i, j, e1);
        const p2 = es.edgePoint(i, j, e2);
        if (!p1 || !p2) continue;
        const id1 = es.edgeId(i, j, e1);
        const id2 = es.edgeId(i, j, e2);
        px[id1] = p1[0];
        py[id1] = p1[1];
        px[id2] = p2[0];
        py[id2] = p2[1];
        attach(id1, id2);
        attach(id2, id1);
      }
    }
  }
  // chain into polylines, walking each link once (usedA/usedB mark a point's two slots)
  const usedA = new Uint8Array(E);
  const usedB = new Uint8Array(E);
  const out: Polyline[] = [];
  const walk = (start: number) => {
    const line: Polyline = [px[start], py[start]];
    let cur = start;
    while (true) {
      let nxt: number;
      if (!usedA[cur]) {
        usedA[cur] = 1;
        nxt = nbA[cur];
      } else if (nbB[cur] >= 0 && !usedB[cur]) {
        usedB[cur] = 1;
        nxt = nbB[cur];
      } else break;
      // mark the same link from the other end
      if (nbA[nxt] === cur && !usedA[nxt]) usedA[nxt] = 1;
      else usedB[nxt] = 1;
      line.push(px[nxt], py[nxt]);
      cur = nxt;
      if (cur === start) break;
    }
    if (line.length >= 4) out.push(line);
  };
  // start from endpoints first (one neighbour) so open curves come out whole
  for (const id of order) if (nbB[id] < 0 && !usedA[id]) walk(id);
  for (const id of order) while (!usedA[id] || (nbB[id] >= 0 && !usedB[id])) walk(id);
  return out;
}

/** Fill region where G(x,y) > 0. Draws into the given path. */
export function fillRegion(ctx: CanvasRenderingContext2D, G: (x: number, y: number) => number, fr: Frame, cell = 4, memo?: GridMemo) {
  const { grid: g, es } = gridFor(G, fr, cell, memo);
  const { cols, rows, vals } = g;
  const W1 = cols + 1;
  const inside = (v: number) => v > 0;
  ctx.beginPath();
  for (let j = 0; j < rows; j++) {
    let runStart = -1;
    const flush = (end: number) => {
      if (runStart >= 0) {
        ctx.rect(runStart * cell, j * cell, (end - runStart) * cell, cell);
        runStart = -1;
      }
    };
    for (let i = 0; i < cols; i++) {
      const tl = vals[j * W1 + i];
      const tr = vals[j * W1 + i + 1];
      const br = vals[(j + 1) * W1 + i + 1];
      const bl = vals[(j + 1) * W1 + i];
      const a = inside(tl),
        b = inside(tr),
        c = inside(br),
        d = inside(bl);
      if (a && b && c && d) {
        if (runStart < 0) runStart = i;
        continue;
      }
      flush(i);
      if (!a && !b && !c && !d) continue;
      // polygon walk TL -> TR -> BR -> BL
      const corners: [number, number, boolean, number][] = [
        [i * cell, j * cell, a, tl],
        [(i + 1) * cell, j * cell, b, tr],
        [(i + 1) * cell, (j + 1) * cell, c, br],
        [i * cell, (j + 1) * cell, d, bl],
      ];
      // edge k joins corner k and k+1: 0 top, 1 right, 2 bottom, 3 left
      let first = true;
      for (let k = 0; k < 4; k++) {
        const [x, y, ins] = corners[k];
        if (ins) {
          if (first) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
          first = false;
        }
        const next = corners[(k + 1) % 4];
        if (ins !== next[2]) {
          let p = es.edgePoint(i, j, k);
          if (!p) {
            p = [(x + next[0]) / 2, (y + next[1]) / 2];
          }
          if (first) ctx.moveTo(p[0], p[1]);
          else ctx.lineTo(p[0], p[1]);
          first = false;
        }
      }
      ctx.closePath();
    }
    flush(cols);
  }
}

/** Fill for explicit inequalities: per-column spans between lower and upper bounds */
export function fillExplicitIneq(
  ctx: CanvasRenderingContext2D,
  bounds: { fn: (v: number) => number; side: 'lower' | 'upper' }[],
  fr: Frame,
  axis: 'x' | 'y',
  step = 2,
) {
  const indepPx = axis === 'y' ? fr.W : fr.H;
  const BIG = 1e5;
  ctx.beginPath();
  let top: number[] = [];
  let bot: number[] = [];
  const flush = () => {
    if (top.length >= 4) {
      if (axis === 'y') {
        ctx.moveTo(top[0], top[1]);
        for (let k = 2; k < top.length; k += 2) ctx.lineTo(top[k], top[k + 1]);
        for (let k = bot.length - 2; k >= 0; k -= 2) ctx.lineTo(bot[k], bot[k + 1]);
      } else {
        ctx.moveTo(top[0], top[1]);
        for (let k = 2; k < top.length; k += 2) ctx.lineTo(top[k], top[k + 1]);
        for (let k = bot.length - 2; k >= 0; k -= 2) ctx.lineTo(bot[k], bot[k + 1]);
      }
      ctx.closePath();
    }
    top = [];
    bot = [];
  };
  for (let s = -step; s <= indepPx + step; s += step) {
    const u = axis === 'y' ? fromSX(fr, s) : fromSY(fr, s);
    let lo = -Infinity;
    let hi = Infinity;
    let ok = true;
    for (const b of bounds) {
      const v = b.fn(u);
      if (typeof v !== 'number' || Number.isNaN(v)) {
        ok = false;
        break;
      }
      if (b.side === 'lower') lo = Math.max(lo, v);
      else hi = Math.min(hi, v);
    }
    if (!ok || !(lo < hi)) {
      flush();
      continue;
    }
    if (axis === 'y') {
      const pyHi = hi === Infinity ? -BIG : Math.max(-BIG, toSY(fr, hi));
      const pyLo = lo === -Infinity ? BIG : Math.min(BIG, toSY(fr, lo));
      top.push(s, pyHi);
      bot.push(s, pyLo);
    } else {
      const pxHi = hi === Infinity ? BIG : Math.min(BIG, toSX(fr, hi));
      const pxLo = lo === -Infinity ? -BIG : Math.max(-BIG, toSX(fr, lo));
      top.push(pxHi, s);
      bot.push(pxLo, s);
    }
  }
  flush();
}
