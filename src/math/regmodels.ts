// Catalog of one-click regression models, with data-driven starting guesses for nonlinear fits.

export interface RegModelDef {
  kind: string;
  label: string;
  /** plain-text formula shown in menus */
  formula: string;
  /** base parameter letters, in display order */
  params: string[];
  /** LaTeX right-hand side given the x variable's LaTeX and the parameters' LaTeX */
  rhs(x: string, p: string[]): string;
  /** preview shape: t in [0,1] → y in [0,1] */
  icon(t: number): number;
  /** starting values (by base letter) estimated from the data */
  guess?(xs: number[], ys: number[]): Record<string, number> | null;
}

/** ordinary least squares line through (xs, ys): returns [intercept, slope] */
function line(xs: number[], ys: number[]): [number, number] | null {
  const n = xs.length;
  if (n < 2) return null;
  let sx = 0,
    sy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
  }
  const mx = sx / n,
    my = sy / n;
  let sxx = 0,
    sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  return [my - slope * mx, slope];
}

const pairs = (xs: number[], ys: number[], ok: (x: number, y: number) => boolean) => {
  const px: number[] = [],
    py: number[] = [];
  for (let i = 0; i < Math.min(xs.length, ys.length); i++) if (Number.isFinite(xs[i]) && Number.isFinite(ys[i]) && ok(xs[i], ys[i])) px.push(xs[i]), py.push(ys[i]);
  return [px, py] as const;
};

