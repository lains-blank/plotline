import { describe, expect, it } from 'vitest';
import { newColumn, newExpr, resetColors, defaultSettings } from '../src/doc';
import { Engine } from '../src/engine';
import { formatNumber, toLatexNumber } from '../src/math/format';
import { parseExpr } from '../src/math/parser';
import { compileNode } from '../src/math/compile';
import { MAX_ROWS, parseTabular } from '../src/paste';

const ev = (latex: string) => compileNode(parseExpr(latex), { globals: new Map(), funcs: new Map(), deg: false }, [], [], {}).fn();
const evDeg = (latex: string) => compileNode(parseExpr(latex), { globals: new Map(), funcs: new Map(), deg: true }, [], [], {}).fn();

describe('fixes from the code review', () => {
  it('percent', () => {
    expect(ev('5\\%')).toBeCloseTo(0.05, 15);
    expect(ev('50\\%\\cdot80')).toBeCloseTo(40, 12);
    expect(ev('12%')).toBeCloseTo(0.12, 15);
  });
  it('trig gives exact zeros at its zeros, like Desmos', () => {
    expect(ev('\\sin\\pi')).toBe(0);
    expect(ev('\\sin\\left(100\\pi\\right)')).toBe(0);
    expect(ev('\\cos\\frac{\\pi}{2}')).toBe(0);
    expect(ev('\\cos\\frac{3\\pi}{2}')).toBe(0);
    expect(ev('\\tan\\pi')).toBe(0);
    expect(ev('\\tan\\frac{\\pi}{2}')).toBeNaN();
    expect(ev('\\cot\\frac{\\pi}{2}')).toBe(0);
    expect(Math.abs(ev('\\cot\\pi'))).toBe(Infinity);
    expect(evDeg('\\sin\\left(180\\right)')).toBe(0);
    expect(evDeg('\\cos\\left(90\\right)')).toBe(0);
    // genuinely small values are untouched
    expect(ev('\\sin\\left(10^{-20}\\right)')).toBe(1e-20);
    expect(ev('\\sin\\frac{\\pi}{6}')).toBeCloseTo(0.5, 15);
  });
  it('whole numbers display in full', () => {
    expect(formatNumber(123456789012345)).toBe('123456789012345');
    expect(formatNumber(-42)).toBe('−42');
    expect(formatNumber(1e20)).toBe('1×10²⁰');
    expect(formatNumber(0.1 + 0.2)).toBe('0.3');
  });
  it('viewport number inputs accept pi', () => {
    for (const [txt, v] of [['2pi', 2 * Math.PI], ['-3π', -3 * Math.PI], ['10', 10]] as const) expect(ev(toLatexNumber(txt))).toBeCloseTo(v, 12);
  });
  it('explicit colors do not skip the color cycle', () => {
    resetColors();
    const a = newExpr('', { color: '#123456' });
    const b = newExpr('');
    const c = newColumn('x_{1}', [], { color: '#654321' });
    expect([a.color, b.color, c.color]).toEqual(['#123456', '#c74440', '#654321']);
  });
  it('huge pastes are capped and report what was left out', () => {
    const text = Array.from({ length: MAX_ROWS + 25 }, (_, i) => `${i}\t${i * 2}`).join('\n');
    const t = parseTabular(text)!;
    expect(t.rows).toBe(MAX_ROWS);
    expect(t.truncated).toBe(25);
  });
  it('engine values use the exact trig', () => {
    const it = newExpr('\\sin\\left(\\pi\\right)+\\cos\\left(\\pi\\right)');
    const e = new Engine();
    e.build([it], defaultSettings());
    expect(e.outputs.get(it.id)!.value).toBe('−1');
  });
});
