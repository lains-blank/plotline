// LaTeX (MathLive dialect) → AST parser
import { CmpOp, MathError, Node, Stmt, num } from './ast';
import { FUNCTION_SET, GREEK, KEYWORDS, WORD_IDS } from './names';

type Tok =
  | { k: 'num'; v: string }
  | { k: 'id'; v: string }
  | { k: 'letter'; v: string }
  | { k: 'fn'; v: string }
  | { k: 'kw'; v: string }
  | { k: 'sym'; v: string }
  | { k: 'lb' }
  | { k: 'rb' }
  | { k: 'lbrace' }
  | { k: 'rbrace' }
  | { k: 'absL' }
  | { k: 'absR' }
  | { k: 'bar' }
  | { k: 'cmd'; v: string };

const SKIP_CMDS = new Set([
  'displaystyle', 'textstyle', 'scriptstyle', 'mathstrut', 'quad', 'qquad', 'limits', 'nolimits', 'left.', 'right.',
  'strut', 'mathord', 'mathbin', 'mathrel', 'mathopen', 'mathclose', 'mathpunct', 'big', 'Big', 'bigl', 'bigr', 'Bigl',
  'Bigr', 'operatorname', // handled specially; listed to be safe
]);

const SIMPLE_CMDS: Record<string, Tok> = {
  cdot: { k: 'sym', v: '*' },
  times: { k: 'sym', v: '*' },
  ast: { k: 'sym', v: '*' },
  div: { k: 'sym', v: '/' },
  le: { k: 'sym', v: '<=' },
  leq: { k: 'sym', v: '<=' },
  leqslant: { k: 'sym', v: '<=' },
  ge: { k: 'sym', v: '>=' },
  geq: { k: 'sym', v: '>=' },
  geqslant: { k: 'sym', v: '>=' },
  lt: { k: 'sym', v: '<' },
  gt: { k: 'sym', v: '>' },
  ne: { k: 'sym', v: '!=' },
  neq: { k: 'sym', v: '!=' },
  sim: { k: 'sym', v: '~' },
  lbrack: { k: 'sym', v: '[' },
  rbrack: { k: 'sym', v: ']' },
  lparen: { k: 'sym', v: '(' },
  rparen: { k: 'sym', v: ')' },
  lbrace: { k: 'lbrace' },
  rbrace: { k: 'rbrace' },
  vert: { k: 'bar' },
  lvert: { k: 'bar' },
  rvert: { k: 'bar' },
  mid: { k: 'bar' },
  ldots: { k: 'sym', v: '...' },
  dots: { k: 'sym', v: '...' },
  cdots: { k: 'sym', v: '...' },
  dotsc: { k: 'sym', v: '...' },
  prime: { k: 'sym', v: "'" },
  infty: { k: 'id', v: 'infty' },
  exponentialE: { k: 'letter', v: 'e' },
  differentialD: { k: 'letter', v: 'd' },
  frac: { k: 'cmd', v: 'frac' },
  dfrac: { k: 'cmd', v: 'frac' },
  tfrac: { k: 'cmd', v: 'frac' },
  sqrt: { k: 'cmd', v: 'sqrt' },
  sum: { k: 'cmd', v: 'sum' },
  prod: { k: 'cmd', v: 'prod' },
  int: { k: 'cmd', v: 'int' },
  colon: { k: 'sym', v: ':' },
  to: { k: 'sym', v: '...' },
};

const UNICODE: Record<string, Tok> = {
  'π': { k: 'id', v: 'pi' },
  'θ': { k: 'id', v: 'theta' },
  'τ': { k: 'id', v: 'tau' },
  '∞': { k: 'id', v: 'infty' },
  '≤': { k: 'sym', v: '<=' },
  '≥': { k: 'sym', v: '>=' },
  '·': { k: 'sym', v: '*' },
  '×': { k: 'sym', v: '*' },
  '÷': { k: 'sym', v: '/' },
  '−': { k: 'sym', v: '-' },
  '…': { k: 'sym', v: '...' },
};

