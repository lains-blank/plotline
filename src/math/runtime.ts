// Runtime helper library used by compiled expressions (passed as `R`).

export type Pt = [number, number];

const FACT: number[] = [1];
for (let i = 1; i <= 170; i++) FACT[i] = FACT[i - 1] * i;

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];

export function gamma(z: number): number {
  if (Number.isInteger(z)) {
    if (z <= 0) return NaN;
    if (z <= 171) return FACT[z - 1];
    return Infinity;
  }
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  z -= 1;
  let x = LANCZOS[0];
  for (let i = 1; i < 9; i++) x += LANCZOS[i] / (z + i);
  const t = z + 7.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
}

export function factorial(n: number): number {
  if (Number.isInteger(n)) {
    if (n < 0) return NaN;
    return n <= 170 ? FACT[n] : Infinity;
  }
  return gamma(n + 1);
}

export function erf(x: number): number {
  // Abramowitz-Stegun 7.1.26 refined with series for small |x|
  const s = Math.sign(x);
  x = Math.abs(x);
  if (x < 2.5) {
    // Taylor series (converges well here)
    let sum = x;
    let term = x;
    const x2 = x * x;
    for (let n = 1; n < 60; n++) {
      term *= -x2 / n;
      const add = term / (2 * n + 1);
      sum += add;
      if (Math.abs(add) < 1e-17 * Math.abs(sum)) break;
    }
    return (s * 2 * sum) / Math.sqrt(Math.PI);
  }
  // continued fraction for erfc
  let f = 0;
  for (let n = 60; n >= 1; n--) f = n / 2 / (x + f);
  const erfc = Math.exp(-x * x) / Math.sqrt(Math.PI) / (x + f);
  return s * (1 - erfc);
}

export function pow(a: number, b: number): number {
  if (a < 0 && !Number.isInteger(b) && Number.isFinite(b)) {
    // real odd roots: b = p/q with q odd
    for (let q = 3; q < 100; q += 2) {
      const p = b * q;
      const pr = Math.round(p);
      if (Math.abs(p - pr) < 1e-9) {
        const r = Math.pow(-a, b);
        return pr % 2 === 0 ? r : -r;
      }
    }
    return NaN;
  }
  return Math.pow(a, b);
}

export function nthroot(a: number, n: number): number {
  if (a < 0 && Number.isInteger(n) && Math.abs(n) % 2 === 1) return -Math.pow(-a, 1 / n);
  return Math.pow(a, 1 / n);
}

export function mod(a: number, b: number): number {
  const r = a - b * Math.floor(a / b);
  return r;
}

export function round(x: number, n?: number): number {
  if (n === undefined) return Math.round(x);
  const p = Math.pow(10, Math.round(n));
  return Math.round(x * p) / p;
}

export function gcd(a: number, b: number): number {
  a = Math.abs(Math.round(a));
  b = Math.abs(Math.round(b));
  while (b) [a, b] = [b, a % b];
  return a;
}
export function lcm(a: number, b: number): number {
  a = Math.round(a);
  b = Math.round(b);
  if (!a || !b) return 0;
  return Math.abs(a * b) / gcd(a, b);
}
/** gcd / lcm of a whole list (undefined for an empty one) */
export const gcdList = (L: number[]) => (L.length ? L.reduce(gcd) : NaN);
export const lcmList = (L: number[]) => (L.length ? L.reduce(lcm) : NaN);

export function nCr(n: number, r: number): number {
  if (Number.isInteger(n) && Number.isInteger(r)) {
    if (r < 0 || r > n || n < 0) return 0;
    r = Math.min(r, n - r);
    let res = 1;
    for (let i = 1; i <= r; i++) res = (res * (n - r + i)) / i;
    return Math.round(res);
  }
  return gamma(n + 1) / (gamma(r + 1) * gamma(n - r + 1));
}
export function nPr(n: number, r: number): number {
  if (Number.isInteger(n) && Number.isInteger(r)) {
    if (r < 0 || r > n || n < 0) return 0;
    let res = 1;
    for (let i = 0; i < r; i++) res *= n - i;
    return res;
  }
  return gamma(n + 1) / gamma(n - r + 1);
}

