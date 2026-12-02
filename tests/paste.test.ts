import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { numberToCell, parseCellGrid, parseNumberCell, parseTabular } from '../src/paste';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

describe('pasting tabular data', () => {
  it('spreadsheet copy (tab separated) with header', () => {
    const t = parseTabular('Year\tSales\n2019\t1,200\n2020\t$1,450\n2021\t1 610\n')!;
    expect(t.headers).toEqual(['Year', 'Sales']);
    expect(t.columns).toEqual([
      ['2019', '2020', '2021'],
      ['1200', '1450', '1610'],
    ]);
  });
  it('real CSV: Mauna Loa CO2 (date column dropped, ragged rows)', () => {
    const t = parseTabular(fixture('co2-sample.csv'))!;
    expect(t.rows).toBe(39);
    expect(t.dropped).toEqual(['Date']);
    expect(t.headers!.slice(0, 3)).toEqual(['Decimal Date', 'Average', 'Interpolated']);
    expect(t.columns[0][0]).toBe('1958.2027');
    expect(t.columns[1][0]).toBe('315.71');
  });
  it('real CSV: Old Faithful with quoted header', () => {
    const t = parseTabular(fixture('faithful-sample.csv'))!;
    expect(t.headers).toEqual(['rownames', 'eruptions', 'waiting']);
    expect(t.rows).toBe(20);
    expect(t.columns[2].slice(0, 3)).toEqual(['79', '54', '74']);
  });
  it('whitespace aligned columns, no header', () => {
    const t = parseTabular('1   2.5\n2   3.75\n3   -4\n')!;
    expect(t.headers).toBeNull();
    expect(t.columns).toEqual([
      ['1', '2', '3'],
      ['2.5', '3.75', '-4'],
    ]);
  });
  it('single column of numbers', () => {
    expect(parseTabular('5\n7\n9')!.columns).toEqual([['5', '7', '9']]);
  });
  it('leaves ordinary expressions alone', () => {
    expect(parseTabular('y=x^2')).toBeNull();
    expect(parseTabular('1,2,3')).toBeNull();
    expect(parseTabular('f(x)=\\sin(x)\ny=2x')).toBeNull();
    expect(parseTabular('hello world\nthis is text')).toBeNull();
  });
  it('number formats', () => {
    expect(parseNumberCell('12%')).toBe(0.12);
    expect(parseNumberCell('(3.5)')).toBe(-3.5);
    expect(parseNumberCell('−2')).toBe(-2);
    expect(parseNumberCell('6.02e23')).toBe(6.02e23);
    expect(parseNumberCell('N/A')).toBeNull();
    expect(numberToCell(6.02e23)).toBe('6.02\\cdot10^{23}');
  });
  it('cell grid for pasting into a table', () => {
    expect(parseCellGrid('a\tb\n1\t2\n3\t4')).toEqual([
      ['1', '2'],
      ['3', '4'],
    ]);
    expect(parseCellGrid('42')).toBeNull();
  });
});
