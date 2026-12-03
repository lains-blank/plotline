// Engine: turns the list of items into evaluated values and plottable graphs.
import { MathError, Node, Stmt } from './math/ast';
import { CompiledFn, compileNode, Env, LocalSpec, RESERVED, CONSTANTS } from './math/compile';
import { freeNames, subst } from './math/deriv';
import { formatValue } from './math/format';
import { FUNCTION_SET, displayName } from './math/names';
import { parse } from './math/parser';
import { regModel } from './math/regmodels';
import * as R from './math/runtime';
import type { ExprItem, Item, Settings, Style, TableItem } from './types';

export type Pt = [number, number];

export interface DragCoord {
  kind: 'lit' | 'var';
  name?: string;
}
export interface DragSpec {
  itemId: string;
  prefix: string; // latex prefix such as "A=" for literal rewrites
  x: DragCoord | null;
  y: DragCoord | null;
}

interface GBase {
  itemId: string;
  colId?: string;
  style: Style;
}
export type Graph = GBase &
  (
    | { kind: 'explicit'; axis: 'x' | 'y'; fn: (v: number) => any; list: boolean; /** exact derivative, for maxima/minima */ dfn?: (v: number) => any }
    | {
        kind: 'ineq';
        axis: 'x' | 'y';
        bounds: { fn: (v: number) => number; dfn?: (v: number) => number; side: 'lower' | 'upper'; strict: boolean }[];
      }
    | { kind: 'implicit'; fn: (x: number, y: number) => any; list: boolean; strict?: boolean }
    | { kind: 'region'; margin: (x: number, y: number) => number; bounds: { fn: (x: number, y: number) => number; strict: boolean }[] }
    | { kind: 'param'; fn: (t: number) => any; list: boolean; range: () => [number, number] }
    | { kind: 'polar'; fn: (t: number) => any; list: boolean; range: () => [number, number] }
    | { kind: 'points'; get: () => Pt[]; drag?: DragSpec }
    | { kind: 'polygon'; get: () => Pt[] }
  );

export interface RegressionOut {
  params: { name: string; value: number }[];
  r2: number | null;
  n: number;
}

export interface ColOut {
  values: number[];
  computed: boolean;
  error?: string;
}

export interface ItemOutput {
  error?: string;
  missing?: string[];
  value?: string;
  slider?: { name: string; value: number };
  regression?: RegressionOut;
  domainVar?: 't' | 'theta';
  defines?: string;
  cols?: Record<string, ColOut>;
  canTable?: { fn: string; name: string };
  isPointDef?: boolean;
}

type Cached = { stmt?: Stmt; err?: string };

const isNum = (n: Node): number | null => {
  if (n.t === 'num') return n.v;
  if (n.t === 'neg' && n.a.t === 'num') return -n.a.v;
  return null;
};

function allNames(n: Node): Set<string> {
  const { vars, calls } = freeNames(n);
  for (const c of calls) if (!FUNCTION_SET.has(c)) vars.add(c);
  return vars;
}

interface Def {
  itemId: string;
  names: string[];
  deps: Set<string>;
  run: () => void; // compile + first evaluation
}

export class Engine {
  V: Record<string, unknown> = {};
  env: Env = { globals: new Map(), funcs: new Map(), deg: false };
  outputs = new Map<string, ItemOutput>();
  graphs: Graph[] = [];
  /** re-evaluation steps (in dependency order) for cheap slider updates */
  private evaluators: (() => void)[] = [];
  private parseCache = new Map<string, Cached>();
  /** last fit per regression: parameters, a fingerprint of the data it was fitted to, and its SSR */
  private regCache = new Map<string, { p: number[]; sig: string; ssr: number }>();
  sliderNames = new Map<string, string>(); // var name -> item id
  definedBy = new Map<string, string>();

  parse(latex: string): Cached {
    let c = this.parseCache.get(latex);
    if (!c) {
      try {
        c = { stmt: parse(latex) };
      } catch (e) {
        c = { err: (e as Error).message };
      }
      if (this.parseCache.size > 5000) this.parseCache.clear();
      this.parseCache.set(latex, c);
    }
    return c;
  }

  out(id: string): ItemOutput {
    let o = this.outputs.get(id);
    if (!o) this.outputs.set(id, (o = {}));
    return o;
  }