// ---------- list helpers ----------
const finite = (L: number[]) => L.filter((v) => !Number.isNaN(v));

export function total(L: number[]): number {
  let s = 0;
  for (const v of L) s += v;
  return s;
}
export function mean(L: number[]): number {
  return L.length ? total(L) / L.length : NaN;
}
export function median(L: number[]): number {
  return quantile(L, 0.5);
}
export function quantile(L: number[], p: number): number {
  const s = finite(L).sort((a, b) => a - b);
  if (!s.length || p < 0 || p > 1) return NaN;
  const h = (s.length - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  return s[lo] + (h - lo) * (s[hi] - s[lo]);
}
export function quartile(L: number[], q: number): number {
  return quantile(L, q / 4);
}
export function varS(L: number[]): number {
  if (L.length < 2) return NaN;
  const m = mean(L);
  let s = 0;
  for (const v of L) s += (v - m) * (v - m);
  return s / (L.length - 1);
}
export function varP(L: number[]): number {
  if (!L.length) return NaN;
  const m = mean(L);
  let s = 0;
  for (const v of L) s += (v - m) * (v - m);
  return s / L.length;
}
export function mad(L: number[]): number {
  const m = mean(L);
  return mean(L.map((v) => Math.abs(v - m)));
}
export function cov(A: number[], B: number[]): number {
  const n = Math.min(A.length, B.length);
  if (n < 2) return NaN;
  const ma = mean(A.slice(0, n));
  const mb = mean(B.slice(0, n));
  let s = 0;
  for (let i = 0; i < n; i++) s += (A[i] - ma) * (B[i] - mb);
  return s / (n - 1);
}
export function corr(A: number[], B: number[]): number {
  const n = Math.min(A.length, B.length);
  const a = A.slice(0, n);
  const b = B.slice(0, n);
  return cov(a, b) / Math.sqrt(varS(a) * varS(b));
}
export function lmin(L: number[]): number {
  if (!L.length) return NaN;
  let m = Infinity;
  for (const v of L) {
    if (Number.isNaN(v)) return NaN;
    if (v < m) m = v;
  }
  return m;
}
export function lmax(L: number[]): number {
  if (!L.length) return NaN;
  let m = -Infinity;
  for (const v of L) {
    if (Number.isNaN(v)) return NaN;
    if (v > m) m = v;
  }
  return m;
}
export function sort(L: number[], keys?: number[]): number[] {
  if (keys) {
    const idx = L.map((_, i) => i).filter((i) => i < keys.length);
    idx.sort((i, j) => keys[i] - keys[j]);
    return idx.map((i) => L[i]);
  }
  return [...L].sort((a, b) => a - b);
}
export function sortAny<T>(L: T[], keys: number[]): T[] {
  const idx = L.map((_, i) => i).filter((i) => i < keys.length);
  idx.sort((i, j) => keys[i] - keys[j]);
  return idx.map((i) => L[i]);
}
export function unique<T>(L: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const v of L) {
    const k = JSON.stringify(v);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(v);
    }
  }
  return out;
}
export function cat<T>(parts: T[][]): T[] {
  const out: T[] = [];
  for (const p of parts) for (const v of p) out.push(v);
  return out;
}
export function cumsum(L: number[]): number[] {
  let s = 0;
  return L.map((v) => (s += v));
}

export function range(a: number, b: number, step?: number): number[] {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return [];
  let st = step ?? (b >= a ? 1 : -1);
  if (step !== undefined) st = step;
  if (st === 0 || Number.isNaN(st)) return [];
  const n = Math.floor((b - a) / st + 1e-9) + 1;
  if (n <= 0) return [];
  if (n > 100000) throw new Error('List too long');
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = a + i * st;
  return out;
}
export function range3(a: number, b: number, c: number): number[] {
  return range(a, c, b - a);
}

