// AST → JavaScript compiler with static types and list broadcasting
import { MathError, Node, num } from './ast';
import { diff, mapChildren, subst } from './deriv';
import { FUNCTION_SET, displayName as pretty } from './names';
import * as R from './runtime';

/** n=number b=bool p=point L=list P=point list B=bool list */
export type Ty = 'n' | 'b' | 'p' | 'L' | 'P' | 'B';
const ELEM: Record<string, Ty> = { L: 'n', P: 'p', B: 'b' };
const LIST: Record<string, Ty> = { n: 'L', p: 'P', b: 'B' };
const isList = (t: Ty) => t === 'L' || t === 'P' || t === 'B';
const tyName: Record<Ty, string> = { n: 'number', b: 'condition', p: 'point', L: 'list', P: 'list of points', B: 'list of conditions' };

export interface Code {
  c: string;
  t: Ty;
}

export interface FuncDef {
  name: string;
  params: string[];
  body: Node;
}

export interface Env {
  globals: Map<string, Ty>;
  funcs: Map<string, FuncDef>;
  deg: boolean;
}

export const CONSTANTS = new Set(['pi', 'tau', 'e', 'infty']);
export const RESERVED = new Set(['x', 'y', 'r', 'theta']);

const DEG = Math.PI / 180;

const SIMPLE_CODE = /^[A-Za-z_$][\w$]*$|^-?\d+(\.\d+)?(e[-+]?\d+)?$|^\(-?\d+(\.\d+)?(e[-+]?\d+)?\)$|^Math\.[A-Z0-9]+$|^V\["[^"]+"\]$/;

export class Compiler {
  env: Env;
  locals = new Map<string, Code>();
  hoisted: string[] = [];
  /** specialized user functions by name+argument types: JS name and result type */
  specialized = new Map<string, { fn: string; t: Ty }>();
  inProgress = new Set<string>();
  missing = new Set<string>();
  depth = 0;
  /** counter for generated JS names; per compiler, so the same input always gives the same source */
  private seq = 0;

  constructor(env: Env) {
    this.env = env;
  }

  private uid() {
    return ++this.seq;
  }

  /** Bind complex sub-expressions to names so they are evaluated once */
  bind(codes: string[], body: (names: string[]) => string): string {
    const names: string[] = [];
    const params: string[] = [];
    const vals: string[] = [];
    codes.forEach((c) => {
      if (SIMPLE_CODE.test(c)) names.push(c);
      else {
        const n = `b${this.uid()}`;
        names.push(n);
        params.push(n);
        vals.push(c);
      }
    });
    if (!params.length) return body(names);
    return `((${params.join(',')})=>${body(names)})(${vals.join(',')})`;
  }

  /** Elementwise lifting over list-typed arguments */
  lift(args: Code[], f: (codes: string[], types: Ty[]) => Code): Code {
    const types = args.map((a) => (isList(a.t) ? ELEM[a.t] : a.t));
    if (!args.some((a) => isList(a.t))) return f(args.map((a) => a.c), types);
    const u = this.uid();
    const params: string[] = [];
    const lens: string[] = [];
    const elemDecl: string[] = [];
    const elemCodes: string[] = [];
    args.forEach((a, k) => {
      const p = `A${u}_${k}`;
      params.push(p);
      if (isList(a.t)) {
        lens.push(`${p}.length`);
        const e = `e${u}_${k}`;
        elemDecl.push(`${e}=${p}[i${u}]`);
        elemCodes.push(e);
      } else elemCodes.push(p);
    });
    const r = f(elemCodes, types);
    if (isList(r.t)) throw new MathError('Nested lists are not supported');
    const lenExpr = lens.length === 1 ? lens[0] : `Math.min(${lens.join(',')})`;
    const code = `((${params.join(',')})=>{const n${u}=${lenExpr},o${u}=new Array(n${u});for(let i${u}=0;i${u}<n${u};i${u}++){const ${elemDecl.join(',')};o${u}[i${u}]=${r.c};}return o${u};})(${args.map((a) => a.c).join(',')})`;
    return { c: code, t: LIST[r.t] };
  }

  compile(n: Node): Code {
    if (++this.depth > 400) throw new MathError('Expression too deeply nested');
    try {
      return this.compileInner(n);
    } finally {
      this.depth--;
    }
  }