  /** Full rebuild from document items */
  build(items: Item[], settings: Settings) {
    this.V = {};
    this.env = { globals: new Map(), funcs: new Map(), deg: settings.degrees };
    this.outputs = new Map();
    this.graphs = [];
    this.evaluators = [];
    this.sliderNames = new Map();
    this.definedBy = new Map();
    const defs: Def[] = [];
    const graphItems: { item: ExprItem; stmt: Stmt }[] = [];
    const regItems: { item: ExprItem; lhs: Node; rhs: Node }[] = [];
    const nameCount = new Map<string, string[]>();
    const addName = (n: string, id: string) => {
      const l = nameCount.get(n) ?? [];
      l.push(id);
      nameCount.set(n, l);
    };

    // ---- pass 1: parse and classify ----
    for (const item of items) {
      if (item.type === 'note') continue;
      if (item.type === 'table') {
        this.prepTable(item, defs, addName);
        continue;
      }
      const o = this.out(item.id);
      if (!item.latex.trim()) continue;
      const p = this.parse(item.latex);
      if (p.err) {
        if (p.err !== 'empty') o.error = p.err;
        continue;
      }
      const stmt = p.stmt!;
      if (stmt.kind === 'rel' && stmt.ops.length === 1 && stmt.ops[0] === '=') {
        const [lhs, rhs] = stmt.items;
        if (lhs.t === 'id' && !RESERVED.has(lhs.name) && !CONSTANTS.has(lhs.name)) {
          addName(lhs.name, item.id);
          defs.push(this.varDef(item, lhs.name, rhs));
          continue;
        }
        if (
          lhs.t === 'call' &&
          !lhs.prime &&
          !lhs.power &&
          !FUNCTION_SET.has(lhs.name) &&
          !RESERVED.has(lhs.name) &&
          lhs.args.length > 0 &&
          lhs.args.every((a) => a.t === 'id') &&
          new Set(lhs.args.map((a) => (a as { name: string }).name)).size === lhs.args.length
        ) {
          const params = lhs.args.map((a) => (a as { name: string }).name);
          addName(lhs.name, item.id);
          this.env.funcs.set(lhs.name, { name: lhs.name, params, body: rhs });
          defs.push(this.funcDef(item, lhs.name, params, rhs));
          continue;
        }
      }
      if (stmt.kind === 'reg') {
        regItems.push({ item, lhs: stmt.lhs, rhs: stmt.rhs });
        continue;
      }
      graphItems.push({ item, stmt });
    }

    // regressions: parameters are names not defined anywhere else
    for (const r of regItems) {
      const names = new Set([...allNames(r.lhs), ...allNames(r.rhs)]);
      const params = [...names].filter((n) => !nameCount.has(n) && !RESERVED.has(n) && !CONSTANTS.has(n) && !this.env.funcs.has(n));
      const deps = new Set([...names].filter((n) => !params.includes(n)));
      params.forEach((p) => addName(p, r.item.id));
      defs.push({ itemId: r.item.id, names: params, deps, run: () => this.regression(r.item, r.lhs, r.rhs, params) });
    }

    // duplicate definitions
    const broken = new Set<string>();
    for (const [name, ids] of nameCount) {
      if (ids.length > 1) {
        broken.add(name);
        for (const id of ids) this.out(id).error = `${displayName(name)} is defined more than once`;
      }
    }

    // ---- pass 2: evaluate definitions in dependency order ----
    const byName = new Map<string, Def>();
    for (const d of defs) for (const n of d.names) if (!broken.has(n)) byName.set(n, d);
    for (const n of broken) {
      this.env.globals.set(n, 'n');
      this.V[n] = NaN;
      this.env.funcs.delete(n);
    }
    const state = new Map<Def, number>();
    const visit = (d: Def, stack: Def[]): boolean => {
      const s = state.get(d);
      if (s === 2) return true;
      if (s === 1) {
        const cyc = stack.slice(stack.indexOf(d));
        for (const c of cyc) {
          state.set(c, 2);
          this.out(c.itemId).error = 'Circular definition';
          for (const n of c.names) {
            this.env.globals.set(n, 'n');
            this.V[n] = NaN;
            this.env.funcs.delete(n);
          }
        }
        return false;
      }
      state.set(d, 1);
      stack.push(d);
      for (const dep of d.deps) {
        const dd = byName.get(dep);
        if (dd && dd !== d) {
          if (!visit(dd, stack)) {
            if (state.get(d) === 2) {
              stack.pop();
              return false;
            }
          }
        } else if (dd === d && d.names.length === 1 && this.env.funcs.get(dep) === undefined) {
          // self-reference in a variable
          this.out(d.itemId).error = `${displayName(dep)} can't be defined in terms of itself`;
          state.set(d, 2);
          stack.pop();
          for (const n of d.names) {
            this.env.globals.set(n, 'n');
            this.V[n] = NaN;
          }
          return false;
        }
      }
      stack.pop();
      if (state.get(d) === 2) return true; // marked by cycle
      state.set(d, 2);
      if (d.names.some((n) => broken.has(n)) && d.names.length === 1) return true;
      try {
        d.run();
      } catch (e) {
        const o = this.out(d.itemId);
        if (!o.error) {
          o.error = (e as Error).message;
          if (e instanceof MathError && e.missing) o.missing = e.missing.filter((m) => !RESERVED.has(m) && m !== 't');
        }
        for (const n of d.names) {
          if (!this.env.funcs.has(n)) {
            this.env.globals.set(n, 'n');
            this.V[n] = NaN;
          }
        }
      }
      return true;
    };
    for (const d of defs) visit(d, []);

    // ---- pass 3: graphs & evaluations ----
    for (const item of items) {
      if (item.type === 'table') {
        try {
          this.tableGraphs(item);
        } catch (e) {
          console.error(e);
        }
      }
    }
    for (const { item, stmt } of graphItems) {
      try {
        this.graphItem(item, stmt);
      } catch (e) {
        const o = this.out(item.id);
        o.error = (e as Error).message;
        if (e instanceof MathError && e.missing) o.missing = e.missing.filter((m) => !RESERVED.has(m) && m !== 't');
      }
    }
    // order graphs by item order
    const order = new Map(items.map((it, i) => [it.id, i]));
    this.graphs.sort((a, b) => (order.get(a.itemId) ?? 0) - (order.get(b.itemId) ?? 0));
  }

