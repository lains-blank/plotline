// Symbolic differentiation and AST utilities
import { Node, num } from './ast';

// ---------- smart constructors (light simplification) ----------
const isNum = (n: Node, v?: number) => n.t === 'num' && (v === undefined || n.v === v);

export function add(a: Node, b: Node): Node {
  if (isNum(a, 0)) return b;
  if (isNum(b, 0)) return a;
  if (a.t === 'num' && b.t === 'num') return num(a.v + b.v);
  if (b.t === 'neg') return sub(a, b.a);
  return { t: 'op', op: '+', a, b };
}
export function sub(a: Node, b: Node): Node {
  if (isNum(b, 0)) return a;
  if (isNum(a, 0)) return neg(b);
  if (a.t === 'num' && b.t === 'num') return num(a.v - b.v);
  return { t: 'op', op: '-', a, b };
}
export function mul(a: Node, b: Node): Node {
  if (isNum(a, 0) || isNum(b, 0)) return num(0);
  if (isNum(a, 1)) return b;
  if (isNum(b, 1)) return a;
  if (isNum(a, -1)) return neg(b);
  if (isNum(b, -1)) return neg(a);
  if (a.t === 'num' && b.t === 'num') return num(a.v * b.v);
  if (b.t === 'num' && a.t !== 'num') return mul(b, a);
  if (a.t === 'neg') return neg(mul(a.a, b));
  if (b.t === 'neg') return neg(mul(a, b.a));
  return { t: 'op', op: '*', a, b };
}
export function div(a: Node, b: Node): Node {
  if (isNum(a, 0)) return num(0);
  if (isNum(b, 1)) return a;
  if (a.t === 'num' && b.t === 'num' && b.v !== 0) return num(a.v / b.v);
  return { t: 'op', op: '/', a, b };
}
export function pw(a: Node, b: Node): Node {
  if (isNum(b, 0)) return num(1);
  if (isNum(b, 1)) return a;
  return { t: 'op', op: '^', a, b };
}
export function neg(a: Node): Node {
  if (a.t === 'num') return num(-a.v);
  if (a.t === 'neg') return a.a;
  return { t: 'neg', a };
}
const fn = (name: string, ...args: Node[]): Node => ({ t: 'call', name, args, paren: true });

// ---------- traversal ----------
export function mapChildren(n: Node, f: (c: Node) => Node): Node {
  switch (n.t) {
    case 'num':
    case 'id':
      return n;
    case 'op':
      return { ...n, a: f(n.a), b: f(n.b) };
    case 'neg':
      return { ...n, a: f(n.a) };
    case 'fact':
      return { ...n, a: f(n.a) };
    case 'call':
      return { ...n, args: n.args.map(f), base: n.base && f(n.base), power: n.power && f(n.power) };
    case 'tuple':
      return { ...n, items: n.items.map(f) };
    case 'list':
      return { ...n, items: n.items.map(f) };
    case 'range':
      return { ...n, start: f(n.start), next: n.next && f(n.next), end: f(n.end) };
    case 'comp':
      return { ...n, body: f(n.body), vars: n.vars.map((v) => ({ name: v.name, list: f(v.list) })) };
    case 'index':
      return { ...n, a: f(n.a), i: f(n.i) };
    case 'member':
      return { ...n, a: f(n.a) };
    case 'cmp':
      return { ...n, items: n.items.map(f) };
    case 'piece':
      return { ...n, cases: n.cases.map((c) => ({ cond: c.cond && f(c.cond), val: c.val && f(c.val) })) };
    case 'sum':
      return { ...n, from: f(n.from), to: f(n.to), body: f(n.body) };
    case 'int':
      return { ...n, from: f(n.from), to: f(n.to), body: f(n.body) };
    case 'deriv':
      return { ...n, body: f(n.body) };
    case 'nderiv':
      return { ...n, body: f(n.body), at: f(n.at) };
  }
}

/** Names bound by a node for its body */
function boundBy(n: Node): string[] {
  if (n.t === 'sum' || n.t === 'int') return [n.v];
  if (n.t === 'comp') return n.vars.map((v) => v.name);
  return [];
}

