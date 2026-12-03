import { describe, expect, it } from 'vitest';
import { defaultSettings, newColumn, newExpr, newTable, sanitizeViewport } from '../src/doc';
import { Engine } from '../src/engine';
import { gridTicks } from '../src/graph/plot';
import { formatNumber } from '../src/math/format';
import { baseName } from '../src/platform';
import { compileNode } from '../src/math/compile';
import { parseExpr } from '../src/math/parser';

const valueOf = (latex: string) => {
  const e = new Engine();
  const it = newExpr(latex);
  e.build([it], defaultSettings());
  return e.outputs.get(it.id)!;
};

describe('fixes from the final cleanup pass', () => {
  it('formats the smallest (subnormal) numbers', () => {
    expect(formatNumber(5e-324)).toBe('4.9406565×10⁻³²⁴');
    expect(formatNumber(-2.5e-320)).toBe('−2.4999722×10⁻³²⁰'); // subnormals carry fewer digits
    expect(formatNumber(1e-310)).toBe('1×10⁻³¹⁰');
    expect(formatNumber(1.7976931348623157e308)).toBe('1.7976931×10³⁰⁸');
  });

  it('gcd and lcm of an empty list are undefined instead of an internal error', () => {
    for (const fn of ['\\gcd', '\\operatorname{lcm}']) {
      const o = valueOf(`${fn}\\left(\\left[\\right]\\right)`);
      expect(o.error).toBeUndefined();
      expect(o.value).toBe('undefined');
    }
    expect(valueOf('\\gcd\\left(\\left[12,18,24\\right]\\right)').value).toBe('6');
  });

  it('an empty square root says so (not "Incomplete fraction")', () => {
    expect(valueOf('\\sqrt{}').error).toBe('Incomplete square root');
    expect(valueOf('\\sqrt[3]{}').error).toBe('Incomplete square root');
    expect(valueOf('\\frac{}{2}').error).toBe('Incomplete fraction');
  });

  it('grid ticks stop where floating point runs out (far-off views used to freeze the app)', () => {
    expect(gridTicks(-10, 10, 5)).toEqual([-2, -1, 0, 1, 2]);
    const far = gridTicks(1e15, 1e15 + 0.125, 0.004);
    expect(far.length).toBeGreaterThan(0);
    expect(far.length).toBeLessThanOrEqual(2000);
    expect(gridTicks(0, 1, 0)).toEqual([]);
    expect(gridTicks(NaN, 1, 0.1)).toEqual([]);
  });

  it('file names come from Windows and POSIX paths', () => {
    expect(baseName('C:\\Users\\me\\graphs\\parabola.plotline')).toBe('parabola.plotline');
    expect(baseName('/home/me/graphs/parabola.plotline')).toBe('parabola.plotline');
    expect(baseName('parabola.plotline')).toBe('parabola.plotline');
  });

  it('a damaged viewport in a file falls back to the default view', () => {
    const def = { xmin: -10, xmax: 10, ymin: -7, ymax: 7 };
    expect(sanitizeViewport({ xmin: -1, xmax: 1, ymin: -2, ymax: 2 })).toEqual({ xmin: -1, xmax: 1, ymin: -2, ymax: 2 });
    expect(sanitizeViewport(undefined)).toEqual(def);
    expect(sanitizeViewport({ xmin: 0, xmax: 0, ymin: -1, ymax: 1 })).toEqual(def);
    expect(sanitizeViewport({ xmin: 0, xmax: 1, ymin: 'a', ymax: 1 })).toEqual(def);
    expect(sanitizeViewport({ xmin: 0, xmax: 1, ymin: 2, ymax: 1 })).toEqual(def);
  });

  it('the regression fit cache stays bounded while a regression is edited', () => {
    const t = newTable([newColumn('x_{1}', ['1', '2', '3', '4']), newColumn('y_{1}', ['2', '4', '5', '8'])]);
    const reg = newExpr('');
    const e = new Engine();
    for (let k = 0; k < 400; k++) {
      reg.latex = `y_{1}\\sim mx_{1}+${k}`;
      e.build([t, reg], defaultSettings());
    }
    expect(e.outputs.get(reg.id)!.regression!.params[0].value).toBeCloseTo(-3933 / 30, 9); // m for y₁ ~ mx₁ + 399
    expect((e as any).regCache.size).toBeLessThanOrEqual(100);
  });
});

describe('compiled code reuse', () => {
  it('the same expression always compiles to the same source (so its compiled function is reused)', () => {
    const env = () => ({ globals: new Map(), funcs: new Map(), deg: false });
    const latex = '\\left[1,2,3\\right]^{2}\\cdot\\left(\\sum_{n=1}^{5}n\\right)+\\int_{0}^{1}t^{2}dt';
    const a = compileNode(parseExpr(latex), env(), [], [], {});
    const b = compileNode(parseExpr(latex), env(), [], [], {});
    expect(a.src).toBe(b.src);
    expect(a.fn()).toEqual(b.fn());
  });
  it('functions compiled from the same source still read their own engine values', () => {
    const e1 = new Engine();
    const e2 = new Engine();
    e1.build([newExpr('a=2'), newExpr('a\\cdot3')], defaultSettings());
    const items = [newExpr('a=5'), newExpr('a\\cdot3')];
    e2.build(items, defaultSettings());
    expect(e2.outputs.get(items[1].id)!.value).toBe('15');
  });
});