function readGroupRaw(s: string, i: number): [string, number] {
  // s[i] should be '{'; returns contents and index after closing brace
  while (s[i] === ' ') i++;
  if (s[i] !== '{') {
    // single char argument
    return [s[i] ?? '', i + 1];
  }
  let depth = 0;
  const start = i + 1;
  for (; i < s.length; i++) {
    if (s[i] === '\\') {
      i++;
      continue;
    }
    if (s[i] === '{') depth++;
    else if (s[i] === '}') {
      depth--;
      if (depth === 0) return [s.slice(start, i), i + 1];
    }
  }
  throw new MathError('Unbalanced braces');
}

export function tokenize(s: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  const n = s.length;
  const prevIsScript = () => {
    const p = out[out.length - 1];
    return p && p.k === 'sym' && (p.v === '^' || p.v === '_');
  };
  while (i < n) {
    const c = s[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '&') {
      i++;
      continue;
    }
    if (c === '\\') {
      i++;
      let name = '';
      if (/[a-zA-Z]/.test(s[i] ?? '')) {
        while (i < n && /[a-zA-Z]/.test(s[i])) name += s[i++];
        if (s[i] === '*') i++; // \operatorname*
      } else {
        name = s[i++] ?? '';
      }
      if (name === '{') out.push({ k: 'lbrace' });
      else if (name === '}') out.push({ k: 'rbrace' });
      else if (name === '|') out.push({ k: 'bar' });
      else if (name === '~') out.push({ k: 'sym', v: '~' });
      else if (name === ',' || name === ';' || name === ':' || name === '!' || name === ' ' || name === '>') continue;
      else if (name === '%') out.push({ k: 'sym', v: '%' });
      else if (name === 'left' || name === 'right') {
        const isLeft = name === 'left';
        while (s[i] === ' ') i++;
        let d = '';
        if (s[i] === '\\') {
          i++;
          if (/[a-zA-Z]/.test(s[i] ?? '')) while (i < n && /[a-zA-Z]/.test(s[i])) d += s[i++];
          else d = s[i++];
        } else d = s[i++] ?? '';
        if (d === '(' || d === 'lparen') out.push({ k: 'sym', v: isLeft ? '(' : ')' });
        else if (d === ')' || d === 'rparen') out.push({ k: 'sym', v: ')' });
        else if (d === '[' || d === 'lbrack') out.push({ k: 'sym', v: '[' });
        else if (d === ']' || d === 'rbrack') out.push({ k: 'sym', v: ']' });
        else if (d === '{' || d === 'lbrace') out.push({ k: 'lbrace' });
        else if (d === '}' || d === 'rbrace') out.push({ k: 'rbrace' });
        else if (d === '|' || d === 'vert' || d === 'lvert' || d === 'rvert' || d === 'mid')
          out.push(isLeft ? { k: 'absL' } : { k: 'absR' });
        else if (d === '.') continue;
        else if (d === 'langle') out.push({ k: 'sym', v: '(' });
        else if (d === 'rangle') out.push({ k: 'sym', v: ')' });
        else throw new MathError(`Unsupported delimiter ${d}`);
      } else if (name in SIMPLE_CMDS) {
        out.push(SIMPLE_CMDS[name]);
        // \frac12 or \sqrt2: unbraced digit arguments are single characters
        const nargs = name === 'frac' || name === 'dfrac' || name === 'tfrac' ? 2 : name === 'sqrt' ? 1 : 0;
        for (let a = 0; a < nargs; a++) {
          while (s[i] === ' ') i++;
          if (/[0-9]/.test(s[i] ?? '')) out.push({ k: 'num', v: s[i++] });
          else break;
        }
      }
      else if (GREEK.has(name)) out.push({ k: 'id', v: name });
      else if (FUNCTION_SET.has(name)) out.push({ k: 'fn', v: name });
      else if (name === 'operatorname' || name === 'mathrm' || name === 'text' || name === 'mathit' || name === 'textrm' || name === 'mathbf' || name === 'mathsf') {
        const [raw, j] = readGroupRaw(s, i);
        i = j;
        const word = raw.replace(/\\[a-zA-Z]+/g, '').replace(/[^a-zA-Z0-9]/g, '');
        if (!word) continue;
        if (FUNCTION_SET.has(word)) out.push({ k: 'fn', v: word });
        else if (KEYWORDS.has(word)) out.push({ k: 'kw', v: word });
        else if (/^\d+$/.test(word)) out.push({ k: 'num', v: word });
        else for (const ch of word) out.push(/\d/.test(ch) ? { k: 'num', v: ch } : { k: 'letter', v: ch });
      } else if (name === 'placeholder') {
        if (s[i] === '[') {
          while (i < n && s[i] !== ']') i++;
          i++;
        }
        const [raw, j] = readGroupRaw(s, i);
        i = j;
        if (raw.trim()) {
          out.push(...tokenize(raw));
        } else out.push({ k: 'cmd', v: 'placeholder' });
      } else if (SKIP_CMDS.has(name)) continue;
      else if (name === 'boxed' || name === 'mathbb') continue;
      else throw new MathError(`Unknown command \\${name}`);
      continue;
    }
    if (c === '{') {
      out.push({ k: 'lb' });
      i++;
      continue;
    }
    if (c === '}') {
      out.push({ k: 'rb' });
      i++;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i + 1] ?? ''))) {
      if (prevIsScript()) {
        out.push({ k: 'num', v: c });
        i++;
        continue;
      }
      let j = i;
      while (j < n && /[0-9]/.test(s[j])) j++;
      if (s[j] === '.' && s[j + 1] !== '.') {
        j++;
        while (j < n && /[0-9]/.test(s[j])) j++;
      }
      // allow thin spaces inside numbers like 1{,}000 (MathLive) - skip
      out.push({ k: 'num', v: s.slice(i, j) });
      i = j;
      continue;
    }
    if (c === '.') {
      if (s[i + 1] === '.' && s[i + 2] === '.') {
        out.push({ k: 'sym', v: '...' });
        i += 3;
      } else {
        out.push({ k: 'sym', v: '.' });
        i++;
      }
      continue;
    }
    if (/[a-zA-Z]/.test(c)) {
      out.push({ k: 'letter', v: c });
      i++;
      continue;
    }
    if (c === '<' || c === '>') {
      if (s[i + 1] === '=') {
        out.push({ k: 'sym', v: c + '=' });
        i += 2;
      } else {
        out.push({ k: 'sym', v: c });
        i++;
      }
      continue;
    }
    if (c === '!' && s[i + 1] === '=') {
      out.push({ k: 'sym', v: '!=' });
      i += 2;
      continue;
    }
    if ('+-*/^_(),:=~!\'[];%'.includes(c)) {
      out.push({ k: 'sym', v: c === ';' ? ',' : c });
      i++;
      continue;
    }
    if (c === '|') {
      out.push({ k: 'bar' });
      i++;
      continue;
    }
    if (c in UNICODE) {
      out.push(UNICODE[c]);
      i++;
      continue;
    }
    throw new MathError(`Unexpected character '${c}'`);
  }
  return mergeComparisons(mergeLetters(out));
}