/** 1-based indexing with numbers, lists of indices, or boolean masks */
export function idx<T>(L: T[], i: number): T | number {
  const k = Math.round(i);
  if (k < 1 || k > L.length || Number.isNaN(i)) return NaN;
  return L[k - 1];
}
export function idxPt(L: Pt[], i: number): Pt {
  const k = Math.round(i);
  if (k < 1 || k > L.length || Number.isNaN(i)) return [NaN, NaN];
  return L[k - 1];
}
export function idxList<T>(L: T[], I: number[], nan: T): T[] {
  return I.map((i) => {
    const k = Math.round(i);
    return k >= 1 && k <= L.length ? L[k - 1] : nan;
  });
}
export function filter<T>(L: T[], M: boolean[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < L.length && i < M.length; i++) if (M[i]) out.push(L[i]);
  return out;
}

// ---------- calculus ----------
export function integrate(f: (x: number) => number, a: number, b: number): number {
  if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
  if (a === b) return 0;
  if (a > b) return -integrate(f, b, a);
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    // map to finite interval
    if (a === -Infinity && b === Infinity) return integrate((t) => (f(t / (1 - t * t)) * (1 + t * t)) / ((1 - t * t) * (1 - t * t)), -1, 1);
    if (b === Infinity) return integrate((t) => f(a + t / (1 - t)) / ((1 - t) * (1 - t)), 0, 1);
    return integrate((t) => f(b - (1 - t) / t) / (t * t), 0, 1);
  }
  return gaussKronrodAdaptive(f, a, b, 1e-10, 0);
}

// Gauss–Kronrod 7-15 nodes
const GK_X = [
  0.991455371120813, 0.949107912342759, 0.864864423359769, 0.741531185599394, 0.586087235467691, 0.405845151377397,
  0.207784955007898, 0,
];
const GK_WK = [
  0.022935322010529, 0.063092092629979, 0.104790010322250, 0.140653259715525, 0.169004726639267, 0.190350578064785,
  0.204432940075298, 0.209482141084728,
];
const GK_WG = [0, 0.129484966168870, 0, 0.279705391489277, 0, 0.381830050505119, 0, 0.417959183673469];

function gk15(f: (x: number) => number, a: number, b: number): [number, number] {
  const c = (a + b) / 2;
  const h = (b - a) / 2;
  let k = 0;
  let g = 0;
  for (let i = 0; i < 8; i++) {
    const dx = h * GK_X[i];
    let fv: number;
    if (i === 7) {
      fv = f(c);
      if (!Number.isFinite(fv)) fv = (f(c + h * 1e-9) + f(c - h * 1e-9)) / 2;
      k += GK_WK[i] * fv;
      g += GK_WG[i] * fv;
    } else {
      let f1 = f(c - dx);
      let f2 = f(c + dx);
      if (!Number.isFinite(f1)) f1 = 0;
      if (!Number.isFinite(f2)) f2 = 0;
      k += GK_WK[i] * (f1 + f2);
      g += GK_WG[i] * (f1 + f2);
    }
  }
  return [k * h, Math.abs((k - g) * h)];
}

function gaussKronrodAdaptive(f: (x: number) => number, a: number, b: number, tol: number, depth: number): number {
  const [v, err] = gk15(f, a, b);
  if (err <= Math.max(tol, 1e-12 * Math.abs(v)) || depth > 18) return v;
  const m = (a + b) / 2;
  return gaussKronrodAdaptive(f, a, m, tol / 2, depth + 1) + gaussKronrodAdaptive(f, m, b, tol / 2, depth + 1);
}

/** Numerical derivative (used when symbolic differentiation isn't possible) */
export function nderiv(f: (x: number) => number, x: number): number {
  const h = 1e-4 * Math.max(1, Math.abs(x));
  const a = f(x + h);
  const b = f(x - h);
  const c = f(x + 2 * h);
  const d = f(x - 2 * h);
  return (8 * (a - b) - (c - d)) / (12 * h);
}

export function sumLoop(lo: number, hi: number, body: (n: number) => number, prod: boolean): number {
  lo = Math.round(lo);
  hi = Math.round(hi);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return NaN;
  if (hi - lo > 1e7) return NaN;
  let s = prod ? 1 : 0;
  if (prod) for (let n = lo; n <= hi; n++) s *= body(n);
  else for (let n = lo; n <= hi; n++) s += body(n);
  return s;
}

