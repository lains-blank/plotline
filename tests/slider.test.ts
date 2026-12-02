import { describe, expect, it } from 'vitest';
import { snapValue, tToValue, valueToT } from '../src/slider';

const normal = { min: -10, max: 10, step: 0 };
const reversed = { min: 10, max: -10, step: 0 };

describe('slider position follows first → second value', () => {
  it('left end is the first value, right end the second', () => {
    expect(tToValue(normal, 0)).toBe(-10);
    expect(tToValue(normal, 1)).toBe(10);
    expect(tToValue(reversed, 0)).toBe(10);
    expect(tToValue(reversed, 1)).toBe(-10);
    expect(tToValue(reversed, 0.25)).toBe(5);
  });
  it('value → position is the inverse, reversed too', () => {
    expect(valueToT(reversed, 10)).toBe(0);
    expect(valueToT(reversed, -10)).toBe(1);
    expect(valueToT(reversed, 5)).toBe(0.25);
    expect(valueToT({ min: 3, max: 3, step: 0 }, 3)).toBe(0);
  });
  it('steps count from the first value and stay in range', () => {
    expect(snapValue({ min: 0, max: 11, step: 3 }, 10.9)).toBe(9);
    expect(snapValue({ min: 11, max: 0, step: 3 }, 0.2)).toBe(2); // 11, 8, 5, 2
    expect(snapValue({ min: 11, max: 0, step: 3 }, 9.1)).toBe(8);
    expect(snapValue(reversed, 25)).toBe(10); // clamped to the range
    expect(snapValue(reversed, -25)).toBe(-10);
  });
});