/** `<` or `>` directly followed by `=` (e.g. \lt= from the editor) means ≤ / ≥ */
function mergeComparisons(toks: Tok[]): Tok[] {
  const out: Tok[] = [];
  for (const t of toks) {
    const p = out[out.length - 1];
    if (t.k === 'sym' && t.v === '=' && p && p.k === 'sym' && (p.v === '<' || p.v === '>')) {
      out[out.length - 1] = { k: 'sym', v: p.v + '=' };
      continue;
    }
    out.push(t);
  }
  return out;
}

const WORDS = [...FUNCTION_SET, ...Object.keys(WORD_IDS), ...KEYWORDS].sort((a, b) => b.length - a.length);

function mergeLetters(toks: Tok[]): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < toks.length) {
    const t = toks[i];
    if (t.k !== 'letter') {
      out.push(t);
      i++;
      continue;
    }
    // collect run
    let j = i;
    let run = '';
    while (j < toks.length && toks[j].k === 'letter') run += (toks[j] as { v: string }).v, j++;
    // Don't merge into words if the run is immediately followed by a subscript on its last letter
    let p = 0;
    while (p < run.length) {
      let matched = '';
      if (run.length - p >= 2) {
        for (const w of WORDS) {
          if (w.length <= run.length - p && run.startsWith(w, p)) {
            matched = w;
            break;
          }
        }
      }
      if (matched) {
        if (FUNCTION_SET.has(matched)) out.push({ k: 'fn', v: matched });
        else if (KEYWORDS.has(matched)) out.push({ k: 'kw', v: matched });
        else out.push({ k: 'id', v: WORD_IDS[matched] });
        p += matched.length;
      } else {
        out.push({ k: 'id', v: run[p] });
        p++;
      }
    }
    i = j;
  }
  return out;
}