/** Collect free identifiers and called function names */
export function freeNames(n: Node, out = new Set<string>(), calls = new Set<string>(), bound: Set<string> = new Set()): { vars: Set<string>; calls: Set<string> } {
  const walk = (m: Node, b: Set<string>) => {
    if (m.t === 'id') {
      if (!b.has(m.name)) out.add(m.name);
      return;
    }
    if (m.t === 'call') {
      calls.add(m.name);
      if (m.base) walk(m.base, b);
      if (m.power) walk(m.power, b);
      m.args.forEach((a) => walk(a, b));
      return;
    }
    if (m.t === 'sum' || m.t === 'int') {
      walk(m.from, b);
      walk(m.to, b);
      const nb = new Set(b);
      nb.add(m.v);
      walk(m.body, nb);
      return;
    }
    if (m.t === 'comp') {
      m.vars.forEach((v) => walk(v.list, b));
      const nb = new Set(b);
      m.vars.forEach((v) => nb.add(v.name));
      walk(m.body, nb);
      return;
    }
    if (m.t === 'deriv') {
      out.add(m.v);
      walk(m.body, b);
      return;
    }
    if (m.t === 'nderiv') {
      walk(m.at, b);
      const nb = new Set(b);
      nb.add(m.v);
      walk(m.body, nb);
      return;
    }
    mapChildren(m, (c) => (walk(c, b), c));
  };
  walk(n, bound);
  return { vars: out, calls };
}

/** Substitute identifiers (capture-avoiding for bound vars) */
export function subst(n: Node, map: Map<string, Node>): Node {
  if (map.size === 0) return n;
  if (n.t === 'id') return map.get(n.name) ?? n;
  const b = boundBy(n);
  if (b.length && b.some((v) => map.has(v))) {
    const m2 = new Map(map);
    b.forEach((v) => m2.delete(v));
    if (n.t === 'sum' || n.t === 'int') return { ...n, from: subst(n.from, map), to: subst(n.to, map), body: subst(n.body, m2) };
    if (n.t === 'comp') return { ...n, vars: n.vars.map((v) => ({ name: v.name, list: subst(v.list, map) })), body: subst(n.body, m2) };
  }
  if (n.t === 'nderiv') {
    const m2 = new Map(map);
    m2.delete(n.v);
    return { ...n, at: subst(n.at, map), body: subst(n.body, m2) };
  }
  return mapChildren(n, (c) => subst(c, map));
}

export function dependsOn(n: Node, v: string): boolean {
  return freeNames(n).vars.has(v);
}

// ---------- differentiation ----------
export interface DiffCtx {
  /** factor applied to trig arguments (π/180 in degree mode) */
  degK: number;
}

export function diff(n: Node, v: string, ctx: DiffCtx): Node {
  const D = (m: Node) => diff(m, v, ctx);
  if (!dependsOn(n, v)) {
    if (n.t === 'tuple') return { t: 'tuple', items: n.items.map(() => num(0)) };
    return num(0);
  }
  switch (n.t) {
    case 'num':
      return num(0);
    case 'id':
      return num(n.name === v ? 1 : 0);
    case 'neg':
      return neg(D(n.a));
    case 'op': {
      const { a, b } = n;
      switch (n.op) {
        case '+':
          return add(D(a), D(b));
        case '-':
          return sub(D(a), D(b));
        case '*':
          return add(mul(D(a), b), mul(a, D(b)));
        case '/':
          if (!dependsOn(b, v)) return div(D(a), b);
          return div(sub(mul(D(a), b), mul(a, D(b))), pw(b, num(2)));
        case '^': {
          const da = dependsOn(a, v);
          const db = dependsOn(b, v);
          if (!db) {
            if (b.t === 'num') return mul(mul(num(b.v), pw(a, num(b.v - 1))), D(a));
            return mul(mul(b, pw(a, sub(b, num(1)))), D(a));
          }
          if (!da) {
            if (a.t === 'id' && a.name === 'e') return mul(n, D(b));
            return mul(mul(n, fn('ln', a)), D(b));
          }
          return mul(n, add(mul(D(b), fn('ln', a)), div(mul(b, D(a)), a)));
        }
      }
      break;
    }
    case 'tuple':
      return { t: 'tuple', items: n.items.map(D) };
    case 'list':
      return { t: 'list', items: n.items.map(D) };
    case 'piece':
      return { t: 'piece', cases: n.cases.map((c) => ({ cond: c.cond, val: c.val ? D(c.val) : num(0) })) };
    case 'sum':
      if (n.kind === 'sum' && !dependsOn(n.from, v) && !dependsOn(n.to, v)) return { ...n, body: D(n.body) };
      break;
    case 'int': {
      if (n.v !== v && !dependsOn(n.body, v)) {
        // FTC: d/dv ∫_a(v)^b(v) f(t) dt = f(b) b' - f(a) a'
        const fb = subst(n.body, new Map([[n.v, n.to]]));
        const fa = subst(n.body, new Map([[n.v, n.from]]));
        return sub(mul(fb, D(n.to)), mul(fa, D(n.from)));
      }
      break;
    }
    case 'deriv': {
      const inner = diff(n.body, n.v, ctx);
      return D(inner);
    }
    case 'call': {
      if (n.power) {
        // f(u)^p
        const base: Node = { ...n, power: undefined };
        return D(pw(base, n.power));
      }
      const r = diffCall(n, v, ctx);
      if (r) return r;
      break;
    }
  }
  return { t: 'nderiv', v, body: n, at: { t: 'id', name: v } };
}