  /** Re-evaluate values after slider changes (compiled code is reused) */
  refresh() {
    for (const ev of this.evaluators) {
      try {
        ev();
      } catch {
        /* errors were reported at build time */
      }
    }
  }

  setValue(name: string, v: number) {
    this.V[name] = v;
    const id = this.sliderNames.get(name);
    if (id) {
      const o = this.out(id);
      if (o.slider) o.slider.value = v;
    }
    this.refresh();
  }

  compile(node: Node, params: string[] = [], locals: LocalSpec[] = []): CompiledFn {
    return compileNode(node, this.env, params, locals, this.V);
  }

  /** Evaluate a constant latex expression (e.g. domain bounds, table cells) */
  evalConst(latex: string, fallback: number): number {
    if (!latex || !latex.trim()) return fallback;
    const p = this.parse(latex);
    if (!p.stmt || p.stmt.kind !== 'expr') return fallback;
    try {
      const c = this.compile(p.stmt.e);
      if (c.type !== 'n') return fallback;
      const v = c.fn();
      return Number.isFinite(v) ? v : fallback;
    } catch {
      return fallback;
    }
  }

  /** Exact derivative of a plotted expression with respect to its variable (undefined if it can't be built) */
  private derivOf(node: Node, iv: string): ((u: number) => any) | undefined {
    try {
      const c = this.compile({ t: 'deriv', v: iv, body: node }, [iv], [{ name: iv, code: iv }]);
      return c.type === 'n' || c.type === 'L' ? c.fn : undefined;
    } catch {
      return undefined;
    }
  }

