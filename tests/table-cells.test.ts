import { describe, expect, it } from 'vitest';
import { shouldWriteCell } from '../src/ui/cells';

describe('table cell refresh', () => {
  it('fills a freshly built cell even when it has focus (typing in the last row adds a row and rebuilds the cells)', () => {
    expect(shouldWriteCell(undefined, '5', true)).toBe(true);
  });
  it("leaves the cell being typed in alone once it's showing text", () => {
    expect(shouldWriteCell('5', '52', true)).toBe(false);
    expect(shouldWriteCell('', '5', true)).toBe(false);
  });
  it('updates other cells whose value changed (undo, paste, sliders)', () => {
    expect(shouldWriteCell('5', '7', false)).toBe(true);
    expect(shouldWriteCell(undefined, '', false)).toBe(true);
    expect(shouldWriteCell('7', '7', false)).toBe(false);
  });
});