  num(v: number): Code {
    if (Number.isNaN(v)) return { c: 'NaN', t: 'n' };
    if (v === Infinity) return { c: 'Infinity', t: 'n' };
    if (v === -Infinity) return { c: '(-Infinity)', t: 'n' };
    return { c: v < 0 ? `(${v})` : `${v}`, t: 'n' };
  }

  requireNum(c: Code, what: string): void {
    if (c.t !== 'n') throw new MathError(`${what} must be a number, not a ${tyName[c.t]}`);
  }

  compileInner(n: Node): Code {
    switch (n.t) {
      case 'num':
        return this.num(n.v);
      case 'id':
        return this.ident(n.name);
      case 'neg': {
        const a = this.compile(n.a);
        return this.lift([a], ([x], [t]) => {
          if (t === 'n') return { c: `(-${x})`, t: 'n' };
          if (t === 'p') return { c: this.bind([x], ([q]) => `[-${q}[0],-${q}[1]]`), t: 'p' };
          throw new MathError(`Can't negate a ${tyName[t]}`);
        });
      }
      case 'fact': {
        const a = this.compile(n.a);
        return this.lift([a], ([x], [t]) => {
          if (t !== 'n') throw new MathError('Factorial needs a number');
          return { c: `R.factorial(${x})`, t: 'n' };
        });
      }
      case 'op':
        return this.binop(n);
      case 'call':
        return this.call(n);
      case 'tuple': {
        if (n.items.length !== 2) throw new MathError(n.items.length > 2 ? 'Only 2D points are supported' : 'Invalid point');
        const items = n.items.map((i) => this.compile(i));
        return this.lift(items, (cs, ts) => {
          if (ts.some((t) => t !== 'n')) throw new MathError('Point coordinates must be numbers');
          return { c: `[${cs[0]},${cs[1]}]`, t: 'p' };
        });
      }
      case 'list': {
        const items = n.items.map((i) => this.compile(i));
        if (!items.length) return { c: '[]', t: 'L' };
        if (items.some((i) => isList(i.t))) {
          const et = ELEM[items.find((i) => isList(i.t))!.t];
          for (const i of items) if ((isList(i.t) ? ELEM[i.t] : i.t) !== et) throw new MathError('Lists must contain one kind of value');
          return { c: `R.cat([${items.map((i) => (isList(i.t) ? i.c : `[${i.c}]`)).join(',')}])`, t: LIST[et] };
        }
        const t0 = items[0].t;
        if (items.some((i) => i.t !== t0)) throw new MathError('Lists must contain one kind of value');
        return { c: `[${items.map((i) => i.c).join(',')}]`, t: LIST[t0] };
      }
      case 'range': {
        const a = this.compile(n.start);
        const b = this.compile(n.end);
        this.requireNum(a, 'Range start');
        this.requireNum(b, 'Range end');
        if (n.next) {
          const m = this.compile(n.next);
          this.requireNum(m, 'Range step');
          return { c: `R.range3(${a.c},${m.c},${b.c})`, t: 'L' };
        }
        return { c: `R.range(${a.c},${b.c})`, t: 'L' };
      }
      case 'comp': {
        const u = this.uid();
        const lists = n.vars.map((v) => this.compile(v.list));
        lists.forEach((l) => {
          if (!isList(l.t)) throw new MathError('List comprehension needs lists');
        });
        const saved = new Map(this.locals);
        const loopVars = n.vars.map((v, k) => {
          const js = `c${u}_${k}`;
          this.locals.set(v.name, { c: js, t: ELEM[lists[k].t] });
          return js;
        });
        let body: Code;
        try {
          body = this.compile(n.body);
        } finally {
          this.locals = saved;
        }
        if (isList(body.t)) throw new MathError('Nested lists are not supported');
        let loop = `o${u}.push(${body.c});`;
        for (let k = n.vars.length - 1; k >= 0; k--) loop = `for(const ${loopVars[k]} of L${u}_${k}){${loop}}`;
        const params = lists.map((_, k) => `L${u}_${k}`);
        return { c: `((${params.join(',')})=>{const o${u}=[];${loop}return o${u};})(${lists.map((l) => l.c).join(',')})`, t: LIST[body.t] };
      }
      case 'index': {
        const a = this.compile(n.a);
        if (!isList(a.t)) {
          // not a list: implicit multiplication like a[1,2]
          return this.compile({ t: 'op', op: '*', a: n.a, b: n.i });
        }
        let iNode = n.i;
        if (iNode.t === 'list' && iNode.items.length === 1) iNode = iNode.items[0];
        const i = this.compile(iNode);
        const nan = a.t === 'P' ? '[NaN,NaN]' : 'NaN';
        if (i.t === 'n') return { c: a.t === 'P' ? `R.idxPt(${a.c},${i.c})` : `R.idx(${a.c},${i.c})`, t: ELEM[a.t] };
        if (i.t === 'L') return { c: `R.idxList(${a.c},${i.c},${nan})`, t: a.t };
        if (i.t === 'B') return { c: `R.filter(${a.c},${i.c})`, t: a.t };
        throw new MathError('Invalid list index');
      }
      case 'member': {
        const a = this.compile(n.a);
        const k = n.prop === 'x' ? 0 : 1;
        if (a.t === 'p') return { c: `${a.c}[${k}]`, t: 'n' };
        if (a.t === 'P') return { c: `${a.c}.map(q=>q[${k}])`, t: 'L' };
        // not a point: treat as multiplication by x/y is ambiguous; error
        throw new MathError(`.${n.prop} needs a point`);
      }
      case 'cmp': {
        const items = n.items.map((i) => this.compile(i));
        return this.lift(items, (cs, ts) => {
          if (ts.some((t) => t !== 'n')) throw new MathError('Can only compare numbers');
          const parts: string[] = [];
          return {
            c: this.bind(cs, (ns) => {
              for (let k = 0; k < n.ops.length; k++) {
                const o = n.ops[k] === '=' ? '===' : n.ops[k];
                parts.push(`${ns[k]}${o}${ns[k + 1]}`);
              }
              return `(${parts.join('&&')})`;
            }),
            t: 'b',
          };
        });
      }
      case 'piece':
        return this.piecewise(n);
      case 'sum': {
        const from = this.compile(n.from);
        const to = this.compile(n.to);
        this.requireNum(from, 'Lower bound');
        this.requireNum(to, 'Upper bound');
        const v = `s${this.uid()}`;
        const saved = new Map(this.locals);
        this.locals.set(n.v, { c: v, t: 'n' });
        let body: Code;
        try {
          body = this.compile(n.body);
        } finally {
          this.locals = saved;
        }
        if (body.t !== 'n') throw new MathError(`${n.kind === 'sum' ? 'Sum' : 'Product'} body must be a number`);
        return { c: `R.sumLoop(${from.c},${to.c},(${v})=>${body.c},${n.kind === 'prod'})`, t: 'n' };
      }
      case 'int': {
        const from = this.compile(n.from);
        const to = this.compile(n.to);
        return this.lift([from, to], ([a, b], ts) => {
          if (ts.some((t) => t !== 'n')) throw new MathError('Integral bounds must be numbers');
          const v = `q${this.uid()}`;
          const saved = new Map(this.locals);
          this.locals.set(n.v, { c: v, t: 'n' });
          let body: Code;
          try {
            body = this.compile(n.body);
          } finally {
            this.locals = saved;
          }
          if (body.t !== 'n') throw new MathError('Integrand must be a number');
          return { c: `R.integrate((${v})=>${body.c},${a},${b})`, t: 'n' };
        });
      }
      case 'deriv': {
        const body = this.prepForDiff(n.body);
        const d = diff(body, n.v, { degK: this.env.deg ? DEG : 1 });
        return this.compile(d);
      }
      case 'nderiv': {
        const at = this.compile(n.at);
        const v = `d${this.uid()}`;
        const saved = new Map(this.locals);
        this.locals.set(n.v, { c: v, t: 'n' });
        let body: Code;
        try {
          body = this.compile(n.body);
        } finally {
          this.locals = saved;
        }
        if (body.t === 'p' && at.t === 'n') {
          return {
            c: `[R.nderiv((${v})=>(${body.c})[0],${at.c}),R.nderiv((${v})=>(${body.c})[1],${at.c})]`,
            t: 'p',
          };
        }
        return this.lift([at], ([a], [ta]) => {
          if (ta !== 'n' || body.t !== 'n') throw new MathError("Can't differentiate this");
          return { c: `R.nderiv((${v})=>${body.c},${a})`, t: 'n' };
        });
      }
    }
  }