  // ---------- definitions ----------
  private varDef(item: ExprItem, name: string, rhs: Node): Def {
    const deps = allNames(rhs);
    return {
      itemId: item.id,
      names: [name],
      deps,
      run: () => {
        const o = this.out(item.id);
        o.defines = name;
        const free = allNames(rhs);
        for (const r of ['x', 'y']) {
          if (free.has(r))
            throw new MathError(`Definitions can't use ${r}. Try a function like ${displayName(name)}(${r}) = …`);
        }
        const c = this.compile(rhs);
        this.env.globals.set(name, c.type);
        this.definedBy.set(name, item.id);
        const lit = isNum(rhs);
        const evaluate = () => {
          const v = c.fn();
          this.V[name] = v;
          if (lit === null && c.type !== 'p' && c.type !== 'P') o.value = formatValue(v, c.type);
        };
        if (lit !== null) {
          this.V[name] = lit;
          o.slider = { name, value: lit };
          this.sliderNames.set(name, item.id);
        } else {
          evaluate();
          this.evaluators.push(evaluate);
        }
        if (c.type === 'p' || c.type === 'P') {
          o.isPointDef = true;
          if (!item.hidden) {
            this.graphs.push({
              kind: 'points',
              itemId: item.id,
              style: item,
              get: () => (c.type === 'p' ? [this.V[name] as Pt] : (this.V[name] as Pt[])),
              drag: this.dragSpec(item.id, rhs, `${nameLatexOf(item.latex)}=`),
            });
          }
        }
      },
    };
  }

  private funcDef(item: ExprItem, name: string, params: string[], body: Node): Def {
    const deps = allNames(body);
    params.forEach((p) => deps.delete(p));
    return {
      itemId: item.id,
      names: [name],
      deps,
      run: () => {
        const o = this.out(item.id);
        o.defines = name;
        // validate body: only report undefined names
        try {
          this.compile(body, [], params.map((p) => ({ name: p, code: 'NaN' })));
        } catch (e) {
          if (e instanceof MathError && e.missing) throw e;
        }
        this.definedBy.set(name, item.id);
        if (params.length === 1 && (params[0] === 'x' || params[0] === 'y') && !item.hidden) {
          const v = params[0];
          const call: Node = { t: 'call', name, args: [{ t: 'id', name: v }], paren: true };
          const c = this.compile(call, [v], [{ name: v, code: v }]);
          if (c.type === 'n' || c.type === 'L') {
            this.graphs.push({ kind: 'explicit', axis: v === 'x' ? 'y' : 'x', fn: c.fn, dfn: this.derivOf(call, v), list: c.type === 'L', itemId: item.id, style: item });
            if (v === 'x' && c.type === 'n') o.canTable = { fn: name, name };
          }
        }
      },
    };
  }