// ---------- distributions ----------
export function normalpdf(x: number, mu = 0, s = 1): number {
  const z = (x - mu) / s;
  return Math.exp(-0.5 * z * z) / (s * Math.sqrt(2 * Math.PI));
}
export function normalcdf(a: number, b?: number, mu = 0, s = 1): number {
  if (b === undefined) return 0.5 * (1 + erf((a - mu) / (s * Math.SQRT2)));
  return 0.5 * (erf((b - mu) / (s * Math.SQRT2)) - erf((a - mu) / (s * Math.SQRT2)));
}

// ---------- trig with exact zeros ----------
// Math.sin(Math.PI) is 1.2e-16; like Desmos, multiples of π (and odd multiples of π/2 for cos)
// give exactly 0, and tan is undefined at its poles.
const isMultiple = (k: number) => {
  const r = Math.round(k);
  return Math.abs(k - r) <= 1e-13 * Math.max(1, Math.abs(k));
};
/** a nonzero integer up to rounding error (near 0 the plain functions are already exact) */
const isNonzeroMultiple = (k: number) => Math.round(k) !== 0 && isMultiple(k);
export function sin(x: number): number {
  return isNonzeroMultiple(x / Math.PI) ? 0 : Math.sin(x);
}
export function cos(x: number): number {
  return isMultiple(x / Math.PI - 0.5) ? 0 : Math.cos(x);
}
export function tan(x: number): number {
  if (isMultiple(x / Math.PI - 0.5)) return NaN;
  return isNonzeroMultiple(x / Math.PI) ? 0 : Math.tan(x);
}
export const sec = (x: number) => 1 / cos(x);
export const csc = (x: number) => 1 / sin(x);
export const cot = (x: number) => cos(x) / sin(x);
export const asec = (x: number) => Math.acos(1 / x);
export const acsc = (x: number) => Math.asin(1 / x);
export const acot = (x: number) => (x === 0 ? Math.PI / 2 : Math.atan(1 / x) + (x < 0 ? Math.PI : 0));
export const sech = (x: number) => 1 / Math.cosh(x);
export const csch = (x: number) => 1 / Math.sinh(x);
export const coth = (x: number) => 1 / Math.tanh(x);
export const asech = (x: number) => Math.acosh(1 / x);
export const acsch = (x: number) => Math.asinh(1 / x);
export const acoth = (x: number) => Math.atanh(1 / x);

export const sign = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : x === 0 ? 0 : NaN);

export function distance(p: Pt, q: Pt): number {
  return Math.hypot(p[0] - q[0], p[1] - q[1]);
}
export function midpoint(p: Pt, q: Pt): Pt {
  return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
}

// ---------- Levenberg–Marquardt least squares ----------
export function levenbergMarquardt(
  resid: (p: number[]) => number[],
  p0: number[],
  maxIter = 300,
): { p: number[]; ssr: number } {
  const m = p0.length;
  let p = p0.slice();
  const ssrOf = (r: number[]) => {
    let s = 0;
    for (const v of r) s += v * v;
    return s;
  };
  let r = resid(p);
  let ssr = ssrOf(r);
  if (!Number.isFinite(ssr)) return { p, ssr: Infinity };
  let lambda = 1e-3;
  for (let iter = 0; iter < maxIter; iter++) {
    // numeric jacobian
    const J: number[][] = [];
    for (let j = 0; j < m; j++) {
      const h = 1e-7 * Math.max(1, Math.abs(p[j]));
      const pj = p.slice();
      pj[j] += h;
      const rj = resid(pj);
      J.push(rj.map((v, i) => (v - r[i]) / h));
    }
    const n = r.length;
    const JTJ: number[][] = Array.from({ length: m }, () => new Array(m).fill(0));
    const JTr: number[] = new Array(m).fill(0);
    for (let a = 0; a < m; a++) {
      for (let b = a; b < m; b++) {
        let s = 0;
        for (let i = 0; i < n; i++) s += J[a][i] * J[b][i];
        JTJ[a][b] = JTJ[b][a] = s;
      }
      let s = 0;
      for (let i = 0; i < n; i++) s += J[a][i] * r[i];
      JTr[a] = s;
    }
    let improved = false;
    for (let tries = 0; tries < 12; tries++) {
      const A = JTJ.map((row, i) => row.map((v, j) => (i === j ? v + lambda * (v || 1e-12) : v)));
      const delta = solveLinear(A, JTr.map((v) => -v));
      if (!delta) {
        lambda *= 10;
        continue;
      }
      const pn = p.map((v, i) => v + delta[i]);
      const rn = resid(pn);
      const sn = ssrOf(rn);
      if (Number.isFinite(sn) && sn < ssr) {
        const rel = (ssr - sn) / Math.max(ssr, 1e-300);
        p = pn;
        r = rn;
        ssr = sn;
        lambda = Math.max(lambda / 10, 1e-12);
        improved = true;
        if (rel < 1e-14) return { p, ssr };
        break;
      }
      lambda *= 10;
    }
    if (!improved) break;
  }
  return { p, ssr };
}