  ident(name: string): Code {
    const l = this.locals.get(name);
    if (l) return l;
    const g = this.env.globals.get(name);
    if (g) return { c: `V[${JSON.stringify(name)}]`, t: g };
    switch (name) {
      case 'pi':
        return { c: 'Math.PI', t: 'n' };
      case 'tau':
        return { c: '(2*Math.PI)', t: 'n' };
      case 'e':
        return { c: 'Math.E', t: 'n' };
      case 'infty':
        return { c: 'Infinity', t: 'n' };
    }
    this.missing.add(name);
    return { c: 'NaN', t: 'n' };
  }

  binop(n: Extract<Node, { t: 'op' }>): Code {
    const a = this.compile(n.a);
    const b = this.compile(n.b);
    const o = n.op;
    if (o === '^' && b.t === 'n' && a.t === 'n') return this.pow(a.c, b.c, n.b);
    return this.lift([a, b], ([x, y], [ta, tb]) => {
      if (ta === 'n' && tb === 'n') {
        if (o === '^') return this.pow(x, y, n.b);
        return { c: `(${x}${o}${y})`, t: 'n' };
      }
      if (ta === 'p' && tb === 'p') {
        if (o === '+' || o === '-') return { c: this.bind([x, y], ([p, q]) => `[${p}[0]${o}${q}[0],${p}[1]${o}${q}[1]]`), t: 'p' };
        throw new MathError(`Can't ${o === '*' ? 'multiply' : o === '/' ? 'divide' : 'exponentiate'} two points`);
      }
      if (ta === 'n' && tb === 'p' && o === '*') return { c: this.bind([x, y], ([s, q]) => `[${s}*${q}[0],${s}*${q}[1]]`), t: 'p' };
      if (ta === 'p' && tb === 'n' && (o === '*' || o === '/'))
        return { c: this.bind([x, y], ([q, s]) => `[${q}[0]${o}${s},${q}[1]${o}${s}]`), t: 'p' };
      if (ta === 'b' || tb === 'b') throw new MathError('Conditions can only be used inside { }');
      throw new MathError(`Can't use ${o} between a ${tyName[ta]} and a ${tyName[tb]}`);
    });
  }

