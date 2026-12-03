import { describe, expect, it } from 'vitest';
import { defaultSettings, newExpr, sanitizeViewport } from '../src/doc';
import { Engine } from '../src/engine';
import { gridTicks } from '../src/graph/plot';
import { formatNumber } from '../src/math/format';
import { baseName } from '../src/platform';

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
});