function diffCall(n: Extract<Node, { t: 'call' }>, v: string, ctx: DiffCtx): Node | null {
  const D = (m: Node) => diff(m, v, ctx);
  const u = n.args[0];
  if (n.args.length === 1 && !n.base) {
    const du = D(u);
    const k = ctx.degK;
    const kk = (m: Node) => (k === 1 ? m : mul(num(k), m));
    const ik = (m: Node) => (k === 1 ? m : mul(num(1 / k), m));
    const chain = (outer: Node) => mul(outer, du);
    const sq = (m: Node) => pw(m, num(2));
    switch (n.name) {
      case 'sin':
        return chain(kk(fn('cos', u)));
      case 'cos':
        return chain(kk(neg(fn('sin', u))));
      case 'tan':
        return chain(kk(sq(fn('sec', u))));
      case 'sec':
        return chain(kk(mul(fn('sec', u), fn('tan', u))));
      case 'csc':
        return chain(kk(neg(mul(fn('csc', u), fn('cot', u)))));
      case 'cot':
        return chain(kk(neg(sq(fn('csc', u)))));
      case 'arcsin':
        return chain(ik(div(num(1), fn('sqrt', sub(num(1), sq(u))))));
      case 'arccos':
        return chain(ik(neg(div(num(1), fn('sqrt', sub(num(1), sq(u)))))));
      case 'arctan':
        return chain(ik(div(num(1), add(num(1), sq(u)))));
      case 'arccot':
        return chain(ik(neg(div(num(1), add(num(1), sq(u))))));
      case 'arcsec':
        return chain(ik(div(num(1), mul(fn('abs', u), fn('sqrt', sub(sq(u), num(1)))))));
      case 'arccsc':
        return chain(ik(neg(div(num(1), mul(fn('abs', u), fn('sqrt', sub(sq(u), num(1))))))));
      case 'sinh':
        return chain(fn('cosh', u));
      case 'cosh':
        return chain(fn('sinh', u));
      case 'tanh':
        return chain(sq(fn('sech', u)));
      case 'sech':
        return chain(neg(mul(fn('sech', u), fn('tanh', u))));
      case 'csch':
        return chain(neg(mul(fn('csch', u), fn('coth', u))));
      case 'coth':
        return chain(neg(sq(fn('csch', u))));
      case 'arcsinh':
      case 'arsinh':
        return chain(div(num(1), fn('sqrt', add(sq(u), num(1)))));
      case 'arccosh':
      case 'arcosh':
        return chain(div(num(1), fn('sqrt', sub(sq(u), num(1)))));
      case 'arctanh':
      case 'artanh':
        return chain(div(num(1), sub(num(1), sq(u))));
      case 'ln':
        return chain(div(num(1), u));
      case 'log':
        return chain(div(num(1), mul(u, num(Math.LN10))));
      case 'exp':
        return chain(fn('exp', u));
      case 'sqrt':
        return chain(div(num(1), mul(num(2), fn('sqrt', u))));
      case 'cbrt':
        return chain(div(num(1), mul(num(3), pw(fn('cbrt', u), num(2)))));
      case 'abs':
        return chain(fn('sign', u));
      case 'erf':
        return chain(mul(num(2 / Math.sqrt(Math.PI)), fn('exp', neg(sq(u)))));
      case 'floor':
      case 'ceil':
      case 'round':
      case 'sign':
      case 'sgn':
      case 'trunc':
        return num(0);
    }
  }
  if (n.name === 'log' && n.base && n.args.length === 1 && !dependsOn(n.base, v)) {
    return mul(div(num(1), mul(u, fn('ln', n.base))), D(u));
  }
  if (n.name === 'nthroot' && n.args.length === 2 && !dependsOn(n.args[1], v)) {
    const k = n.args[1];
    // d/du u^(1/k) = (1/k) * nthroot(u,k) / u
    return mul(div(fn('nthroot', u, k), mul(k, u)), D(u));
  }
  if (n.name === 'arctan' && n.args.length === 2) {
    const [y, x] = n.args;
    const r = div(sub(mul(x, D(y)), mul(y, D(x))), add(pw(x, num(2)), pw(y, num(2))));
    return ctx.degK === 1 ? r : mul(num(1 / ctx.degK), r);
  }
  return null;
}

