import { describe, expect, it } from 'vitest';
import { cleanValue, niceAt } from '../src/graph/renderer';

describe('trace coordinates (scrubbing along a curve)', () => {
  it('snaps to exactly 0 when the axis is within the pixel', () => {
    expect(niceAt(1.1e-13, 0.03)).toBe(0);
    expect(niceAt(-0.012232, 0.0257)).toBe(0);
    expect(niceAt(-1.0139e-7, 1.7e-6)).toBe(0);
  });
  it('otherwise picks the simplest number in the pixel', () => {
    expect(niceAt(0.3047268, 0.02)).toBe(0.3);
    expect(niceAt(2.5713, 0.0257)).toBe(2.57);
    expect(niceAt(1234.567, 3)).toBe(1235);
    expect(niceAt(0.30000000000000004, 1e-3)).toBe(0.3);
    expect(niceAt(-7.4321, 0.05)).toBe(-7.43);
  });
  it('stays within half a pixel', () => {
    let seed = 5;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 2000; k++) {
      const px = Math.pow(10, -8 + rnd() * 12);
      const v = (rnd() - 0.5) * px * 1000;
      expect(Math.abs(niceAt(v, px) - v)).toBeLessThanOrEqual(px / 2 + 1e-12 * Math.abs(v));
    }
  });
  it('cleans floating-point leftovers in computed values but keeps real small values', () => {
    expect(cleanValue(3 * 0.1 - 0.3, 0.1, 14)).toBe(0);
    expect(cleanValue(0.1 + 0.2, 0.1, 14)).toBe(0.3);
    expect(cleanValue(1e-13, 1e-10, 1e-10)).toBe(1e-13); // deep zoom: genuinely small
    expect(cleanValue(-2.5, 1, 14)).toBe(-2.5);
  });
});
