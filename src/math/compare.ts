// Helpers for the top-level comparison operators of an expression's LaTeX.
// "Top-level" excludes conditions inside braces/fences, e.g. piecewise {x<0: ...}.

export interface CmpSpan {
  start: number;
  end: number;
  dir: '<' | '>';
  inclusive: boolean;
}

const CMDS: Record<string, { dir: '<' | '>'; inclusive: boolean }> = {
  lt: { dir: '<', inclusive: false },
  gt: { dir: '>', inclusive: false },
  le: { dir: '<', inclusive: true },
  leq: { dir: '<', inclusive: true },
  leqslant: { dir: '<', inclusive: true },
  ge: { dir: '>', inclusive: true },
  geq: { dir: '>', inclusive: true },
  geqslant: { dir: '>', inclusive: true },
};

export function comparisonSpans(latex: string): CmpSpan[] {
  const out: CmpSpan[] = [];
  let depth = 0;
  let i = 0;
  while (i < latex.length) {
    const c = latex[i];
    if (c === '\\') {
      let j = i + 1;
      while (j < latex.length && /[a-zA-Z]/.test(latex[j])) j++;
      const name = latex.slice(i + 1, j);
      if (!name) {
        i += 2; // escaped char like \{ \}
        continue;
      }
      if (name === 'left') depth++;
      else if (name === 'right') depth--;
      else if (depth === 0 && name in CMDS) {
        // swallow one trailing space that belongs to the command
        const end = latex[j] === ' ' ? j + 1 : j;
        out.push({ start: i, end, ...CMDS[name] });
      }
      i = j;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (depth === 0 && (c === '<' || c === '>')) {
      const inclusive = latex[i + 1] === '=';
      out.push({ start: i, end: i + (inclusive ? 2 : 1), dir: c, inclusive });
      i += inclusive ? 2 : 1;
      continue;
    } else if (depth === 0 && (c === '≤' || c === '≥')) out.push({ start: i, end: i + 1, dir: c === '≤' ? '<' : '>', inclusive: true });
    i++;
  }
  return out;
}

/** Make every top-level comparison inclusive (≤ ≥) or strict (< >) */
export function setInclusive(latex: string, inclusive: boolean): string {
  const spans = comparisonSpans(latex);
  let out = latex;
  for (let k = spans.length - 1; k >= 0; k--) {
    const s = spans[k];
    const rep = inclusive ? (s.dir === '<' ? '\\le ' : '\\ge ') : s.dir;
    out = out.slice(0, s.start) + rep + out.slice(s.end);
  }
  return out;
}
