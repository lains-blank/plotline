// Number/value formatting for display
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
export function sup(n: number | string): string {
  return String(n)
    .replace(/-/g, '⁻')
    .replace(/\d/g, (d) => SUP[+d]);
}

export function formatNumber(v: number, sig = 10): string {
  if (Number.isNaN(v)) return 'undefined';
  if (v === Infinity) return '∞';
  if (v === -Infinity) return '−∞';
  if (v === 0) return '0';
  // whole numbers that are exactly representable are shown in full (123456789012345, not 1.23×10¹⁴)
  if (Number.isInteger(v) && Math.abs(v) < 1e15) return String(v).replace('-', '−');
  const a = Math.abs(v);
  if (a >= 1e12 || a < 1e-6) {
    const e = Math.floor(Math.log10(a));
    let m = v / Math.pow(10, e);
    let ms = trimZeros(m.toPrecision(Math.min(sig, 8)));
    if (Math.abs(parseFloat(ms)) >= 10) {
      m /= 10;
      ms = trimZeros(m.toPrecision(Math.min(sig, 8)));
      return `${ms.replace('-', '−')}×10${sup(e + 1)}`;
    }
    return `${ms.replace('-', '−')}×10${sup(e)}`;
  }
  let s = v.toPrecision(sig);
  if (s.includes('e')) s = String(Number(s));
  return trimZeros(s).replace('-', '−');
}

function trimZeros(s: string): string {
  if (!s.includes('.') || s.includes('e')) return s;
  return s.replace(/\.?0+$/, '');
}

/** Short format for slider values, cell values */
export function formatShort(v: number): string {
  return formatNumber(v, 6);
}

/** Plain decimal string suitable for writing back into LaTeX */
export function numToLatex(v: number, digits = 6): string {
  if (!Number.isFinite(v)) return '0';
  let s = Number(v.toPrecision(digits)).toString();
  if (s.includes('e')) {
    const [m, e] = s.split('e');
    s = `${m}\\cdot10^{${parseInt(e)}}`;
  }
  return s;
}

export function formatValue(v: unknown, t: string): string {
  switch (t) {
    case 'n':
      return formatNumber(v as number);
    case 'b':
      return v ? 'true' : 'false';
    case 'p': {
      const p = v as number[];
      return `(${formatNumber(p[0], 6)}, ${formatNumber(p[1], 6)})`;
    }
    case 'L':
    case 'B': {
      const L = v as unknown[];
      const shown = L.slice(0, 20).map((x) => (t === 'L' ? formatNumber(x as number, 6) : String(x)));
      return `[${shown.join(', ')}${L.length > 20 ? ', …' : ''}]`;
    }
    case 'P': {
      const L = v as number[][];
      const shown = L.slice(0, 10).map((p) => `(${formatNumber(p[0], 5)}, ${formatNumber(p[1], 5)})`);
      return `[${shown.join(', ')}${L.length > 10 ? ', …' : ''}]`;
    }
  }
  return String(v);
}

/** Plain-text number input such as "2pi" or "-3π/2" → LaTeX the parser reads (single pass) */
export function toLatexNumber(text: string): string {
  return text.replace(/π|pi/g, '\\pi ').trim();
}