  pow(x: string, y: string, expNode: Node): Code {
    if (x === 'Math.E') return { c: `Math.exp(${y})`, t: 'n' };
    if (expNode.t === 'num') {
      const v = expNode.v;
      // small whole powers as repeated multiplication (much faster than Math.pow in hot plotting loops)
      if (Number.isInteger(v) && v >= 2 && v <= 6) return { c: this.bind([x], ([q]) => `(${Array(v).fill(q).join('*')})`), t: 'n' };
      if (v === 1) return { c: x, t: 'n' };
      if (Number.isInteger(v)) return { c: `Math.pow(${x},${v})`, t: 'n' };
      if (v === 0.5) return { c: `Math.sqrt(${x})`, t: 'n' };
    }
    return { c: `R.pow(${x},${y})`, t: 'n' };
  }

  piecewise(n: Extract<Node, { t: 'piece' }>): Code {
    const conds: Code[] = [];
    const vals: Code[] = [];
    const layout: { c: number; v: number }[] = [];
    for (const cs of n.cases) {
      let ci = -1;
      let vi = -1;
      if (cs.cond) {
        const c = this.compile(cs.cond);
        if (c.t !== 'b' && c.t !== 'B') throw new MathError('Expected a condition like x>0');
        ci = conds.length;
        conds.push(c);
      }
      if (cs.val) {
        vi = vals.length;
        vals.push(this.compile(cs.val));
      }
      layout.push({ c: ci, v: vi });
    }
    const valT = (t: Ty) => (isList(t) ? ELEM[t] : t);
    const vt = vals.length ? valT(vals[0].t) : 'n';
    if (vals.some((v) => valT(v.t) !== vt)) throw new MathError('All branches must be the same type');
    if (vt !== 'n' && vt !== 'p') throw new MathError('Branches must be numbers or points');
    const one = vt === 'p' ? '[1,1]' : '1';
    const undef = vt === 'p' ? '[NaN,NaN]' : 'NaN';
    const build = (cc: string[], vc: string[]) => {
      let code = '';
      let closed = false;
      let parens = 0;
      for (const l of layout) {
        const v = l.v >= 0 ? vc[l.v] : one;
        if (l.c >= 0) {
          code += `(${cc[l.c]}?${v}:`;
          parens++;
        } else {
          code += v;
          closed = true;
          break;
        }
      }
      if (!closed) code += undef;
      return code + ')'.repeat(parens);
    };
    const all = [...conds, ...vals];
    if (!all.some((a) => isList(a.t))) return { c: build(conds.map((c) => c.c), vals.map((v) => v.c)), t: vt };
    return this.lift(all, (cs) => ({ c: build(cs.slice(0, conds.length), cs.slice(conds.length)), t: vt }));
  }