  private regression(item: ExprItem, lhs: Node, rhs: Node, params: string[]) {
    const o = this.out(item.id);
    if (!params.length) throw new MathError('Nothing to fit: add a parameter such as m or b');
    const pjs = params.map((_, i) => `p${i}`);
    const locals = params.map((p, i) => ({ name: p, code: `p${i}` }));
    const resid = this.compile({ t: 'op', op: '-', a: lhs, b: rhs }, pjs, locals);
    if (resid.type !== 'L') throw new MathError('Regressions need lists, e.g. y₁ ~ mx₁ + b');
    const lhsC = this.compile(lhs, pjs, locals);
    const key = item.id + '|' + item.latex;
    const run = () => {
      const lhsVals = lhsC.type === 'L' ? (lhsC.fn(...params.map(() => 1)) as number[]) : null;
      // starting point from the model catalog (e.g. exponential from a fit of ln y)
      let guess: number[] | null = null;
      const model = item.regModel && regModel(item.regModel.kind);
      if (model?.guess) {
        const xs = this.V[item.regModel!.x];
        const ys = this.V[item.regModel!.y];
        if (Array.isArray(xs) && Array.isArray(ys)) {
          const g = model.guess(xs as number[], ys as number[]);
          if (g) guess = params.map((p) => g[p.split('_')[0]] ?? 1);
        }
      }
      // usable rows: data present and the model defined there (e.g. ln x needs x > 0)
      const probe = resid.fn(...(guess ?? params.map(() => 1))) as number[];
      const mask = probe.map((v, i) => (!lhsVals || Number.isFinite(lhsVals[i])) && Number.isFinite(v));
      const f = (p: number[]) => {
        const r = resid.fn(...p) as number[];
        const out: number[] = [];
        for (let i = 0; i < r.length; i++) if (mask[i]) out.push(r[i]);
        return out;
      };
      // fingerprint of the data: the residuals at the previous parameters
      const sigOf = (r: number[]) => {
        let a = 0,
          b = 0;
        for (let i = 0; i < r.length; i++) {
          a += r[i];
          b += r[i] * r[i] * (1 + (i % 7) * 1e-3);
        }
        return `${r.length}:${a}:${b}`;
      };
      const ssrOf = (p: number[]) => f(p).reduce((acc, v) => acc + v * v, 0);
      const prev = this.regCache.get(key);
      const prevOk = !!prev && prev.p.length === params.length;
      let best: { p: number[]; ssr: number } | null = null;
      /** residuals at best.p, when already computed */
      let rBest: number[] | null = null;
      if (prevOk) {
        const r = f(prev!.p);
        if (sigOf(r) === prev!.sig) {
          best = { p: prev!.p, ssr: prev!.ssr }; // nothing changed since the last fit
          rBest = r;
        }
      }
      if (!best) {
        // models linear in their parameters (lines, polynomials, logs) are solved exactly
        const exact = R.solveIfAffine(f, params.length);
        if (exact) best = { p: exact, ssr: ssrOf(exact) };
        else if (prevOk) {
          // data changed: refine the previous fit, and also try the data-based guess
          best = R.levenbergMarquardt(f, prev!.p);
          if (guess) {
            const g = R.levenbergMarquardt(f, guess);
            if (!(best.ssr <= g.ssr)) best = g;
          }
          if (!Number.isFinite(best.ssr)) best = null;
        }
        if (!best) {
          // first fit of a nonlinear model: try several starting points
          const starts: number[][] = [];
          if (guess) starts.push(guess);
          starts.push(params.map(() => 1), params.map(() => 0.5), params.map(() => -1), params.map(() => 0.1));
          let seed = 12345;
          const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 4 - 2;
          for (let k = 0; k < 4; k++) starts.push(params.map(() => rnd()));
          for (const s0 of starts) {
            const r = R.levenbergMarquardt(f, s0);
            if (!best || r.ssr < best.ssr) best = r;
            if (best.ssr < 1e-20) break;
          }
        }
      }
      if (best && !rBest) rBest = f(best.p);
      if (!best || !rBest || !Number.isFinite(best.ssr) || rBest.length === 0) {
        params.forEach((p) => (this.V[p] = NaN));
        o.regression = { params: params.map((p) => ({ name: p, value: NaN })), r2: null, n: 0 };
        o.error = model ? `Couldn't fit a ${model.label.toLowerCase()} model to this data` : "Couldn't fit this model to the data";
        return;
      }
      if (o.error?.startsWith("Couldn't fit")) o.error = undefined;
      this.cacheFit(key, { p: best.p, sig: sigOf(rBest), ssr: best.ssr });
      params.forEach((p, i) => (this.V[p] = best!.p[i]));
      let r2: number | null = null;
      const n = rBest.length;
      if (lhsVals) {
        const ys = lhsVals.filter((_, i) => mask[i]);
        const m = R.mean(ys);
        let sst = 0;
        for (const y of ys) sst += (y - m) * (y - m);
        r2 = sst > 0 ? 1 - best.ssr / sst : null;
      }
      o.regression = { params: params.map((p, i) => ({ name: p, value: best!.p[i] })), r2, n };
    };
    params.forEach((p) => this.env.globals.set(p, 'n'));
    run();
    this.evaluators.push(run);

    // model curve: y_1 ~ f(x_1) plots y = f(x)
    if (!item.hidden && lhs.t === 'id' && this.env.globals.get(lhs.name) === 'L') {
      const listVars = [...allNames(rhs)].filter((n) => this.env.globals.get(n) === 'L');
      if (listVars.length === 1) {
        const model = subst(rhs, new Map([[listVars[0], { t: 'id', name: 'x' } as Node]]));
        try {
          const c = this.compile(model, ['x'], [{ name: 'x', code: 'x' }]);
          if (c.type === 'n') this.graphs.push({ kind: 'explicit', axis: 'y', fn: c.fn, dfn: this.derivOf(model, 'x'), list: false, itemId: item.id, style: item });
        } catch {
          /* ignore */
        }
      }
    }
  }

  /** Remember a fit, keeping only the most recently used ones (each edit of a regression is a new key) */
  private cacheFit(key: string, fit: { p: number[]; sig: string; ssr: number }) {
    this.regCache.delete(key);
    this.regCache.set(key, fit);
    if (this.regCache.size > 100) this.regCache.delete(this.regCache.keys().next().value!);
  }

