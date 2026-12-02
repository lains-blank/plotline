// Parse pasted tabular text (spreadsheets, CSV, TSV, whitespace-aligned columns) into table columns.

export interface PastedTable {
  /** header label for each column (null when the data had no header row) */
  headers: string[] | null;
  /** cell strings per column, ready for table cells ('' for blank/non-numeric) */
  columns: string[][];
  rows: number;
  /** labels of columns that were dropped because they weren't numeric (e.g. dates) */
  dropped: string[];
  /** rows beyond MAX_ROWS that were left out */
  truncated: number;
}

const MAX_COLS = 50;
/** more rows than this would mean tens of thousands of table inputs */
export const MAX_ROWS = 5000;

function splitCsvLine(line: string, delim: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** Number written in a spreadsheet-ish way → number, or null if it isn't one */
export function parseNumberCell(raw: string): number | null {
  let s = raw.trim().replace(/^"(.*)"$/, '$1').trim();
  if (!s) return null;
  s = s.replace(/[−–]/g, '-').replace(/ /g, '');
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    // accounting negative: (12.5)
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/^[$€£¥]/, '').replace(/^(-)[$€£¥]/, '$1');
  let pct = false;
  if (s.endsWith('%')) {
    pct = true;
    s = s.slice(0, -1);
  }
  // thousands separators: 1,234,567.8 or 1 234 567
  if (/^-?\d{1,3}([, ]\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/[, ]/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return null;
  let v = Number(s);
  if (!Number.isFinite(v)) return null;
  if (pct) v /= 100;
  return neg ? -v : v;
}

/** Number → cell text the expression parser understands (no "1e5" style exponents) */
export function numberToCell(v: number): string {
  const s = String(v);
  if (!s.includes('e')) return s;
  const [m, e] = s.split('e');
  return `${m}\\cdot10^{${parseInt(e, 10)}}`;
}

/** Split text into rows of raw cells, guessing the delimiter */
export function splitGrid(text: string): string[][] | null {
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((l) => l.trim() !== '');
  if (!lines.length) return null;
  if (lines.some((l) => l.includes('\t'))) return lines.map((l) => l.split('\t').map((c) => c.trim().replace(/^"(.*)"$/, '$1')));
  for (const d of [',', ';', '|']) {
    // a delimiter must appear on (nearly) every line
    const withD = lines.filter((l) => l.includes(d)).length;
    if (withD >= Math.max(1, lines.length - 1) && withD > 0) return lines.map((l) => splitCsvLine(l, d));
  }
  if (lines.length >= 2 || /\S\s{2,}\S/.test(lines[0])) return lines.map((l) => l.trim().split(/\s+/));
  return [[lines[0].trim()]];
}

/**
 * Interpret pasted text as a table of numbers. Returns null when the text doesn't look like
 * tabular data (so ordinary expression pastes like "y=x^2" or "1,2,3" are left alone).
 */
export function parseTabular(text: string): PastedTable | null {
  const grid = splitGrid(text);
  if (!grid || grid.length < 2) return null;
  let rows = grid;
  const isNum = (c: string | undefined) => c !== undefined && parseNumberCell(c) !== null;

  // header row: has text cells while the rows below are mostly numeric
  let headers: string[] | null = null;
  const first = rows[0];
  const second = rows[1];
  if (first.some((c) => c.trim() !== '' && !isNum(c)) && second.filter(isNum).length >= Math.max(1, second.length / 2)) {
    headers = first.map((c) => c.trim());
    rows = rows.slice(1);
  }
  if (!rows.length) return null;
  const truncated = Math.max(0, rows.length - MAX_ROWS);
  rows = rows.slice(0, MAX_ROWS);
  const ncols = Math.min(MAX_COLS, Math.max(...rows.map((r) => r.length)));

  // keep columns that are mostly numeric
  const keep: number[] = [];
  const dropped: string[] = [];
  for (let c = 0; c < ncols; c++) {
    const cells = rows.map((r) => r[c] ?? '').filter((x) => x.trim() !== '');
    const numeric = cells.filter(isNum).length;
    if (cells.length && numeric / cells.length >= 0.6) keep.push(c);
    else if (cells.length) dropped.push(headers?.[c] || `column ${c + 1}`);
  }
  if (!keep.length) return null;
  // overall the paste must be numeric data, not prose or code
  const total = rows.reduce((n, r) => n + r.filter((x) => x.trim() !== '').length, 0);
  const numericCells = rows.reduce((n, r) => n + r.filter(isNum).length, 0);
  if (numericCells / Math.max(1, total) < 0.5) return null;

  const columns = keep.map((c) =>
    rows.map((r) => {
      const v = parseNumberCell(r[c] ?? '');
      return v === null ? '' : numberToCell(v);
    }),
  );
  // a single pasted line split on commas is a list, not a table
  if (rows.length < 2 && columns.length < 2) return null;
  return { headers: headers ? keep.map((c) => headers![c] ?? '') : null, columns, rows: rows.length, dropped, truncated };
}

/** Raw grid for pasting into existing table cells (header row skipped, any cell content kept) */
export function parseCellGrid(text: string): string[][] | null {
  const grid = splitGrid(text);
  if (!grid) return null;
  if (grid.length === 1 && grid[0].length === 1) return null; // single value: normal paste
  const t = parseTabular(text);
  const rows = t?.headers ? grid.slice(1) : grid;
  return rows.map((r) =>
    r.map((c) => {
      const v = parseNumberCell(c);
      return v === null ? c.trim() : numberToCell(v);
    }),
  );
}