  // ---------- calls ----------
  call(n: Extract<Node, { t: 'call' }>): Code {
    const name = n.name;
    if (!FUNCTION_SET.has(name) && !this.env.funcs.has(name)) {
      if (n.prime) throw new MathError(`${name} is not a function`);
      // implicit multiplication: a(x+1)
      const arg: Node = n.args.length === 1 ? n.args[0] : { t: 'tuple', items: n.args };
      if (n.args.length === 0) throw new MathError(`${name} is not a function`);
      return this.compile({ t: 'op', op: '*', a: { t: 'id', name }, b: arg });
    }
    let res: Code;
    if (this.env.funcs.has(name) && !FUNCTION_SET.has(name)) res = this.userCall(n);
    else res = this.builtin(n);
    if (n.power) {
      const p = this.compile(n.power);
      res = this.lift([res, p], ([a, b], ts) => {
        if (ts.some((t) => t !== 'n')) throw new MathError('Exponent must be a number');
        return this.pow(a, b, n.power!);
      });
    }
    return res;
  }

  userCall(n: Extract<Node, { t: 'call' }>): Code {
    const f = this.env.funcs.get(n.name)!;
    if (n.args.length !== f.params.length)
      throw new MathError(`${n.name} takes ${f.params.length} argument${f.params.length === 1 ? '' : 's'}`);
    if (n.prime) {
      let body = this.prepForDiff(f.body);
      for (let k = 0; k < n.prime; k++) body = diff(body, f.params[0], { degK: this.env.deg ? DEG : 1 });
      const m = new Map<string, Node>();
      f.params.forEach((p, i) => m.set(p, n.args[i]));
      return this.compile(subst(body, m));
    }
    const args = n.args.map((a) => this.compile(a));
    const key = `${n.name}|${args.map((a) => a.t).join(',')}`;
    let spec = this.specialized.get(key);
    if (!spec) {
      if (this.inProgress.has(n.name)) throw new MathError(`${n.name} can't call itself`);
      const fname = `F${this.uid()}`;
      const saved = this.locals;
      this.locals = new Map();
      const params = f.params.map((p, i) => {
        const js = `p${this.uid()}`;
        this.locals.set(p, { c: js, t: args[i].t });
        return js;
      });
      this.inProgress.add(n.name);
      let body: Code;
      try {
        body = this.compile(f.body);
      } finally {
        this.inProgress.delete(n.name);
        this.locals = saved;
      }
      this.hoisted.push(`const ${fname}=(${params.join(',')})=>${body.c};`);
      spec = { fn: fname, t: body.t };
      this.specialized.set(key, spec);
    }
    return { c: `${spec.fn}(${args.map((a) => a.c).join(',')})`, t: spec.t };
  }

  /** Fully inline user functions and expand derivatives so the tree can be differentiated */
  prepForDiff(n: Node, depth = 0): Node {
    if (depth > 60) throw new MathError('Functions nested too deeply');
    const rec = (m: Node): Node => this.prepForDiff(m, depth + 1);
    if (n.t === 'call') {
      const isUser = this.env.funcs.has(n.name) && !FUNCTION_SET.has(n.name);
      if (!isUser && !FUNCTION_SET.has(n.name)) {
        if (n.args.length === 0) throw new MathError(`${n.name} is not a function`);
        const arg: Node = n.args.length === 1 ? n.args[0] : { t: 'tuple', items: n.args };
        return rec({ t: 'op', op: '*', a: { t: 'id', name: n.name }, b: arg });
      }
      if (isUser) {
        const f = this.env.funcs.get(n.name)!;
        if (n.args.length !== f.params.length) throw new MathError(`${n.name} takes ${f.params.length} arguments`);
        if (this.inProgress.has(n.name)) throw new MathError(`${n.name} can't call itself`);
        this.inProgress.add(n.name);
        let body: Node;
        try {
          body = this.prepForDiff(f.body, depth + 1);
        } finally {
          this.inProgress.delete(n.name);
        }
        for (let k = 0; k < (n.prime ?? 0); k++) body = diff(body, f.params[0], { degK: this.env.deg ? DEG : 1 });
        const m = new Map<string, Node>();
        f.params.forEach((p, i) => m.set(p, rec(n.args[i])));
        let r = subst(body, m);
        if (n.power) r = { t: 'op', op: '^', a: r, b: rec(n.power) };
        return r;
      }
    }
    if (n.t === 'deriv') {
      return diff(rec(n.body), n.v, { degK: this.env.deg ? DEG : 1 });
    }
    return mapChildren(n, rec);
  }