  // ---------- tables ----------
  private prepTable(t: TableItem, defs: Def[], addName: (n: string, id: string) => void) {
    const o = this.out(t.id);
    o.cols = {};
    for (const col of t.columns) {
      const p = this.parse(col.latex);
      if (p.err || !p.stmt) {
        o.cols[col.id] = { values: [], computed: false, error: p.err === 'empty' ? undefined : p.err };
        continue;
      }
      if (p.stmt.kind === 'expr' && p.stmt.e.t === 'id' && !RESERVED.has(p.stmt.e.name) && !CONSTANTS.has(p.stmt.e.name)) {
        const name = p.stmt.e.name;
        addName(name, t.id);
        // plain numbers (the common case, e.g. pasted data) skip parsing and compiling
        const PLAIN = /^\s*-?(\d+\.?\d*|\.\d+)\s*$/;
        const cellNodes: (Node | number | null)[] = col.values.map((v) => {
          if (!v.trim()) return null;
          if (PLAIN.test(v)) return Number(v);
          const c = this.parse(v);
          return c.stmt && c.stmt.kind === 'expr' ? c.stmt.e : { t: 'num', v: NaN };
        });
        const deps = new Set<string>();
        cellNodes.forEach((n) => n && typeof n !== 'number' && allNames(n).forEach((d) => deps.add(d)));
        const co: ColOut = { values: [], computed: false };
        o.cols[col.id] = co;
        defs.push({
          itemId: t.id,
          names: [name],
          deps,
          run: () => {
            const fns = cellNodes.map((n): number | (() => number) | null => {
              if (n === null || typeof n === 'number') return n;
              try {
                const c = this.compile(n);
                return c.type === 'n' ? c.fn : () => NaN;
              } catch {
                return () => NaN;
              }
            });
            // trailing empty cells are not part of the list
            let last = fns.length - 1;
            while (last >= 0 && fns[last] === null) last--;
            const evaluate = () => {
              const vals: number[] = new Array(last + 1);
              for (let i = 0; i <= last; i++) {
                const f = fns[i];
                vals[i] = f === null ? NaN : typeof f === 'number' ? f : f();
              }
              co.values = vals;
              this.V[name] = vals;
            };
            this.env.globals.set(name, 'L');
            this.definedBy.set(name, t.id);
            evaluate();
            this.evaluators.push(evaluate);
          },
        });
      } else {
        o.cols[col.id] = { values: [], computed: true };
      }
    }
  }

  private tableGraphs(t: TableItem) {
    const o = this.out(t.id);
    const cols = o.cols!;
    // computed columns
    for (const col of t.columns) {
      const co = cols[col.id];
      if (!co || !co.computed) continue;
      const p = this.parse(col.latex);
      if (!p.stmt || p.stmt.kind !== 'expr') {
        co.error = 'Column header must be an expression';
        continue;
      }
      try {
        const c = this.compile(p.stmt.e);
        if (c.type !== 'L' && c.type !== 'n') throw new MathError('Column must be a list of numbers');
        const evaluate = () => {
          const v = c.fn();
          co.values = c.type === 'L' ? v : [v];
        };
        evaluate();
        this.evaluators.push(evaluate);
      } catch (e) {
        co.error = (e as Error).message;
      }
    }
    const x = t.columns[0];
    if (!x) return;
    for (let k = 1; k < t.columns.length; k++) {
      const col = t.columns[k];
      if (col.hidden) continue;
      const co = cols[col.id];
      const xo = cols[x.id];
      if (!co || co.error || !xo) continue;
      this.graphs.push({
        kind: 'points',
        itemId: t.id,
        colId: col.id,
        style: col,
        get: () => {
          const xs = xo.values;
          const ys = co.values;
          const n = Math.min(xs.length, ys.length);
          const pts: Pt[] = [];
          for (let i = 0; i < n; i++) pts.push([xs[i], ys[i]]);
          return pts;
        },
      });
    }
  }

  // ---------- graphs ----------
  private dragSpec(itemId: string, n: Node, prefix: string): DragSpec | undefined {
    if (n.t !== 'tuple' || n.items.length !== 2) return undefined;
    const coord = (m: Node): DragCoord | null => {
      if (isNum(m) !== null) return { kind: 'lit' };
      if (m.t === 'id' && this.sliderNames.has(m.name)) return { kind: 'var', name: m.name };
      return null;
    };
    const x = coord(n.items[0]);
    const y = coord(n.items[1]);
    if (!x && !y) return undefined;
    // literal rewrites need the other coordinate to be representable
    if ((x?.kind === 'lit' && !y) || (y?.kind === 'lit' && !x)) return undefined;
    return { itemId, prefix, x, y };
  }

