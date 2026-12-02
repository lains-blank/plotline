import { describe, expect, it } from 'vitest';
import { parse, parseExpr } from '../src/math/parser';
import { compileNode, Env } from '../src/math/compile';

function env(): Env {
  return { globals: new Map(), funcs: new Map(), deg: false };
}
function ev(latex: string, x = 0, e: Env = env(), V: Record<string, unknown> = {}) {
  const node = parseExpr(latex);
  const c = compileNode(node, e, ['x'], [{ name: 'x', code: 'x' }], V);
  return c.fn(x);
}

describe('parser + compiler', () => {
  it('arithmetic & implicit multiplication', () => {
    expect(ev('2+3\\cdot4')).toBe(14);
    expect(ev('2x', 3)).toBe(6);
    expect(ev('\\frac{1}{2}x^{2}', 4)).toBe(8);
    expect(ev('-x^2', 3)).toBe(-9);
    expect(ev('2^{3^{2}}')).toBe(512);
    expect(ev('x\\left(x+1\\right)', 2)).toBe(6);
    expect(ev('3!')).toBe(6);
    expect(ev('\\frac12+1')).toBe(1.5);
    expect(ev('\\frac1{4}')).toBe(0.25);
    expect(ev('\\sqrt4')).toBe(2);
  });
  it('functions', () => {
    expect(ev('\\sin\\left(\\frac{\\pi}{2}\\right)')).toBeCloseTo(1);
    expect(ev('\\sin x', Math.PI / 2)).toBeCloseTo(1);
    expect(ev('\\sin2x', Math.PI / 4)).toBeCloseTo(1);
    expect(ev('\\sin^2x+\\cos^2x', 0.7)).toBeCloseTo(1);
    expect(ev('\\sin^{-1}1')).toBeCloseTo(Math.PI / 2);
    expect(ev('\\ln e')).toBeCloseTo(1);
    expect(ev('\\log_{2}8')).toBeCloseTo(3);
    expect(ev('\\log100')).toBeCloseTo(2);
    expect(ev('\\sqrt[3]{-8}')).toBeCloseTo(-2);
    expect(ev('\\left|-3\\right|')).toBe(3);
    expect(ev('|x-5|', 2)).toBe(3);
    expect(ev('\\operatorname{mod}\\left(-1,3\\right)')).toBe(2);
    expect(ev('mean(1,2,3,4)')).toBe(2.5);
    expect(ev('\\max\\left(\\left[1,5,3\\right]\\right)')).toBe(5);
    expect(ev('\\operatorname{nCr}\\left(5,2\\right)')).toBe(10);
    expect(ev('x^{\\frac{1}{3}}', -27)).toBeCloseTo(-3);
  });
  it('lists', () => {
    expect(ev('\\left[1,2,3\\right]x', 2)).toEqual([2, 4, 6]);
    expect(ev('\\left[1...5\\right]')).toEqual([1, 2, 3, 4, 5]);
    expect(ev('\\left[1,3,...,9\\right]')).toEqual([1, 3, 5, 7, 9]);
    expect(ev('\\operatorname{total}\\left(\\left[1...100\\right]\\right)')).toBe(5050);
    expect(ev('\\left[n^{2}\\operatorname{for}n=\\left[1...4\\right]\\right]')).toEqual([1, 4, 9, 16]);
    expect(ev('\\left[5,6,7\\right]\\left[2\\right]')).toBe(6);
  });
  it('points', () => {
    expect(ev('\\left(1,2\\right)+\\left(3,4\\right)')).toEqual([4, 6]);
    expect(ev('2\\left(1,2\\right)')).toEqual([2, 4]);
    expect(ev('\\left(1,2\\right).x')).toEqual(1);
  });
  it('piecewise & restrictions', () => {
    expect(ev('\\left\\{x<0:-x,x\\right\\}', -3)).toBe(3);
    expect(ev('\\left\\{x<0:-x,x\\right\\}', 3)).toBe(3);
    expect(ev('x^{2}\\left\\{x>0\\right\\}', -1)).toBeNaN();
    expect(ev('x^{2}\\left\\{x>0\\right\\}', 2)).toBe(4);
    expect(ev('\\left\\{0<x<1\\right\\}', 0.5)).toBe(1);
  });
  it('calculus', () => {
    expect(ev('\\sum_{n=1}^{10}n')).toBe(55);
    expect(ev('\\prod_{n=1}^{5}n')).toBe(120);
    expect(ev('\\int_{0}^{1}t^{2}dt')).toBeCloseTo(1 / 3, 9);
    expect(ev('\\int_{0}^{\\infty}e^{-t}dt')).toBeCloseTo(1, 6);
    expect(ev('\\frac{d}{dx}x^{3}', 2)).toBeCloseTo(12);
    expect(ev('\\frac{d}{dx}\\sin x', 0)).toBeCloseTo(1);
  });
  it('user functions & derivatives', () => {
    const e = env();
    e.funcs.set('f', { name: 'f', params: ['x'], body: parseExpr('x^{2}+1') });
    expect(ev('f(3)', 0, e)).toBe(10);
    expect(ev("f'(x)", 3, e)).toBeCloseTo(6);
    expect(ev("f^{\\prime}\\left(x\\right)", 3, e)).toBeCloseTo(6);
    expect(ev("f''(x)", 3, e)).toBeCloseTo(2);
    expect(ev('f\\left(\\left[1,2\\right]\\right)', 0, e)).toEqual([2, 5]);
  });
  it('statements', () => {
    expect(parse('y=x^2').kind).toBe('rel');
    expect(parse('y_1\\sim mx_1+b').kind).toBe('reg');
    expect(parse('y_1\\~mx_1+b').kind).toBe('reg');
    const s = parse('x^2+y^2\\le4');
    expect(s.kind === 'rel' && s.ops[0]).toBe('<=');
  });
});