  builtin(n: Extract<Node, { t: 'call' }>): Code {
    const name = n.name;
    const args = n.args.map((a) => this.compile(a));
    const deg = this.env.deg;
    const argc = args.length;
    const need = (k: number, k2 = k) => {
      if (argc < k || argc > k2) throw new MathError(`${name} takes ${k === k2 ? k : `${k}–${k2}`} argument${k2 === 1 ? '' : 's'}`);
    };
    const unary = (js: (a: string) => string): Code => {
      need(1);
      return this.lift(args, ([a], [t]) => {
        if (t !== 'n') throw new MathError(`${name} needs a number`);
        return { c: js(a), t: 'n' };
      });
    };
    const nary = (k: number, k2: number, js: (a: string[]) => string): Code => {
      need(k, k2);
      return this.lift(args, (cs, ts) => {
        if (ts.some((t) => t !== 'n')) throw new MathError(`${name} needs numbers`);
        return { c: js(cs), t: 'n' };
      });
    };
    const ti = (a: string) => (deg ? `(${a})*${DEG}` : a);
    const to = (c: string) => (deg ? `(${c}*${1 / DEG})` : c);
    /** gather arguments into a single list for reductions */
    const asList = (allowPoints = false): Code => {
      if (argc === 1 && isList(args[0].t)) return args[0];
      if (argc === 0) throw new MathError(`${name} needs a list`);
      const et = isList(args[0].t) ? ELEM[args[0].t] : args[0].t;
      for (const a of args) if ((isList(a.t) ? ELEM[a.t] : a.t) !== et) throw new MathError(`${name} needs numbers`);
      if (et === 'p' && !allowPoints) throw new MathError(`${name} needs numbers`);
      if (et === 'b') throw new MathError(`${name} needs numbers`);
      if (args.every((a) => !isList(a.t))) return { c: `[${args.map((a) => a.c).join(',')}]`, t: LIST[et] };
      return { c: `R.cat([${args.map((a) => (isList(a.t) ? a.c : `[${a.c}]`)).join(',')}])`, t: LIST[et] };
    };
    const reduce = (fn: string): Code => {
      const L = asList();
      return { c: `R.${fn}(${L.c})`, t: 'n' };
    };

    switch (name) {
      case 'sin':
        return unary((a) => `R.sin(${ti(a)})`);
      case 'cos':
        return unary((a) => `R.cos(${ti(a)})`);
      case 'tan':
        return unary((a) => `R.tan(${ti(a)})`);
      case 'sec':
        return unary((a) => `R.sec(${ti(a)})`);
      case 'csc':
        return unary((a) => `R.csc(${ti(a)})`);
      case 'cot':
        return unary((a) => `R.cot(${ti(a)})`);
      case 'arcsin':
        return unary((a) => to(`Math.asin(${a})`));
      case 'arccos':
        return unary((a) => to(`Math.acos(${a})`));
      case 'arctan':
        if (argc === 2) return nary(2, 2, ([y, x]) => to(`Math.atan2(${y},${x})`));
        return unary((a) => to(`Math.atan(${a})`));
      case 'arcsec':
        return unary((a) => to(`R.asec(${a})`));
      case 'arccsc':
        return unary((a) => to(`R.acsc(${a})`));
      case 'arccot':
        return unary((a) => to(`R.acot(${a})`));
      case 'sinh':
        return unary((a) => `Math.sinh(${a})`);
      case 'cosh':
        return unary((a) => `Math.cosh(${a})`);
      case 'tanh':
        return unary((a) => `Math.tanh(${a})`);
      case 'sech':
        return unary((a) => `R.sech(${a})`);
      case 'csch':
        return unary((a) => `R.csch(${a})`);
      case 'coth':
        return unary((a) => `R.coth(${a})`);
      case 'arcsinh':
      case 'arsinh':
        return unary((a) => `Math.asinh(${a})`);
      case 'arccosh':
      case 'arcosh':
        return unary((a) => `Math.acosh(${a})`);
      case 'arctanh':
      case 'artanh':
        return unary((a) => `Math.atanh(${a})`);
      case 'arcsech':
        return unary((a) => `R.asech(${a})`);
      case 'arccsch':
        return unary((a) => `R.acsch(${a})`);
      case 'arccoth':
        return unary((a) => `R.acoth(${a})`);
      case 'ln':
        return unary((a) => `Math.log(${a})`);
      case 'log': {
        if (n.base) {
          const b = this.compile(n.base);
          return this.lift([...args, b], ([a, bb], ts) => {
            if (ts.some((t) => t !== 'n')) throw new MathError('log needs numbers');
            return { c: `(Math.log(${a})/Math.log(${bb}))`, t: 'n' };
          });
        }
        if (argc === 2) return nary(2, 2, ([a, b]) => `(Math.log(${a})/Math.log(${b}))`);
        return unary((a) => `Math.log10(${a})`);
      }
      case 'exp':
        return unary((a) => `Math.exp(${a})`);
      case 'sqrt':
        return unary((a) => `Math.sqrt(${a})`);
      case 'cbrt':
        return unary((a) => `Math.cbrt(${a})`);
      case 'nthroot':
        return nary(2, 2, ([a, k]) => `R.nthroot(${a},${k})`);
      case 'abs':
        if (argc === 1 && (args[0].t === 'p' || args[0].t === 'P'))
          return this.lift(args, ([a]) => ({ c: this.bind([a], ([q]) => `Math.hypot(${q}[0],${q}[1])`), t: 'n' }));
        return unary((a) => `Math.abs(${a})`);
      case 'sign':
      case 'sgn':
        return unary((a) => `R.sign(${a})`);
      case 'floor':
        return unary((a) => `Math.floor(${a})`);
      case 'ceil':
        return unary((a) => `Math.ceil(${a})`);
      case 'trunc':
        return unary((a) => `Math.trunc(${a})`);
      case 'round':
        return nary(1, 2, ([a, k]) => (k === undefined ? `Math.round(${a})` : `R.round(${a},${k})`));
      case 'mod':
        return nary(2, 2, ([a, b]) => `R.mod(${a},${b})`);
      case 'gcd':
      case 'lcm': {
        if (argc === 2) return nary(2, 2, ([a, b]) => `R.${name}(${a},${b})`);
        return { c: `R.${name}List(${asList().c})`, t: 'n' };
      }
      case 'nCr':
        return nary(2, 2, ([a, b]) => `R.nCr(${a},${b})`);
      case 'nPr':
        return nary(2, 2, ([a, b]) => `R.nPr(${a},${b})`);
      case 'factorial':
        return unary((a) => `R.factorial(${a})`);
      case 'erf':
        return unary((a) => `R.erf(${a})`);
      case 'normalpdf':
        return nary(1, 3, (cs) => `R.normalpdf(${cs.join(',')})`);
      case 'normalcdf':
        return nary(1, 4, (cs) => `R.normalcdf(${cs.join(',')})`);
      case 'min':
      case 'max': {
        if (args.every((a) => a.t === 'n')) {
          need(1, 100);
          return { c: `Math.${name}(${args.map((a) => a.c).join(',')})`, t: 'n' };
        }
        return reduce(name === 'min' ? 'lmin' : 'lmax');
      }
      case 'mean':
        return reduce('mean');
      case 'median':
        return reduce('median');
      case 'total':
        return reduce('total');
      case 'stdev':
      case 'stddev': {
        const L = asList();
        return { c: `Math.sqrt(R.varS(${L.c}))`, t: 'n' };
      }
      case 'stdevp': {
        const L = asList();
        return { c: `Math.sqrt(R.varP(${L.c}))`, t: 'n' };
      }
      case 'var':
      case 'variance':
        return reduce('varS');
      case 'varp':
        return reduce('varP');
      case 'mad':
        return reduce('mad');
      case 'length':
      case 'count': {
        const L = asList(true);
        return { c: `${L.c}.length`, t: 'n' };
      }
      case 'quartile':
      case 'quantile': {
        need(2);
        if (!isList(args[0].t) || args[0].t !== 'L') throw new MathError(`${name} needs a list`);
        const fn = name === 'quartile' ? 'quartile' : 'quantile';
        return this.lift([args[1]], ([q]) => ({ c: `R.${fn}(${args[0].c},${q})`, t: 'n' }));
      }
      case 'cov':
      case 'corr': {
        need(2);
        if (args[0].t !== 'L' || args[1].t !== 'L') throw new MathError(`${name} needs two lists`);
        return { c: `R.${name}(${args[0].c},${args[1].c})`, t: 'n' };
      }
      case 'sort': {
        need(1, 2);
        if (!isList(args[0].t)) throw new MathError('sort needs a list');
        if (argc === 2) {
          if (args[1].t !== 'L') throw new MathError('sort keys must be a list');
          return { c: `R.sortAny(${args[0].c},${args[1].c})`, t: args[0].t };
        }
        if (args[0].t !== 'L') throw new MathError('sort needs a list of numbers (or keys)');
        return { c: `R.sort(${args[0].c})`, t: 'L' };
      }
      case 'unique': {
        need(1);
        if (!isList(args[0].t)) throw new MathError('unique needs a list');
        return { c: `R.unique(${args[0].c})`, t: args[0].t };
      }
      case 'reverse': {
        need(1);
        if (!isList(args[0].t)) throw new MathError('reverse needs a list');
        return { c: `[...${args[0].c}].reverse()`, t: args[0].t };
      }
      case 'cumsum': {
        need(1);
        if (args[0].t !== 'L') throw new MathError('cumsum needs a list');
        return { c: `R.cumsum(${args[0].c})`, t: 'L' };
      }
      case 'join':
        return asList(true);
      case 'distance':
      case 'midpoint': {
        need(2);
        return this.lift(args, ([p, q], ts) => {
          if (ts.some((t) => t !== 'p')) throw new MathError(`${name} needs two points`);
          return { c: `R.${name}(${p},${q})`, t: name === 'distance' ? 'n' : 'p' };
        });
      }
      case 'polygon': {
        if (argc === 1 && args[0].t === 'P') return args[0];
        if (args.every((a) => a.t === 'p')) return { c: `[${args.map((a) => a.c).join(',')}]`, t: 'P' };
        if (argc === 2 && args[0].t === 'L' && args[1].t === 'L')
          return this.lift(args, ([a, b]) => ({ c: `[${a},${b}]`, t: 'p' }));
        throw new MathError('polygon needs points');
      }
    }
    throw new MathError(`Unknown function ${name}`);
  }
}

