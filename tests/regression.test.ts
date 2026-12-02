import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { newColumn, newExpr, newTable, defaultSettings } from '../src/doc';
import { Engine } from '../src/engine';
import { allocParams, regModel, regressionLatex, REG_MODELS } from '../src/math/regmodels';
import { parseTabular } from '../src/paste';

function fit(kind: string, xs: number[], ys: number[]) {
  const model = regModel(kind)!;
  const params = allocParams(model, new Set());
  const latex = regressionLatex(model, 'x_1', 'y_1', params);
  const t = newTable([newColumn('x_{1}', xs.map(String)), newColumn('y_{1}', ys.map(String))]);
  const reg = newExpr(latex, { regModel: { kind, x: 'x_1', y: 'y_1', latex } });
  const e = new Engine();
  e.build([t, reg], defaultSettings());
  const o = e.outputs.get(reg.id)!;
  const p: Record<string, number> = {};
  for (const q of o.regression?.params ?? []) p[q.name] = q.value;
  return { p, r2: o.regression?.r2 ?? null, error: o.error, latex };
}
const range = (a: number, b: number, s: number) => Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => a + i * s);

describe('one-click regression models', () => {
  it('every model generates parseable LaTeX with clean parameter names', () => {
    for (const m of REG_MODELS) expect(fit(m.kind, [1, 2, 3, 4, 5, 6, 7], [2, 3, 5, 4, 6, 8, 7]).error).toBeUndefined();
  });
  it('linear', () => {
    const xs = range(0, 10, 1);
    const r = fit('linear', xs, xs.map((x) => 2 * x + 1));
    expect(r.p.m).toBeCloseTo(2, 9);
    expect(r.p.b).toBeCloseTo(1, 9);
  });
  it('quadratic on year-sized x (badly conditioned) is exact', () => {
    const xs = range(1958, 2024, 3);
    const r = fit('quadratic', xs, xs.map((x) => 0.01 * (x - 1990) ** 2 + 315));
    expect(r.r2!).toBeGreaterThan(0.9999999);
  });
  it('cubic and quartic', () => {
    const xs = range(-3, 3, 0.5);
    const c = fit('cubic', xs, xs.map((x) => 0.5 * x ** 3 - x ** 2 + 2 * x - 3));
    expect(c.p.a).toBeCloseTo(0.5, 8);
    expect(c.p.d).toBeCloseTo(-3, 8);
    const q = fit('quartic', xs, xs.map((x) => x ** 4 - 2 * x * x + 1));
    expect(q.p.a).toBeCloseTo(1, 8);
    expect(q.p.f).toBeCloseTo(1, 8);
  });
  it('exponential', () => {
    const xs = range(0, 8, 1);
    const r = fit('exponential', xs, xs.map((x) => 3 * 1.5 ** x));
    expect(r.p.a).toBeCloseTo(3, 6);
    expect(r.p.b).toBeCloseTo(1.5, 6);
  });
  it('logarithmic and power', () => {
    const xs = range(1, 10, 0.5);
    const l = fit('logarithmic', xs, xs.map((x) => 2 + 3 * Math.log(x)));
    expect(l.p.a).toBeCloseTo(2, 8);
    expect(l.p.b).toBeCloseTo(3, 8);
    const p = fit('power', xs, xs.map((x) => 2 * x ** 1.7));
    expect(p.p.a).toBeCloseTo(2, 6);
    expect(p.p.b).toBeCloseTo(1.7, 6);
  });
  it('logarithmic skips rows where ln x is undefined', () => {
    const r = fit('logarithmic', [0, 1, 2, 3, 4], [9, 2, 2 + 3 * Math.log(2), 2 + 3 * Math.log(3), 2 + 3 * Math.log(4)]);
    expect(r.p.b).toBeCloseTo(3, 6);
  });
  it('logistic', () => {
    const xs = range(0, 14, 0.5);
    const r = fit('logistic', xs, xs.map((x) => 10 / (1 + 20 * Math.exp(-0.8 * x))));
    expect(r.p.c).toBeCloseTo(10, 4);
    expect(r.p.a).toBeCloseTo(20, 3);
    expect(r.p.b).toBeCloseTo(0.8, 4);
  });
  it('sinusoidal', () => {
    const xs = range(0, 12, 0.25);
    const r = fit('sinusoidal', xs, xs.map((x) => 2 * Math.sin(1.3 * x + 0.5) + 1));
    expect(r.r2!).toBeGreaterThan(0.999999);
    expect(Math.abs(r.p.a)).toBeCloseTo(2, 5);
    expect(Math.abs(r.p.b)).toBeCloseTo(1.3, 5);
    expect(r.p.d).toBeCloseTo(1, 5);
  });
  it('real data: Old Faithful waiting vs eruption length', () => {
    const t = parseTabular(readFileSync(new URL('./fixtures/faithful.csv', import.meta.url), 'utf8'))!;
    const xs = t.columns[1].map(Number);
    const ys = t.columns[2].map(Number);
    const r = fit('linear', xs, ys);
    expect(r.p.m).toBeCloseTo(10.7296, 3);
    expect(r.p.b).toBeCloseTo(33.4744, 3);
    expect(r.r2!).toBeCloseTo(0.8115, 3);
  });
  it('parameter names avoid collisions', () => {
    const m = regModel('linear')!;
    expect(allocParams(m, new Set())).toEqual(['m', 'b']);
    expect(allocParams(m, new Set(['b']))).toEqual(['m_1', 'b_1']);
    expect(allocParams(m, new Set(['b', 'm_1']))).toEqual(['m_2', 'b_2']);
  });
});