  private graphItem(item: ExprItem, stmt: Stmt) {
    const o = this.out(item.id);
    const push = (g: Graph) => {
      if (!item.hidden) this.graphs.push(g);
    };
    const base = { itemId: item.id, style: item as Style };
    const XY: LocalSpec[] = [
      { name: 'x', code: 'x' },
      { name: 'y', code: 'y' },
      { name: 'r', code: 'Math.hypot(x,y)' },
      { name: 'theta', code: 'Math.atan2(y,x)' },
    ];
    const domain = (dmin: number, dmax: number) => () =>
      [this.evalConst(item.domainMin ?? '', dmin), this.evalConst(item.domainMax ?? '', dmax)] as [number, number];

    if (stmt.kind === 'expr') {
      const e = stmt.e;
      const free = allNames(e);
      const hasX = free.has('x');
      const hasY = free.has('y');
      const hasPolar = free.has('theta') || free.has('r');
      if (e.t === 'call' && e.name === 'polygon') {
        const c = this.compile(e);
        if (c.type !== 'P') throw new MathError('polygon needs points');
        push({ ...base, kind: 'polygon', get: () => c.fn() });
        return;
      }
      if (!hasX && !hasY && !hasPolar) {
        if (free.has('t') && !this.env.globals.has('t')) {
          const c = this.compile(e, ['t'], [{ name: 't', code: 't' }]);
          if (c.type === 'p' || c.type === 'P') {
            o.domainVar = 't';
            push({ ...base, kind: 'param', fn: c.fn, list: c.type === 'P', range: domain(0, 1) });
            return;
          }
          throw new MathError('t can only be used in parametric points like (cos t, sin t)');
        }
        const c = this.compile(e);
        const evaluate = () => {
          o.value = formatValue(c.fn(), c.type);
        };
        evaluate();
        this.evaluators.push(evaluate);
        if (c.type === 'p' || c.type === 'P') {
          o.value = undefined;
          this.evaluators.pop();
          push({ ...base, kind: 'points', get: () => (c.type === 'p' ? [c.fn()] : c.fn()), drag: this.dragSpec(item.id, e, '') });
        }
        return;
      }
      if (hasX && !hasY && !hasPolar) {
        const c = this.compile(e, ['x'], [{ name: 'x', code: 'x' }]);
        if (c.type !== 'n' && c.type !== 'L') throw new MathError(`Can't graph a ${c.type === 'p' || c.type === 'P' ? 'point' : 'condition'} with x`);
        push({ ...base, kind: 'explicit', axis: 'y', fn: c.fn, dfn: this.derivOf(e, 'x'), list: c.type === 'L' });
        return;
      }
      if (hasY && !hasX && !hasPolar) throw new MathError('Try adding "x =" to graph this');
      if (hasPolar && !hasX && !hasY) throw new MathError('Try adding "r =" to graph in polar');
      throw new MathError('Try adding an equals sign, e.g. ... = 0');
    }

    if (stmt.kind === 'reg') return;

    // relations
    const { ops, items } = stmt;
    const frees = items.map(allNames);
    const anyPlane = frees.some((f) => f.has('x') || f.has('y') || f.has('r') || f.has('theta'));
    const hasEq = ops.includes('=');
    if (hasEq && ops.length > 1) throw new MathError("Can't chain = with other comparisons");
    if (!anyPlane) {
      const c = this.compile({ t: 'cmp', ops, items });
      const evaluate = () => (o.value = formatValue(c.fn(), c.type));
      evaluate();
      this.evaluators.push(evaluate);
      return;
    }
    const isVar = (n: Node, v: string) => n.t === 'id' && n.name === v;
    const lacks = (f: Set<string>, ...vs: string[]) => vs.every((v) => !f.has(v));

    if (hasEq) {
      const [a, b] = items;
      const [fa, fb] = frees;
      // explicit forms
      for (const [v, other, otherFree, sw] of [
        ['y', b, fb, false],
        ['y', a, fa, true],
        ['x', b, fb, false],
        ['x', a, fa, true],
      ] as const) {
        const lhsNode = sw ? b : a;
        if (isVar(lhsNode, v) && lacks(otherFree, v, 'r', 'theta')) {
          const iv = v === 'y' ? 'x' : 'y';
          if (otherFree.has('t') && !this.env.globals.has('t')) throw new MathError('t is only for parametric points');
          const c = this.compile(other, [iv], [{ name: iv, code: iv }]);
          if (c.type !== 'n' && c.type !== 'L') throw new MathError('Expected a number');
          push({ ...base, kind: 'explicit', axis: v, fn: c.fn, dfn: this.derivOf(other, iv), list: c.type === 'L' });
          return;
        }
      }
      // polar r = f(θ)
      for (const [lhsNode, other, otherFree] of [
        [a, b, fb],
        [b, a, fa],
      ] as const) {
        if (isVar(lhsNode, 'r') && lacks(otherFree, 'r', 'x', 'y')) {
          const c = this.compile(other, ['th'], [{ name: 'theta', code: 'th' }]);
          if (c.type !== 'n' && c.type !== 'L') throw new MathError('Expected a number');
          o.domainVar = 'theta';
          push({ ...base, kind: 'polar', fn: c.fn, list: c.type === 'L', range: domain(0, 12 * Math.PI) });
          return;
        }
      }
      // implicit
      const c = this.compile({ t: 'op', op: '-', a, b }, ['x', 'y'], XY);
      if (c.type !== 'n' && c.type !== 'L') throw new MathError("Can't graph this equation");
      push({ ...base, kind: 'implicit', fn: c.fn, list: c.type === 'L' });
      return;
    }

    // inequalities
    const strictOf = (o: string) => o === '<' || o === '>';
    // explicit: one item is exactly y (or x), others lack it
    for (const v of ['y', 'x'] as const) {
      const iv = v === 'y' ? 'x' : 'y';
      const yi = items.findIndex((n) => isVar(n, v));
      if (yi < 0) continue;
      if (!items.every((_, i) => i === yi || lacks(frees[i], v, 'r', 'theta'))) continue;
      const bounds: { fn: (v: number) => number; dfn?: (v: number) => number; side: 'lower' | 'upper'; strict: boolean }[] = [];
      let ok = true;
      for (let k = 0; k < ops.length; k++) {
        const left = k,
          right = k + 1;
        if (left !== yi && right !== yi) {
          ok = false;
          break;
        }
        const otherIdx = left === yi ? right : left;
        const c = this.compile(items[otherIdx], [iv], [{ name: iv, code: iv }]);
        if (c.type !== 'n') {
          ok = false;
          break;
        }
        const less = ops[k] === '<' || ops[k] === '<=';
        // left < right
        const yIsLeft = left === yi;
        const side: 'lower' | 'upper' = yIsLeft === less ? 'upper' : 'lower';
        bounds.push({ fn: c.fn, dfn: this.derivOf(items[otherIdx], iv), side, strict: strictOf(ops[k]) });
      }
      if (ok && bounds.length) {
        push({ ...base, kind: 'ineq', axis: v, bounds });
        return;
      }
    }
    // general region
    const margins: ((x: number, y: number) => number)[] = [];
    const bnds: { fn: (x: number, y: number) => number; strict: boolean }[] = [];
    for (let k = 0; k < ops.length; k++) {
      const less = ops[k] === '<' || ops[k] === '<=';
      const diffNode: Node = less ? { t: 'op', op: '-', a: items[k + 1], b: items[k] } : { t: 'op', op: '-', a: items[k], b: items[k + 1] };
      const c = this.compile(diffNode, ['x', 'y'], XY);
      if (c.type !== 'n') throw new MathError('Inequalities with lists are not supported yet');
      margins.push(c.fn);
      bnds.push({ fn: c.fn, strict: strictOf(ops[k]) });
    }
    const margin =
      margins.length === 1
        ? margins[0]
        : (x: number, y: number) => {
            let m = Infinity;
            for (const f of margins) {
              const v = f(x, y);
              if (!(v < m)) m = v; // NaN propagates
              if (Number.isNaN(v)) return NaN;
            }
            return m;
          };
    push({ ...base, kind: 'region', margin, bounds: bnds });
  }
}

function nameLatexOf(latex: string): string {
  const i = latex.indexOf('=');
  return i > 0 ? latex.slice(0, i) : latex;
}