export interface CompiledFn {
  fn: (...a: number[]) => any;
  type: Ty;
  src: string;
}

export interface LocalSpec {
  name: string;
  code: string;
  type?: Ty;
}

/** Compile a node into a JS closure. `params` are JS parameter names; `locals` maps math names to JS code. */
export function compileNode(node: Node, env: Env, params: string[], locals: LocalSpec[], V: Record<string, unknown>): CompiledFn {
  const c = new Compiler(env);
  for (const l of locals) c.locals.set(l.name, { c: l.code, t: l.type ?? 'n' });
  const out = c.compile(node);
  if (c.missing.size) {
    const names = [...c.missing];
    throw new MathError(`${names.map(pretty).join(', ')} ${names.length === 1 ? 'is' : 'are'} not defined`, names);
  }
  const src = `"use strict";${c.hoisted.join('')}return (${params.join(',')})=>${out.c};`;
  let factory = FACTORIES.get(src);
  if (!factory) {
    try {
      factory = new Function('V', 'R', src) as Factory;
    } catch (e) {
      console.error(src);
      throw new MathError('Internal compile error');
    }
    if (FACTORIES.size >= 2000) FACTORIES.clear();
    FACTORIES.set(src, factory);
  }
  return { fn: factory(V, R), type: out.t, src };
}

type Factory = (V: Record<string, unknown>, R: unknown) => (...a: number[]) => any;
/**
 * Compiled code by source. Every keystroke rebuilds every expression; reusing the same function
 * for an unchanged one skips `new Function` and keeps the JIT's optimized code for plotting.
 */
const FACTORIES = new Map<string, Factory>();

export { num };