const TRIG_LIKE = new Set(['sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'sinh', 'cosh', 'tanh', 'sech', 'csch', 'coth']);
const REL_OPS = new Set(['=', '<', '>', '<=', '>=']);

class Parser {
  toks: Tok[];
  pos = 0;
  absDepth = 0;
  stopAtDiff = 0;
  constructor(toks: Tok[]) {
    this.toks = toks;
  }
  peek(o = 0): Tok | undefined {
    return this.toks[this.pos + o];
  }
  isSym(v: string, o = 0) {
    const t = this.peek(o);
    return !!t && t.k === 'sym' && t.v === v;
  }
  next(): Tok {
    const t = this.toks[this.pos++];
    if (!t) throw new MathError('Incomplete expression');
    return t;
  }
  expectSym(v: string) {
    const t = this.next();
    if (t.k !== 'sym' || t.v !== v) throw new MathError(`Expected '${v}'`);
  }
  expect(k: Tok['k']) {
    const t = this.next();
    if (t.k !== k) throw new MathError(k === 'rb' ? "Expected '}'" : `Unexpected token`);
  }
  atEnd() {
    return this.pos >= this.toks.length;
  }

  statement(): Stmt {
    if (this.atEnd()) throw new MathError('empty');
    const first = this.expr();
    if (this.isSym('~')) {
      this.next();
      const rhs = this.expr();
      if (!this.atEnd()) this.unexpected();
      return { kind: 'reg', lhs: first, rhs };
    }
    const items = [first];
    const ops: CmpOp[] = [];
    while (!this.atEnd()) {
      const t = this.peek()!;
      if (t.k === 'sym' && REL_OPS.has(t.v)) {
        this.next();
        ops.push(t.v as CmpOp);
        items.push(this.expr());
      } else if (t.k === 'sym' && t.v === '!=') throw new MathError('≠ is not supported');
      else this.unexpected();
    }
    if (!ops.length) return { kind: 'expr', e: first };
    return { kind: 'rel', ops, items };
  }

  unexpected(): never {
    const t = this.peek();
    if (!t) throw new MathError('Incomplete expression');
    if (t.k === 'sym') {
      if (t.v === ')' || t.v === ']') throw new MathError(`Unmatched '${t.v}'`);
      throw new MathError(`Unexpected '${t.v}'`);
    }
    if (t.k === 'rbrace') throw new MathError("Unmatched '}'");
    throw new MathError('Unexpected token');
  }

  relation(): Node {
    const a = this.expr();
    const t = this.peek();
    if (t && t.k === 'sym' && REL_OPS.has(t.v)) {
      const items = [a];
      const ops: CmpOp[] = [];
      while (true) {
        const u = this.peek();
        if (u && u.k === 'sym' && REL_OPS.has(u.v)) {
          this.next();
          ops.push(u.v as CmpOp);
          items.push(this.expr());
        } else break;
      }
      return { t: 'cmp', ops, items };
    }
    return a;
  }

  expr(): Node {
    let left = this.term();
    while (true) {
      if (this.isSym('+')) {
        this.next();
        left = { t: 'op', op: '+', a: left, b: this.term() };
      } else if (this.isSym('-')) {
        this.next();
        left = { t: 'op', op: '-', a: left, b: this.term() };
      } else break;
    }
    return left;
  }

  canStartFactor(noFn = false): boolean {
    const t = this.peek();
    if (!t) return false;
    switch (t.k) {
      case 'num':
        return true;
      case 'id':
        if (this.stopAtDiff && t.v === 'd') {
          const u = this.peek(1);
          if (u && u.k === 'id') return false;
        }
        return true;
      case 'fn':
        return !noFn;
      case 'cmd':
        return true;
      case 'lbrace':
      case 'absL':
        return true;
      case 'bar':
        return this.absDepth === 0;
      case 'sym':
        return t.v === '(' || t.v === '[';
      default:
        return false;
    }
  }

  term(): Node {
    let left = this.unary();
    while (true) {
      if (this.isSym('*')) {
        this.next();
        left = { t: 'op', op: '*', a: left, b: this.unary() };
      } else if (this.isSym('/')) {
        this.next();
        left = { t: 'op', op: '/', a: left, b: this.unary() };
      } else if (this.canStartFactor()) {
        left = { t: 'op', op: '*', a: left, b: this.power() };
      } else break;
    }
    return left;
  }

  unary(): Node {
    if (this.isSym('-')) {
      this.next();
      const a = this.unary();
      if (a.t === 'num') return num(-a.v);
      return { t: 'neg', a };
    }
    if (this.isSym('+')) {
      this.next();
      return this.unary();
    }
    return this.power();
  }

  power(): Node {
    const base = this.postfix();
    if (this.isSym('^')) {
      this.next();
      const e = this.scriptArg();
      let r: Node = { t: 'op', op: '^', a: base, b: e };
      // postfix after power, e.g. x^2! (rare)
      while (this.isSym('!')) {
        this.next();
        r = { t: 'fact', a: r };
      }
      return r;
    }
    return base;
  }

  /** Argument of ^ or _ : a braced group or single token */
  scriptArg(): Node {
    const t = this.peek();
    if (!t) throw new MathError('Incomplete exponent');
    if (t.k === 'lb') {
      this.next();
      const saveAbs = this.absDepth;
      this.absDepth = 0;
      const saveD = this.stopAtDiff;
      this.stopAtDiff = 0;
      if (this.peek()?.k === 'rb') throw new MathError('Empty exponent');
      const e = this.expr();
      this.absDepth = saveAbs;
      this.stopAtDiff = saveD;
      this.expect('rb');
      return e;
    }
    if (t.k === 'num') {
      this.next();
      return num(parseFloat(t.v));
    }
    if (t.k === 'id') {
      this.next();
      return { t: 'id', name: t.v };
    }
    if (t.k === 'sym' && t.v === '-') {
      this.next();
      const a = this.scriptArg();
      return a.t === 'num' ? num(-a.v) : { t: 'neg', a };
    }
    return this.primary();
  }

  /** Count prime marks following a name: f' or f^{\prime} */
  primes(): number {
    let n = 0;
    while (this.isSym("'")) {
      this.next();
      n++;
    }
    if (this.isSym('^') && this.peek(1)?.k === 'lb' && this.peek(2)?.k === 'sym' && (this.peek(2) as any).v === "'") {
      this.next();
      this.next();
      while (this.isSym("'")) {
        this.next();
        n++;
      }
      this.expect('rb');
    }
    return n;
  }

  subscriptText(): string {
    this.expectSym('_');
    const t = this.next();
    const tokText = (u: Tok): string => {
      if (u.k === 'num' || u.k === 'id' || u.k === 'letter' || u.k === 'fn' || u.k === 'kw') return u.v;
      throw new MathError('Invalid subscript');
    };
    if (t.k === 'lb') {
      let s = '';
      while (this.peek() && this.peek()!.k !== 'rb') s += tokText(this.next());
      this.expect('rb');
      if (!s) throw new MathError('Empty subscript');
      return s;
    }
    return tokText(t);
  }

  postfix(): Node {
    let base = this.primary();
    while (true) {
      if (this.isSym('%')) {
        this.next();
        base = { t: 'op', op: '*', a: base, b: num(0.01) };
      } else if (this.isSym('!')) {
        this.next();
        base = { t: 'fact', a: base };
      } else if (this.isSym('[') && (base.t === 'id' || base.t === 'list' || base.t === 'index' || base.t === 'range' || base.t === 'member' || (base.t === 'call' && base.paren))) {
        this.next();
        const i = this.listBody(']');
        base = { t: 'index', a: base, i };
      } else if (this.isSym('.') && this.peek(1)?.k === 'id' && ['x', 'y'].includes((this.peek(1) as any).v)) {
        this.next();
        const p = this.next() as { v: string };
        base = { t: 'member', a: base, prop: p.v };
      } else break;
    }
    return base;
  }

  parenArgs(): Node[] {
    this.expectSym('(');
    const args: Node[] = [];
    const saveAbs = this.absDepth;
    this.absDepth = 0;
    const saveD = this.stopAtDiff;
    this.stopAtDiff = 0;
    if (this.isSym(')')) {
      this.next();
      this.absDepth = saveAbs;
      this.stopAtDiff = saveD;
      return args;
    }
    while (true) {
      args.push(this.relation());
      if (this.isSym(',')) {
        this.next();
        continue;
      }
      if (this.isSym(')')) {
        this.next();
        break;
      }
      if (this.atEnd()) throw new MathError("Missing ')'");
      this.unexpected();
    }
    this.absDepth = saveAbs;
    this.stopAtDiff = saveD;
    return args;
  }

  /** Parses the contents of [...] (list, range, comprehension, or index) up to the closing bracket */
  listBody(close: string): Node {
    const saveAbs = this.absDepth;
    this.absDepth = 0;
    const saveD = this.stopAtDiff;
    this.stopAtDiff = 0;
    const items: Node[] = [];
    let ell = -1;
    if (this.isSym(close)) {
      this.next();
      this.absDepth = saveAbs;
      this.stopAtDiff = saveD;
      return { t: 'list', items: [] };
    }
    while (true) {
      if (this.isSym('...')) {
        if (ell >= 0) throw new MathError('Too many ...');
        this.next();
        ell = items.length;
        if (this.isSym(',')) this.next();
        continue;
      }
      items.push(this.relation());
      const t = this.peek();
      if (t?.k === 'kw' && t.v === 'for') {
        if (items.length !== 1 || ell >= 0) throw new MathError("Unexpected 'for'");
        this.next();
        const vars: { name: string; list: Node }[] = [];
        while (true) {
          const v = this.next();
          if (v.k !== 'id') throw new MathError("Expected variable after 'for'");
          let name = v.v;
          if (this.isSym('_')) name += '_' + this.subscriptText();
          this.expectSym('=');
          vars.push({ name, list: this.expr() });
          if (this.isSym(',')) {
            this.next();
            continue;
          }
          break;
        }
        this.expectSym(close);
        this.absDepth = saveAbs;
        this.stopAtDiff = saveD;
        return { t: 'comp', body: items[0], vars };
      }
      if (this.isSym(',')) {
        this.next();
        continue;
      }
      if (this.isSym('...')) continue;
      if (this.isSym(close)) {
        this.next();
        break;
      }
      if (this.atEnd()) throw new MathError(`Missing '${close}'`);
      this.unexpected();
    }
    this.absDepth = saveAbs;
    this.stopAtDiff = saveD;
    if (ell >= 0) {
      const before = items.slice(0, ell);
      const after = items.slice(ell);
      if (after.length !== 1 || before.length < 1 || before.length > 2) throw new MathError('Invalid range');
      return before.length === 1
        ? { t: 'range', start: before[0], end: after[0] }
        : { t: 'range', start: before[0], next: before[1], end: after[0] };
    }
    return { t: 'list', items };
  }

  /** Argument of a function written without parentheses, e.g. sin 2x */
  fnArg(): Node {
    if (!this.canStartFactor(false) && !this.isSym('-')) throw new MathError('Function needs an argument');
    if (this.isSym('-')) {
      this.next();
      return { t: 'neg', a: this.fnArg() };
    }
    let left = this.power();
    while (this.canStartFactor(true)) left = { t: 'op', op: '*', a: left, b: this.power() };
    return left;
  }

  fnCall(name: string): Node {
    let base: Node | undefined;
    let power: Node | undefined;
    for (let k = 0; k < 2; k++) {
      if (this.isSym('_') && !base) {
        this.next();
        base = this.scriptArg();
      } else if (this.isSym('^') && !power) {
        this.next();
        power = this.scriptArg();
      }
    }
    if (power && TRIG_LIKE.has(name) && power.t === 'num' && power.v === -1) {
      name = 'arc' + name;
      power = undefined;
    }
    let args: Node[];
    let paren = false;
    if (this.isSym('(')) {
      args = this.parenArgs();
      paren = true;
    } else args = [this.fnArg()];
    const node: Node = { t: 'call', name, args, paren };
    if (base) node.base = base;
    if (power) node.power = power;
    return node;
  }

  isDerivFrac(): string | null {
    // pattern: lb d rb lb d X (_sub)? rb
    const p = (o: number) => this.peek(o);
    const isD = (t: Tok | undefined) => !!t && (t.k === 'id' || t.k === 'letter') && t.v === 'd';
    if (p(0)?.k !== 'lb' || !isD(p(1)) || p(2)?.k !== 'rb' || p(3)?.k !== 'lb' || !isD(p(4))) return null;
    const x = p(5);
    if (!x || x.k !== 'id') return null;
    let o = 6;
    let name = x.v;
    if (p(o)?.k === 'sym' && (p(o) as any).v === '_') {
      const s = p(o + 1);
      if (s && (s.k === 'num' || s.k === 'id')) {
        name += '_' + s.v;
        o += 2;
      } else if (s?.k === 'lb') {
        let q = o + 2;
        let sub = '';
        while (p(q) && p(q)!.k !== 'rb') sub += (p(q) as any).v ?? '', q++;
        name += '_' + sub;
        o = q + 1;
      }
    }
    if (p(o)?.k !== 'rb') return null;
    this.pos += o + 1;
    return name;
  }

  /** A braced argument such as {x+1}; `what` names the construct in the error for an empty one */
  group(what: string): Node {
    const t = this.peek();
    if (t?.k === 'lb') {
      this.next();
      if (this.peek()?.k === 'rb') throw new MathError(`Incomplete ${what}`);
      const saveAbs = this.absDepth;
      this.absDepth = 0;
      const saveD = this.stopAtDiff;
      this.stopAtDiff = 0;
      const e = this.expr();
      this.absDepth = saveAbs;
      this.stopAtDiff = saveD;
      this.expect('rb');
      return e;
    }
    return this.scriptArg();
  }

  primary(): Node {
    const t = this.next();
    switch (t.k) {
      case 'num':
        return num(parseFloat(t.v));
      case 'id': {
        let name = t.v;
        if (this.isSym('_')) name += '_' + this.subscriptText();
        const pr = this.primes();
        if (pr > 0) {
          if (!this.isSym('(')) throw new MathError(`Use ${name}'(x) to take a derivative`);
          return { t: 'call', name, args: this.parenArgs(), prime: pr, paren: true };
        }
        if (this.isSym('(')) return { t: 'call', name, args: this.parenArgs(), paren: true };
        return { t: 'id', name };
      }
      case 'letter':
        return { t: 'id', name: t.v };
      case 'fn':
        return this.fnCall(t.v);
      case 'kw':
        throw new MathError(`Unexpected '${t.v}'`);
      case 'sym': {
        if (t.v === '(') {
          this.pos--;
          const items = this.parenArgs();
          if (items.length === 0) throw new MathError('Empty parentheses');
          if (items.length === 1) return items[0];
          return { t: 'tuple', items };
        }
        if (t.v === '[') return this.listBody(']');
        this.pos--;
        return this.unexpected();
      }
      case 'lbrace': {
        const saveAbs = this.absDepth;
        this.absDepth = 0;
        const cases: { cond: Node | null; val: Node | null }[] = [];
        if (this.peek()?.k === 'rbrace') throw new MathError('Empty braces');
        while (true) {
          const c = this.relation();
          if (this.isSym(':')) {
            this.next();
            cases.push({ cond: c, val: this.expr() });
          } else if (c.t === 'cmp') cases.push({ cond: c, val: null });
          else cases.push({ cond: null, val: c });
          if (this.isSym(',')) {
            this.next();
            continue;
          }
          if (this.peek()?.k === 'rbrace') {
            this.next();
            break;
          }
          if (this.atEnd()) throw new MathError("Missing '}'");
          this.unexpected();
        }
        this.absDepth = saveAbs;
        return { t: 'piece', cases };
      }
      case 'absL': {
        const save = this.absDepth;
        this.absDepth = 0;
        const e = this.expr();
        this.absDepth = save;
        if (this.peek()?.k !== 'absR') throw new MathError("Missing '|'");
        this.next();
        return { t: 'call', name: 'abs', args: [e], paren: true };
      }
      case 'bar': {
        this.absDepth++;
        const e = this.expr();
        this.absDepth--;
        if (this.peek()?.k !== 'bar') throw new MathError("Missing '|'");
        this.next();
        return { t: 'call', name: 'abs', args: [e], paren: true };
      }
      case 'cmd':
        return this.command(t.v);
      case 'lb': {
        // bare group: treat as parentheses
        const save = this.absDepth;
        this.absDepth = 0;
        const e = this.expr();
        this.absDepth = save;
        this.expect('rb');
        return e;
      }
      default:
        this.pos--;
        this.unexpected();
    }
  }

  command(name: string): Node {
    switch (name) {
      case 'frac': {
        const dv = this.isDerivFrac();
        if (dv) {
          const body = this.term();
          return { t: 'deriv', v: dv, body };
        }
        const a = this.group('fraction');
        const b = this.group('fraction');
        return { t: 'op', op: '/', a, b };
      }
      case 'sqrt': {
        if (this.isSym('[')) {
          this.next();
          const n = this.expr();
          this.expectSym(']');
          const a = this.group('square root');
          return { t: 'call', name: 'nthroot', args: [a, n], paren: true };
        }
        return { t: 'call', name: 'sqrt', args: [this.group('square root')], paren: true };
      }
      case 'sum':
      case 'prod': {
        let v = '';
        let from: Node | undefined;
        let to: Node | undefined;
        for (let k = 0; k < 2; k++) {
          if (this.isSym('_')) {
            this.next();
            this.expect('lb');
            const vt = this.next();
            if (vt.k !== 'id') throw new MathError('Expected index variable, e.g. n=1');
            v = vt.v;
            if (this.isSym('_')) v += '_' + this.subscriptText();
            this.expectSym('=');
            from = this.expr();
            this.expect('rb');
          } else if (this.isSym('^')) {
            this.next();
            to = this.scriptArg();
          }
        }
        if (!from || !to) throw new MathError(`${name === 'sum' ? 'Sum' : 'Product'} needs bounds`);
        const body = this.term();
        return { t: 'sum', kind: name as 'sum' | 'prod', v, from, to, body };
      }
      case 'int': {
        let from: Node | undefined;
        let to: Node | undefined;
        for (let k = 0; k < 2; k++) {
          if (this.isSym('_')) {
            this.next();
            from = this.scriptArg();
          } else if (this.isSym('^')) {
            this.next();
            to = this.scriptArg();
          }
        }
        if (!from || !to) throw new MathError('Integral needs bounds');
        this.stopAtDiff++;
        const save = this.absDepth;
        this.absDepth = 0;
        const body = this.expr();
        this.absDepth = save;
        this.stopAtDiff--;
        const d = this.next();
        if (d.k !== 'id' || d.v !== 'd') throw new MathError('Integral needs dx at the end');
        const vt = this.next();
        if (vt.k !== 'id') throw new MathError('Integral needs dx at the end');
        let v = vt.v;
        if (this.isSym('_')) v += '_' + this.subscriptText();
        return { t: 'int', v, from, to, body };
      }
      case 'placeholder':
        throw new MathError('Incomplete expression');
    }
    throw new MathError(`Unsupported \\${name}`);
  }
}

export function parse(latex: string): Stmt {
  const toks = tokenize(latex);
  const p = new Parser(toks);
  return p.statement();
}

export function parseExpr(latex: string): Node {
  const s = parse(latex);
  if (s.kind !== 'expr') throw new MathError('Expected an expression');
  return s.e;
}