export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-300 || !Number.isFinite(M[piv][c])) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x.every(Number.isFinite) ? x : null;
}

/**
 * Least squares min ‖A·x − b‖ via Householder QR with column scaling (robust for badly scaled
 * columns such as x³ with x ≈ 2000). `cols` are the columns of A. Returns null if rank deficient.
 */
export function lstsq(cols: number[][], b: number[]): number[] | null {
  const n = cols.length;
  const m = b.length;
  if (n === 0 || m < n) return null;
  const scale = cols.map((c) => Math.sqrt(c.reduce((s, v) => s + v * v, 0)) || 1);
  // row-major working copy of the scaled matrix augmented with b
  const A: number[][] = Array.from({ length: m }, (_, i) => [...cols.map((c, j) => c[i] / scale[j]), b[i]]);
  for (let k = 0; k < n; k++) {
    let norm = 0;
    for (let i = k; i < m; i++) norm += A[i][k] * A[i][k];
    norm = Math.sqrt(norm);
    if (norm < 1e-13) return null;
    const alpha = A[k][k] > 0 ? -norm : norm;
    const v: number[] = new Array(m).fill(0);
    for (let i = k; i < m; i++) v[i] = A[i][k];
    v[k] -= alpha;
    let vv = 0;
    for (let i = k; i < m; i++) vv += v[i] * v[i];
    if (vv === 0) continue;
    for (let j = k; j <= n; j++) {
      let d = 0;
      for (let i = k; i < m; i++) d += v[i] * A[i][j];
      const f = (2 * d) / vv;
      for (let i = k; i < m; i++) A[i][j] -= f * v[i];
    }
  }
  const x = new Array(n).fill(0);
  for (let k = n - 1; k >= 0; k--) {
    let s = A[k][n];
    for (let j = k + 1; j < n; j++) s -= A[k][j] * x[j];
    if (Math.abs(A[k][k]) < 1e-13) return null;
    x[k] = s / A[k][k];
  }
  const out = x.map((v, j) => v / scale[j]);
  return out.every(Number.isFinite) ? out : null;
}

/**
 * If residual(p) is affine in p (models linear in their parameters), solve the least-squares
 * problem exactly. Returns null for nonlinear models.
 */
export function solveIfAffine(resid: (p: number[]) => number[], n: number): number[] | null {
  const zero = new Array(n).fill(0);
  const c = resid(zero);
  if (!c.length || !c.every(Number.isFinite)) return null;
  const cols: number[][] = [];
  for (let j = 0; j < n; j++) {
    const e = zero.slice();
    e[j] = 1;
    const r = resid(e);
    if (r.length !== c.length || !r.every(Number.isFinite)) return null;
    cols.push(r.map((v, i) => v - c[i]));
  }
  // affinity check at two other points
  for (const q of [zero.map((_, j) => 0.37 + 1.13 * j), zero.map((_, j) => (j % 2 ? -2.1 : 1.7))]) {
    const r = resid(q);
    for (let i = 0; i < c.length; i++) {
      let pred = c[i];
      for (let j = 0; j < n; j++) pred += q[j] * cols[j][i];
      if (!(Math.abs(r[i] - pred) <= 1e-7 * (1 + Math.abs(r[i]) + Math.abs(pred)))) return null;
    }
  }
  return lstsq(cols, c.map((v) => -v));
}
