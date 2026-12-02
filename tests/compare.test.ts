import { describe, expect, it } from 'vitest';
import { comparisonSpans, setInclusive } from '../src/math/compare';
import { parse } from '../src/math/parser';

const ops = (l: string) => {
  const s = parse(l);
  return s.kind === 'rel' ? s.ops : [];
};

describe('or-equal-to inequalities', () => {
  it('parses all spellings of ≤ and ≥', () => {
    expect(ops('y\\le x')).toEqual(['<=']);
    expect(ops('y\\leq x')).toEqual(['<=']);
    expect(ops('y<=x')).toEqual(['<=']);
    expect(ops('y<\\,=x')).toEqual(['<=']);
    expect(ops('y\\lt=x')).toEqual(['<=']);
    expect(ops('y≥x')).toEqual(['>=']);
    expect(ops('y\\gt =x')).toEqual(['>=']);
    expect(ops('0\\le y<x')).toEqual(['<=', '<']);
  });
  it('toggles top-level comparisons only', () => {
    expect(setInclusive('y<x^{2}', true)).toBe('y\\le x^{2}');
    expect(setInclusive('y\\le x^{2}', false)).toBe('y<x^{2}');
    expect(setInclusive('1<y\\gt x', true)).toBe('1\\le y\\ge x');
    // piecewise condition inside \left\lbrace ... \right\rbrace is untouched
    const pw = 'y>\\left\\lbrace x<0:-x,x\\right\\rbrace';
    expect(setInclusive(pw, true)).toBe('y\\ge \\left\\lbrace x<0:-x,x\\right\\rbrace');
    // \left is not mistaken for \le
    expect(comparisonSpans('\\left(x\\right)<3').length).toBe(1);
    expect(comparisonSpans('y=x').length).toBe(0);
  });
});