export const REG_MODELS: RegModelDef[] = [
  {
    kind: 'linear',
    label: 'Linear',
    formula: 'y = mx + b',
    params: ['m', 'b'],
    rhs: (x, [m, b]) => `${m}${x}+${b}`,
    icon: (t) => 0.1 + 0.8 * t,
  },
  {
    kind: 'quadratic',
    label: 'Quadratic',
    formula: 'y = ax² + bx + c',
    params: ['a', 'b', 'c'],
    rhs: (x, [a, b, c]) => `${a}${x}^{2}+${b}${x}+${c}`,
    icon: (t) => 0.1 + 3.2 * (t - 0.5) ** 2,
  },
  {
    kind: 'cubic',
    label: 'Cubic',
    formula: 'y = ax³ + bx² + cx + d',
    params: ['a', 'b', 'c', 'd'],
    rhs: (x, [a, b, c, d]) => `${a}${x}^{3}+${b}${x}^{2}+${c}${x}+${d}`,
    icon: (t) => 0.5 + 0.4 * Math.sin((t - 0.5) * 6.5) * Math.min(1, 4 * Math.abs(t - 0.5) + 0.3) * 0.9 + (t - 0.5) * 0.2,
  },
  {
    kind: 'quartic',
    label: 'Quartic',
    formula: 'y = ax⁴ + bx³ + cx² + dx + f',
    params: ['a', 'b', 'c', 'd', 'f'],
    rhs: (x, [a, b, c, d, f]) => `${a}${x}^{4}+${b}${x}^{3}+${c}${x}^{2}+${d}${x}+${f}`,
    icon: (t) => {
      const u = (t - 0.5) * 2.2;
      return 0.15 + 0.7 * (u ** 4 - 1.2 * u * u + 0.36) / 0.6;
    },
  },
  {
    kind: 'exponential',
    label: 'Exponential',
    formula: 'y = a·bˣ',
    params: ['a', 'b'],
    rhs: (x, [a, b]) => `${a}${b}^{${x}}`,
    icon: (t) => 0.08 + 0.84 * (Math.exp(3 * t) - 1) / (Math.exp(3) - 1),
    guess(xs, ys) {
      const [px, py] = pairs(xs, ys, (_, y) => y > 0);
      const l = line(px, py.map(Math.log));
      if (!l) return null;
      return { a: Math.exp(l[0]), b: Math.exp(l[1]) };
    },
  },
  {
    kind: 'logarithmic',
    label: 'Logarithmic',
    formula: 'y = a + b·ln x',
    params: ['a', 'b'],
    rhs: (x, [a, b]) => `${a}+${b}\\ln\\left(${x}\\right)`,
    icon: (t) => 0.1 + 0.8 * Math.log(1 + 9 * t) / Math.log(10),
  },
  {
    kind: 'power',
    label: 'Power',
    formula: 'y = a·xᵇ',
    params: ['a', 'b'],
    rhs: (x, [a, b]) => `${a}${x}^{${b}}`,
    icon: (t) => 0.1 + 0.8 * Math.pow(t, 0.45),
    guess(xs, ys) {
      const [px, py] = pairs(xs, ys, (x, y) => x > 0 && y > 0);
      const l = line(px.map(Math.log), py.map(Math.log));
      if (!l) return null;
      return { a: Math.exp(l[0]), b: l[1] };
    },
  },
  {
    kind: 'logistic',
    label: 'Logistic',
    formula: 'y = c / (1 + a·e⁻ᵇˣ)',
    params: ['c', 'a', 'b'],
    rhs: (x, [c, a, b]) => `\\frac{${c}}{1+${a}e^{-${b}${x}}}`,
    icon: (t) => 0.1 + 0.8 / (1 + Math.exp(-12 * (t - 0.5))),
    guess(xs, ys) {
      const [px, py] = pairs(xs, ys, () => true);
      if (px.length < 3) return null;
      const top = Math.max(...py);
      if (!(top > 0)) return null;
      const c = top * 1.05;
      const [qx, qy] = pairs(px, py, (_, y) => y > 0 && y < c);
      // ln(c/y − 1) = ln a − b·x
      const l = line(qx, qy.map((y) => Math.log(c / y - 1)));
      if (!l) return null;
      return { c, a: Math.exp(l[0]), b: -l[1] };
    },
  },
  {
    kind: 'sinusoidal',
    label: 'Sinusoidal',
    formula: 'y = a·sin(bx + c) + d',
    params: ['a', 'b', 'c', 'd'],
    rhs: (x, [a, b, c, d]) => `${a}\\sin\\left(${b}${x}+${c}\\right)+${d}`,
    icon: (t) => 0.5 + 0.38 * Math.sin(t * 4 * Math.PI),
    guess(xs, ys) {
      const [px0, py0] = pairs(xs, ys, () => true);
      if (px0.length < 4) return null;
      const order = px0.map((_, i) => i).sort((i, j) => px0[i] - px0[j]);
      const px = order.map((i) => px0[i]);
      const py = order.map((i) => py0[i]);
      const d = py.reduce((s, v) => s + v, 0) / py.length;
      const a = (Math.max(...py) - Math.min(...py)) / 2 || 1;
      // period from mean crossings
      const cross: number[] = [];
      for (let i = 1; i < py.length; i++) {
        const u = py[i - 1] - d,
          v = py[i] - d;
        if (u === 0 || u > 0 !== v > 0) cross.push(px[i - 1] + (px[i] - px[i - 1]) * (u / (u - v || 1)));
      }
      const span = px[px.length - 1] - px[0] || 1;
      const half = cross.length >= 2 ? (cross[cross.length - 1] - cross[0]) / (cross.length - 1) : span / 2;
      const b = Math.PI / (half || span);
      // phase by grid search
      let bestC = 0,
        bestS = Infinity;
      for (let k = 0; k < 72; k++) {
        const c = (k / 72) * 2 * Math.PI;
        let s = 0;
        for (let i = 0; i < px.length; i++) s += (a * Math.sin(b * px[i] + c) + d - py[i]) ** 2;
        if (s < bestS) {
          bestS = s;
          bestC = c;
        }
      }
      return { a, b, c: bestC, d };
    },
  },
];

export const regModel = (kind: string) => REG_MODELS.find((m) => m.kind === kind);

/** SVG path for a model's preview icon in a w×h box */
export function regIconPath(m: RegModelDef, w = 40, h = 26): string {
  let d = '';
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    const y = Math.max(0, Math.min(1, m.icon(t)));
    d += `${i ? 'L' : 'M'}${(2 + t * (w - 4)).toFixed(1)} ${(h - 2 - y * (h - 4)).toFixed(1)}`;
  }
  return d;
}

/**
 * Parameter names for a model that don't collide with names in use: plain letters when all are
 * free, otherwise the same subscript for every parameter (a_2, b_2, ...).
 */
export function allocParams(model: RegModelDef, used: Set<string>): string[] {
  if (model.params.every((p) => !used.has(p))) return [...model.params];
  for (let k = 1; ; k++) {
    const names = model.params.map((p) => `${p}_${k}`);
    if (names.every((n) => !used.has(n))) return names;
  }
}

export const nameLatex = (n: string) => {
  const [b, s] = n.split('_');
  return s === undefined ? b : `${b}_{${s}}`;
};

/** LaTeX for `y ~ model(x)` */
export function regressionLatex(model: RegModelDef, xName: string, yName: string, params: string[]): string {
  return `${nameLatex(yName)}\\sim ${model.rhs(nameLatex(xName), params.map(nameLatex))}`;
}
