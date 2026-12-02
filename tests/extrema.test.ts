import { describe, expect, it } from 'vitest';
import { defaultSettings, newExpr } from '../src/doc';
import { Engine } from '../src/engine';
import { extremumAt } from '../src/graph/renderer';

/** compile a plotted curve the way the app does, including its exact derivative */
function curve(latex: string) {
  const it = newExpr(latex);
  const e = new Engine();
  e.build([it], defaultSettings());
  const g = e.graphs[0] as any;
  return { axis: g.axis, f: g.fn, df: g.dfn };
}
/** extremum near `guess`, bracketed like the sampler does (a few pixels either side) */
const find = (latex: string, guess: number, sign: number, half = 0.01) => extremumAt(curve(latex), guess - half * 0.7, guess + half * 1.3, sign);

describe('maxima and minima are located exactly', () => {
  it('flat peaks that used to be off in the 9th digit', () => {
    expect(find('y=\\cos\\left(x\\right)-1', 2 * Math.PI, 1)).toBeCloseTo(2 * Math.PI, 12);
    expect(find('y=\\sin\\left(x\\right)^{2}', Math.PI / 2, 1)).toBeCloseTo(Math.PI / 2, 12);
    expect(find('y=x^{2}-2x+1', 1, -1)).toBe(1);
    expect(find('y=\\left(x-1\\right)^{2}', 1, -1)).toBe(1);
  });
  it('polynomials and other shapes', () => {
    expect(find('y=x^{3}-3x', -1, 1)).toBeCloseTo(-1, 14);
    expect(find('y=x^{3}-3x', 1, -1)).toBeCloseTo(1, 14);
    expect(find('y=e^{-x^{2}}', 0, 1)).toBeCloseTo(0, 14);
    expect(find('y=x\\ln\\left(x\\right)', Math.exp(-1), -1)).toBeCloseTo(Math.exp(-1), 13);
  });
  it('functions defined with f(x) and x = f(y) curves get derivatives too', () => {
    const it1 = newExpr('f\\left(x\\right)=\\cos\\left(x\\right)');
    const e = new Engine();
    e.build([it1], defaultSettings());
    const g = e.graphs[0] as any;
    expect(typeof g.dfn).toBe('function');
    expect(extremumAt({ axis: 'y', f: g.fn, df: g.dfn }, Math.PI - 0.007, Math.PI + 0.013, -1)).toBeCloseTo(Math.PI, 12);
    expect(curve('x=y^{2}-4').df).toBeTypeOf('function');
  });
  it('falls back gracefully without a derivative', () => {
    const c = curve('y=\\cos\\left(x\\right)-1');
    expect(extremumAt({ ...c, df: undefined }, 2 * Math.PI - 0.007, 2 * Math.PI + 0.013, 1)).toBeCloseTo(2 * Math.PI, 6);
  });
});
