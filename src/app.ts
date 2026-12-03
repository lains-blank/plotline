// Application controller
import { DragSpec, Engine, ItemOutput } from './engine';
import { emptyDoc, EXAMPLES, newColumn, newExpr, newNote, newTable, resetColors, sanitizeViewport, uid } from './doc';
import { GraphView, POI } from './graph/renderer';
import { comparisonSpans, setInclusive } from './math/compare';
import { numToLatex } from './math/format';
import { defaultSlider, snapValue, valueToT } from './slider';
import { parseCellGrid, parseTabular, PastedTable } from './paste';
import { allocParams, regModel, regressionLatex } from './math/regmodels';
import { displayName, nameToLatex } from './math/names';
import { baseName, isMac, shortcutLabel } from './platform';
import { checkForUpdate } from './update';
import { COLORS } from './types';
import type { ExprItem, GraphDoc, Item, Settings, SliderCfg, Style, TableItem, Viewport } from './types';
import { closePopover, h, ICONS, menu, openPopover, toast } from './ui/dom';
import { AppApi, ExpressionList } from './ui/list';
import { loadPrefs, savePrefs } from './prefs';
import { openExamples, openHelp, openRegressionPicker, openSettingsPopover, openStylePopover } from './ui/panels';

interface NativeApi {
  openFile(): Promise<{ path: string; content: string } | null>;
  saveFile(path: string | null, content: string, saveAs: boolean): Promise<string | null>;
  savePng(dataUrl: string): Promise<string | null>;
  setTitle(t: string): void;
  onMenu(cb: (cmd: string) => void): void;
  onOpenFile?(cb: (f: { path: string; content?: string; error?: string }) => void): void;
}
declare global {
  interface Window {
    plotline?: NativeApi;
  }
}

type Doc = GraphDoc & { title?: string };
const AUTOSAVE_KEY = 'plotline:autosave';

export class App implements AppApi {
  doc: Doc;
  engine = new Engine();
  view: GraphView;
  list: ExpressionList;
  selectedId: string | null = null;
  filePath: string | null = null;
  private past: string[] = [];
  private future: string[] = [];
  private lastSnap = '';
  private histTimer = 0;
  private saveTimer = 0;
  private animRaf = 0;
  /** per-slider animation position; `shown` is the value the animation last wrote */
  private animState = new Map<string, { raw: number; shown: number }>();
  private lastAnim = 0;
  private savedSnap = '';
  private rebuildQueued = false;
  native = window.plotline;

  constructor() {
    this.doc = this.loadAutosave() ?? emptyDoc();
    this.view = new GraphView(document.getElementById('graph')!, {
      onViewportChange: (vp) => {
        this.doc.viewport = vp;
        this.scheduleSave();
      },
      onSelect: (id) => this.select(id, true),
      onDragPoint: (spec, x, y, done) => this.dragPoint(spec, x, y, done),
      onAddPoint: (poi) => this.addPointFromPoi(poi),
    });
    this.list = new ExpressionList(document.getElementById('list')!, this);
    this.applyTheme();
    this.view.settings = this.doc.settings;
    // restore the saved view now (a later frame could clobber views set in the meantime)
    this.view.squareOnFirstSize = this.doc.squareView !== false;
    this.view.setViewport(this.doc.viewport, this.view.W > 1 && this.doc.squareView !== false);
    this.rebuild(true);
    this.lastSnap = this.snapshot();
    this.savedSnap = this.lastSnap;
    this.bindChrome();
    this.updateTitle();
    this.startAnimationIfNeeded();
    // desktop app only: tell the user about a newer release (once per launch, silent on failure)
    if (this.native) setTimeout(() => void this.checkUpdates(), 3000);
  }

  private async checkUpdates() {
    if (!loadPrefs(localStorage).checkUpdates) return;
    const u = await checkForUpdate(__APP_VERSION__, (...a) => fetch(...a));
    if (!u || document.getElementById('update-notice')) return;
    const close = h('button', { class: 'update-close', title: 'Dismiss', onclick: () => note.remove() }, '×');
    const dl = h('button', { class: 'btn primary', onclick: () => (window.open(u.url), note.remove()) }, 'Download');
    const note = h('div', { id: 'update-notice', role: 'status' }, h('span', {}, `Plotline v${u.version} is available`), dl, close);
    document.body.append(note);
  }

  // ---------- AppApi ----------
  items() {
    return this.doc.items;
  }
  output(id: string): ItemOutput | undefined {
    return this.engine.outputs.get(id);
  }
  find(id: string): Item | undefined {
    return this.doc.items.find((i) => i.id === id);
  }
  evalConst(latex: string, fallback: number) {
    return this.engine.evalConst(latex, fallback);
  }

  rebuild(forceList = false) {
    const t0 = performance.now();
    this.engine.build(this.doc.items, this.doc.settings);
    this.ensureSliderCfgs();
    this.view.graphs = this.engine.graphs;
    this.view.settings = this.doc.settings;
    this.view.invalidate();
    this.list.render(forceList);
    this.scheduleSave();
    const dt = performance.now() - t0;
    if (dt > 50) console.debug(`rebuild ${dt.toFixed(1)}ms`);
  }

  /** Coalesce rebuilds into one per frame while typing */
  queueRebuild() {
    if (this.rebuildQueued) return;
    this.rebuildQueued = true;
    setTimeout(() => this.flush(), 0);
  }

  /** Run a pending rebuild immediately */
  flush() {
    if (this.rebuildQueued) {
      this.rebuildQueued = false;
      this.rebuild();
    }
  }

  private ensureSliderCfgs() {
    for (const it of this.doc.items) {
      if (it.type !== 'expr') continue;
      const o = this.engine.outputs.get(it.id);
      if (o?.slider && !it.slider) {
        const v = o.slider.value;
        it.slider = defaultSlider(v);
      }
    }
  }

  setLatex(id: string, latex: string) {
    const it = this.find(id);
    if (!it || it.type !== 'expr' || it.latex === latex) return;
    it.latex = latex;
    this.queueRebuild();
    this.historyLater();
  }

  patchItem(id: string, patch: Record<string, unknown>, rebuild = true) {
    const it = this.find(id);
    if (!it) return;
    Object.assign(it, patch);
    if (rebuild) this.rebuild();
    else {
      this.view.invalidate();
      this.list.updateRow(id);
      this.scheduleSave();
    }
    if ('slider' in patch) this.startAnimationIfNeeded();
    this.historyLater();
  }

  select(id: string | null, fromGraph = false) {
    if (this.selectedId === id) return;
    this.selectedId = id;
    this.list.setSelected(id);
    this.view.setSelected(id);
    if (fromGraph && id) this.list.scrollTo(id);
  }

  insertItem(item: Item, index: number, focus = true) {
    this.doc.items.splice(index, 0, item);
    this.rebuild();
    this.commitHistory();
    if (focus) this.list.focusItem(item.id);
  }

  newExprAfter(id: string | null, latex = '') {
    const i = id ? this.doc.items.findIndex((it) => it.id === id) : this.doc.items.length - 1;
    // reuse an empty expression right below
    const next = this.doc.items[i + 1];
    if (next && next.type === 'expr' && !next.latex.trim() && !latex) {
      this.list.focusItem(next.id, 'start');
      return;
    }
    this.insertItem(newExpr(latex), i + 1);
  }

  removeItem(id: string, focusPrev = false) {
    const i = this.doc.items.findIndex((it) => it.id === id);
    if (i < 0) return;
    this.doc.items.splice(i, 1);
    if (!this.doc.items.length) this.doc.items.push(newExpr(''));
    if (this.selectedId === id) this.select(null);
    this.rebuild();
    this.commitHistory();
    if (focusPrev) {
      const target = this.doc.items[Math.max(0, i - 1)];
      if (target) this.list.focusItem(target.id, 'end');
    }
  }

  moveItem(id: string, to: number) {
    const i = this.doc.items.findIndex((it) => it.id === id);
    if (i < 0) return;
    const [it] = this.doc.items.splice(i, 1);
    this.doc.items.splice(to, 0, it);
    this.rebuild();
    this.commitHistory();
  }

  addSliders(names: string[], afterId: string) {
    let i = this.doc.items.findIndex((it) => it.id === afterId);
    for (const n of names) {
      if (this.engine.definedBy.has(n)) continue;
      this.doc.items.splice(++i, 0, newExpr(`${nameToLatex(n)}=1`));
    }
    this.rebuild();
    this.commitHistory();
  }

  /** Slider movement: fast path without full rebuild */
  setSlider(id: string, value: number, commit: boolean) {
    const it = this.find(id) as ExprItem | undefined;
    const o = this.output(id);
    if (!it || !o?.slider) return;
    const name = o.slider.name;
    const eq = it.latex.indexOf('=');
    it.latex = `${eq > 0 ? it.latex.slice(0, eq) : nameToLatex(name)}=${numToLatex(value, 8)}`;
    this.engine.setValue(name, value);
    this.view.invalidate();
    this.list.updateOutputs();
    this.list.updateRow(id);
    this.syncField(id, it.latex);
    this.scheduleSave();
    if (commit) this.commitHistory();
  }

  toggleHidden(id: string, colId?: string) {
    const it = this.find(id);
    if (!it) return;
    if (it.type === 'table' && colId) {
      const c = it.columns.find((c) => c.id === colId);
      if (c) c.hidden = !c.hidden;
    } else if (it.type === 'expr') it.hidden = !it.hidden;
    this.rebuild();
    this.commitHistory();
  }

  openStyle(id: string, anchor: HTMLElement, colId?: string) {
    const it = this.find(id);
    if (!it) return;
    let style: Style | undefined;
    let kind: 'curve' | 'points' | 'region' | 'any' = 'any';
    const extra: HTMLElement[] = [];
    if (it.type === 'table' && colId) {
      style = it.columns.find((c) => c.id === colId);
      kind = 'points';
      if (it.columns[0]?.id !== colId)
        extra.push(
          h(
            'button',
            {
              class: 'btn',
              style: 'margin-right:6px',
              onclick: () => {
                closePopover();
                this.openRegressionMenu(id, anchor, colId);
              },
            },
            'Add regression…',
          ),
        );
      extra.push(
        h(
          'button',
          {
            class: 'btn',
            onclick: () => {
              closePopover();
              it.columns = it.columns.filter((c) => c.id !== colId);
              if (it.columns.length === 0) this.removeItem(id);
              else {
                this.rebuild();
                this.commitHistory();
              }
            },
          },
          'Delete column',
        ),
      );
    } else if (it.type === 'expr') {
      style = it;
      const graphs = this.engine.graphs.filter((g) => g.itemId === id);
      const kinds = new Set(graphs.map((g) => g.kind));
      if (kinds.has('points') && kinds.size === 1) kind = 'points';
      else if (kinds.has('region') || kinds.has('ineq') || kinds.has('polygon')) kind = 'region';
      else if (kinds.size) kind = 'curve';
      // inequalities: switch between strict (<, dashed) and or-equal-to (≤, solid)
      const spans = comparisonSpans(it.latex);
      if (spans.length && (kinds.has('region') || kinds.has('ineq'))) {
        const cb = h('input', { type: 'checkbox', checked: spans.every((sp) => sp.inclusive) });
        cb.addEventListener('change', () => {
          it.latex = setInclusive(it.latex, cb.checked);
          this.rebuild(true);
          this.commitHistory();
        });
        extra.push(h('label', { class: 'check', title: 'Switch between < and ≤ (dashed or solid boundary)' }, cb, 'Include boundary (or equal to)'));
      }
      const o = this.output(id);
      if (o?.canTable?.fn) {
        extra.push(h('button', { class: 'btn', onclick: () => (closePopover(), this.tableFromFunction(id)) }, 'Create table'));
      }
    }
    if (!style) return;
    openStylePopover(anchor, style, {
      kind,
      extra,
      onChange: (p) => {
        if ('showLabel' in p || 'lines' in p) this.rebuild();
        else {
          this.view.invalidate();
          this.list.updateRow(id);
        }
        this.scheduleSave();
        this.historyLater();
      },
    });
  }

  tableFromFunction(id: string) {
    const o = this.output(id);
    if (!o?.canTable?.fn) return;
    const used = new Set(this.engine.definedBy.keys());
    let k = 1;
    while (used.has(`x_${k}`)) k++;
    const xs = ['-2', '-1', '0', '1', '2'];
    const t = newTable([newColumn(`x_{${k}}`, xs), newColumn(`${o.canTable.fn}\\left(x_{${k}}\\right)`, [])]);
    const i = this.doc.items.findIndex((it) => it.id === id);
    this.insertItem(t, i + 1, false);
  }

  setCell(id: string, colId: string, row: number, text: string) {
    const it = this.find(id) as TableItem | undefined;
    const col = it?.columns.find((c) => c.id === colId);
    if (!col) return;
    while (col.values.length <= row) col.values.push('');
    col.values[row] = text;
    // trim trailing empties
    while (col.values.length && !col.values[col.values.length - 1].trim()) col.values.pop();
    this.queueRebuild();
    this.historyLater();
  }

  setColumnLatex(id: string, colId: string, latex: string) {
    const it = this.find(id) as TableItem | undefined;
    const col = it?.columns.find((c) => c.id === colId);
    if (!col || col.latex === latex) return;
    col.latex = latex;
    this.queueRebuild();
    this.historyLater();
  }

  addColumn(id: string) {
    const it = this.find(id) as TableItem | undefined;
    if (!it) return;
    const used = new Set([...this.engine.definedBy.keys()]);
    for (const t of this.doc.items) if (t.type === 'table') for (const c of t.columns) used.add(c.latex.replace(/[{}]/g, ''));
    let k = 1;
    while (used.has(`y_${k}`)) k++;
    it.columns.push(newColumn(`y_{${k}}`, []));
    this.rebuild();
    this.commitHistory();
  }

  addTable() {
    const used = new Set([...this.engine.definedBy.keys()]);
    let k = 1;
    while (used.has(`x_${k}`) || used.has(`y_${k}`)) k++;
    const t = newTable([newColumn(`x_{${k}}`, []), newColumn(`y_{${k}}`, [])]);
    const i = this.selectedId ? this.doc.items.findIndex((x) => x.id === this.selectedId) : this.doc.items.length - 1;
    this.insertItem(t, i + 1);
  }

  /** Names already taken by definitions, table columns and regression parameters (x_1 style) */
  private usedNames(exceptItem?: string): Set<string> {
    const used = new Set([...this.engine.definedBy.keys()]);
    for (const t of this.doc.items) if (t.type === 'table') for (const c of t.columns) used.add(c.latex.replace(/[{}\\ ]/g, ''));
    for (const [id, o] of this.engine.outputs) if (id !== exceptItem) for (const p of o.regression?.params ?? []) used.add(p.name);
    for (const n of ['x', 'y', 'r', 'e', 'pi', 'tau', 'theta', 't']) used.add(n);
    return used;
  }

  /** "y_{1}" → "y_1" when a column header is a plain variable name */
  private columnName(latex: string): string | null {
    const n = latex.replace(/[{}\s]/g, '');
    return /^[a-zA-Z](_[a-zA-Z0-9]+)?$/.test(n) ? n : null;
  }

  /** Model chooser for a table; `colId` preselects the column to fit */
  openRegressionMenu(tableId: string, anchor: HTMLElement, colId?: string) {
    const t = this.find(tableId) as TableItem | undefined;
    if (!t) return;
    if (!t.columns[0] || !this.columnName(t.columns[0].latex)) return toast('The first column needs a name like x₁ to fit a regression');
    const cols = t.columns.slice(1).filter((c) => this.columnName(c.latex));
    if (!cols.length) return toast('Add a column of y values first');
    const pick = cols.find((c) => c.id === colId) ?? cols.find((c) => !c.hidden) ?? cols[0];
    openRegressionPicker(anchor, {
      columns: cols.map((c) => ({ id: c.id, label: displayName(this.columnName(c.latex)!), color: c.color })),
      selected: pick.id,
      onPick: (cid, kind) => this.addRegression(tableId, cid, kind),
    });
  }

  addRegression(tableId: string, colId: string, kind: string) {
    const t = this.find(tableId) as TableItem | undefined;
    const model = regModel(kind);
    const col = t?.columns.find((c) => c.id === colId);
    if (!t || !model || !col) return;
    const x = this.columnName(t.columns[0].latex)!;
    const y = this.columnName(col.latex)!;
    const params = allocParams(model, this.usedNames());
    const latex = regressionLatex(model, x, y, params);
    // first fit of a column matches its points; further fits get their own colors
    const siblings = this.doc.items.filter((i): i is ExprItem => i.type === 'expr' && !!i.regModel && i.regModel.x === x && i.regModel.y === y);
    const taken = new Set([col.color.toLowerCase(), ...siblings.map((i) => i.color.toLowerCase()), ...t.columns.map((c) => c.color.toLowerCase())]);
    const color = siblings.length ? (COLORS.find((c) => !taken.has(c.toLowerCase())) ?? COLORS[siblings.length % COLORS.length]) : col.color;
    const item = newExpr(latex, { color, regModel: { kind, x, y, latex } });
    // keep a table's regressions together, right below it
    let at = this.doc.items.indexOf(t) + 1;
    while (at < this.doc.items.length) {
      const n = this.doc.items[at];
      if (n.type === 'expr' && n.regModel && n.regModel.x === x) at++;
      else break;
    }
    this.doc.items.splice(at, 0, item);
    this.rebuild();
    this.commitHistory();
    this.select(item.id, true);
    const r = this.output(item.id)?.regression;
    if (r?.r2 != null) toast(`${model.label} fit · R² = ${r.r2.toFixed(4)}`);
  }

  /** Switch a menu-created regression to another model type */
  setRegressionModel(id: string, kind: string) {
    const it = this.find(id) as ExprItem | undefined;
    const model = regModel(kind);
    if (!it?.regModel || !model) return;
    const params = allocParams(model, this.usedNames(id));
    const latex = regressionLatex(model, it.regModel.x, it.regModel.y, params);
    it.latex = latex;
    it.regModel = { ...it.regModel, kind, latex };
    this.rebuild(true);
    this.commitHistory();
  }

  /**
   * Handle pasted text. If it is tabular numeric data, create a table (replacing `targetId` when
   * that's an empty expression, otherwise inserting after it) and return true.
   */
  pasteData(text: string, targetId: string | null): boolean {
    const t = parseTabular(text);
    if (!t) return false;
    this.createTableFromPaste(t, targetId);
    return true;
  }

  private createTableFromPaste(t: PastedTable, targetId: string | null) {
    const used = this.usedNames();
    let k = 1;
    while (used.has(`x_${k}`) || used.has(`y_${k}`)) k++;
    const names = [`x_${k}`];
    used.add(`x_${k}`);
    let j = k;
    for (let c = 1; c < t.columns.length; c++) {
      while (used.has(`y_${j}`)) j++;
      names.push(`y_${j}`);
      used.add(`y_${j}`);
    }
    const cols = t.columns.map((vals, c) => {
      const [base, sub] = names[c].split('_');
      return newColumn(`${base}_{${sub}}`, vals, { pointSize: t.rows > 300 ? 5 : 9 });
    });
    const table = newTable(cols);
    const items: Item[] = [];
    const labelled = t.headers?.map((hd, c) => (hd ? `${displayName(names[c])} = ${hd}` : '')).filter(Boolean) ?? [];
    if (labelled.length || t.dropped.length) {
      let text = labelled.length ? `Columns: ${labelled.join(', ')}` : '';
      if (t.dropped.length) text += `${text ? '\n' : ''}Skipped non-numeric: ${t.dropped.join(', ')}`;
      items.push(newNote(text));
    }
    items.push(table);
    let at = targetId ? this.doc.items.findIndex((x) => x.id === targetId) : -1;
    const target = at >= 0 ? this.doc.items[at] : undefined;
    if (target && target.type === 'expr' && !target.latex.trim()) this.doc.items.splice(at, 1, ...items);
    else {
      if (at < 0) at = this.doc.items.length - 1;
      this.doc.items.splice(at + 1, 0, ...items);
    }
    this.rebuild();
    this.commitHistory();
    this.fitToTable(table);
    this.select(table.id, true);
    toast(
      `Created a table with ${t.rows} row${t.rows === 1 ? '' : 's'} × ${t.columns.length} column${t.columns.length === 1 ? '' : 's'}` +
        (t.truncated ? ` (left out the last ${t.truncated} rows; the limit is ${t.rows})` : ''),
    );
  }

  /** Zoom the graph so a table's points are all in view */
  fitToTable(table: TableItem) {
    const o = this.output(table.id);
    if (!o?.cols) return;
    const xs = (o.cols[table.columns[0].id]?.values ?? []).filter(Number.isFinite);
    const ys = table.columns.slice(1).flatMap((c) => (o.cols![c.id]?.values ?? []).filter(Number.isFinite));
    if (!xs.length) return;
    const span = (v: number[]) => {
      let lo = Math.min(...v),
        hi = Math.max(...v);
      if (lo === hi) {
        lo -= 1;
        hi += 1;
      }
      const pad = (hi - lo) * 0.1;
      return [lo - pad, hi + pad];
    };
    const [xmin, xmax] = span(xs);
    const [ymin, ymax] = ys.length ? span(ys) : [-10, 10];
    this.view.setViewport({ xmin, xmax, ymin, ymax });
    this.doc.viewport = this.view.vp;
    this.scheduleSave();
  }

  /** Paste a block of cells into an existing table starting at (colId,row); adds columns/rows as needed */
  pasteIntoTable(id: string, colId: string, row: number, text: string): boolean {
    const it = this.find(id) as TableItem | undefined;
    const grid = parseCellGrid(text);
    if (!it || !grid) return false;
    let c0 = it.columns.findIndex((c) => c.id === colId);
    if (c0 < 0) c0 = 0;
    const width = Math.max(...grid.map((r) => r.length));
    const used = this.usedNames();
    let j = 1;
    while (it.columns.length < c0 + width) {
      while (used.has(`y_${j}`)) j++;
      used.add(`y_${j}`);
      it.columns.push(newColumn(`y_{${j}}`, []));
    }
    grid.forEach((r, ri) =>
      r.forEach((cell, ci) => {
        const col = it.columns[c0 + ci];
        while (col.values.length <= row + ri) col.values.push('');
        col.values[row + ri] = cell;
      }),
    );
    for (const col of it.columns) while (col.values.length && !col.values[col.values.length - 1].trim()) col.values.pop();
    this.rebuild();
    this.commitHistory();
    toast(`Pasted ${grid.length} row${grid.length === 1 ? '' : 's'}`);
    return true;
  }

  addNote() {
    const i = this.selectedId ? this.doc.items.findIndex((x) => x.id === this.selectedId) : this.doc.items.length - 1;
    this.insertItem(newNote(''), i + 1);
  }

  // ---------- points ----------
  /** Save a double-clicked point of interest as a labeled point below its curve */
  addPointFromPoi(poi: POI) {
    const clean = (v: number) => {
      if (Math.abs(v - Math.round(v)) < 1e-9 * Math.max(1, Math.abs(v))) v = Math.round(v);
      return numToLatex(v === 0 ? 0 : v, 10); // also turns -0 into 0
    };
    const latex = `\\left(${clean(poi.x)},${clean(poi.y)}\\right)`;
    const pretty = `(${clean(poi.x).replace(/\\cdot10\^\{(-?\d+)\}/, '×10^$1')}, ${clean(poi.y).replace(/\\cdot10\^\{(-?\d+)\}/, '×10^$1')})`;
    // already plotted as a point (within a pixel)? don't add it twice
    const fr = this.view.frame();
    const px = (x: number) => ((x - fr.xmin) / (fr.xmax - fr.xmin)) * fr.W;
    const py = (y: number) => ((y - fr.ymin) / (fr.ymax - fr.ymin)) * fr.H;
    const existing = this.engine.graphs.find(
      (g) => g.kind === 'points' && g.get().some((p) => Math.abs(px(p[0]) - px(poi.x)) < 1 && Math.abs(py(p[1]) - py(poi.y)) < 1),
    );
    if (existing) {
      this.list.scrollTo(existing.itemId);
      toast(`${pretty} is already in the list`);
      return;
    }
    const source = this.find(poi.itemId);
    const color = source?.type === 'expr' ? source.color : COLORS[0];
    const item = newExpr(latex, { color, showLabel: true, poiOf: poi.itemId });
    // below its curve, after points already saved from it
    let at = source ? this.doc.items.indexOf(source) + 1 : this.doc.items.length;
    while (at < this.doc.items.length) {
      const n = this.doc.items[at];
      if (n.type === 'expr' && n.poiOf === poi.itemId) at++;
      else break;
    }
    this.doc.items.splice(at, 0, item);
    this.rebuild();
    this.commitHistory();
    this.list.scrollTo(item.id);
    toast(`Added ${poi.kind} ${pretty}`);
  }

  private dragPoint(spec: DragSpec, x: number, y: number, done: boolean) {
    const it = this.find(spec.itemId) as ExprItem | undefined;
    if (!it) return;
    const setVar = (c: DragSpec['x'], v: number) => {
      if (c?.kind !== 'var' || !c.name) return;
      const sid = this.engine.sliderNames.get(c.name);
      if (sid) {
        const sit = this.find(sid) as ExprItem;
        const eq = sit.latex.indexOf('=');
        sit.latex = `${sit.latex.slice(0, eq)}=${numToLatex(v, 8)}`;
        this.engine.setValue(c.name, v);
      }
    };
    const lit = spec.x?.kind === 'lit' || spec.y?.kind === 'lit';
    if (lit) {
      const coord = (c: DragSpec['x'], v: number) => (c?.kind === 'lit' ? numToLatex(v, 8) : nameToLatex(c!.name!));
      setVar(spec.x, x);
      setVar(spec.y, y);
      it.latex = `${spec.prefix}\\left(${coord(spec.x, x)},${coord(spec.y, y)}\\right)`;
      this.rebuild(true);
    } else {
      setVar(spec.x, x);
      setVar(spec.y, y);
      this.view.invalidate();
      this.list.render(true);
    }
    this.scheduleSave();
    if (done) this.commitHistory();
  }

  // ---------- animation ----------
  togglePlay(id: string) {
    const it = this.find(id) as ExprItem | undefined;
    if (!it?.slider) return;
    it.slider.playing = !it.slider.playing;
    it.slider.dir = it.slider.dir ?? 1;
    // resume from the slider's current value (it may have been dragged while paused)
    this.animState.delete(id);
    if (it.slider.playing) {
      const v = this.output(id)?.slider?.value;
      // "once" mode restarts from the first value when it had finished at the second
      if (it.slider.mode === 'once' && v !== undefined && valueToT(it.slider, v) >= 1 - 1e-9) this.setSlider(id, it.slider.min, false);
    }
    this.list.updateRow(id);
    this.startAnimationIfNeeded();
  }

  private startAnimationIfNeeded() {
    const any = this.doc.items.some((i) => i.type === 'expr' && i.slider?.playing);
    if (any && !this.animRaf) {
      this.lastAnim = performance.now();
      this.animRaf = requestAnimationFrame((t) => this.animate(t));
    }
  }

  private animate(t: number) {
    this.animRaf = 0;
    const dt = Math.min(0.1, (t - this.lastAnim) / 1000);
    this.lastAnim = t;
    let any = false;
    for (const it of this.doc.items) {
      if (it.type !== 'expr' || !it.slider?.playing) continue;
      const o = this.output(it.id);
      if (!o?.slider) continue; // e.g. mid-edit and not a valid number right now
      any = true;
      const cfg: SliderCfg = it.slider;
      const cur = o.slider.value;
      // animate position t: 0 = first value, 1 = second value (the first may be the larger one)
      let st = this.animState.get(it.id);
      if (!st || st.shown !== cur) st = { raw: valueToT(cfg, cur), shown: cur }; // value changed elsewhere
      if (cfg.mode !== 'bounce') cfg.dir = 1; // only back & forth runs backwards
      let dir = cfg.dir ?? 1;
      let nv: number;
      if (cfg.max === cfg.min) nv = 0;
      else {
        nv = st.raw + dir * dt * (cfg.speed / 5);
        if (cfg.mode === 'loop') {
          if (nv > 1 || nv < 0) nv = ((nv % 1) + 1) % 1;
        } else if (cfg.mode === 'bounce') {
          // reflect off both ends (works for any overshoot, e.g. after shrinking the range)
          let p = ((nv % 2) + 2) % 2;
          const goingDown = p > 1;
          if (goingDown) p = 2 - p;
          if ((nv > 1 || nv < 0) && goingDown) dir = -dir as 1 | -1;
          cfg.dir = dir as 1 | -1;
          nv = p;
        } else if (nv >= 1 || nv < 0) {
          nv = Math.max(0, Math.min(1, nv));
          if (nv >= 1) cfg.playing = false;
        }
      }
      const v = snapValue(cfg, cfg.min + nv * (cfg.max - cfg.min), true);
      st.raw = nv;
      st.shown = v;
      this.animState.set(it.id, st);
      if (v !== cur) {
        const eq = it.latex.indexOf('=');
        it.latex = `${it.latex.slice(0, eq)}=${numToLatex(v, 8)}`;
        this.engine.setValue(o.slider.name, v);
      }
      if (!cfg.playing) this.list.updateRow(it.id);
    }
    if (any) {
      this.view.invalidate();
      this.list.updateOutputs();
      for (const it of this.doc.items) {
        if (it.type === 'expr' && it.slider?.playing) this.syncField(it.id, it.latex);
      }
      this.scheduleSave();
    }
    if (this.doc.items.some((i) => i.type === 'expr' && i.slider?.playing)) this.animRaf = requestAnimationFrame((tt) => this.animate(tt));
  }

  /** Show a programmatic value change in an expression field, unless the user is typing in it */
  private syncField(id: string, latex: string) {
    const row = this.list.rows.get(id) as any;
    if (!row?.mf || row.mf.value === latex) return;
    if (document.activeElement === row.mf && performance.now() - row.lastInput < 2000) return;
    row.mf.setValue(latex, { silenceNotifications: true });
  }

  // ---------- history ----------
  private snapshot(): string {
    return JSON.stringify({ items: this.doc.items, settings: this.doc.settings, title: this.doc.title }, (k, v) => (k === 'playing' ? undefined : v));
  }

  historyLater() {
    clearTimeout(this.histTimer);
    this.histTimer = window.setTimeout(() => this.commitHistory(), 500);
  }

  commitHistory() {
    clearTimeout(this.histTimer);
    const s = this.snapshot();
    if (s === this.lastSnap) return;
    this.past.push(this.lastSnap);
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.lastSnap = s;
    this.updateUndoButtons();
    this.updateTitle();
  }

  private restore(s: string) {
    const d = JSON.parse(s);
    this.doc.items = d.items;
    this.doc.settings = d.settings;
    this.doc.title = d.title;
    this.lastSnap = s;
    this.applyTheme();
    this.rebuild(true);
    this.updateUndoButtons();
    this.updateTitle();
  }

  undo() {
    this.commitHistory();
    const s = this.past.pop();
    if (!s) return;
    this.future.push(this.lastSnap);
    this.restore(s);
  }

  redo() {
    const s = this.future.pop();
    if (!s) return;
    this.past.push(this.lastSnap);
    this.restore(s);
  }

  private updateUndoButtons() {
    (document.getElementById('btn-undo') as HTMLButtonElement).disabled = !this.past.length;
    (document.getElementById('btn-redo') as HTMLButtonElement).disabled = !this.future.length;
  }

  // ---------- persistence ----------
  private loadAutosave(): Doc | null {
    try {
      const s = localStorage.getItem(AUTOSAVE_KEY);
      if (!s) return null;
      const d = JSON.parse(s);
      if (!d.items?.length) return null;
      this.filePath = d.filePath ?? null;
      return this.normalize(d);
    } catch {
      return null;
    }
  }

  private normalize(d: any): Doc {
    const base = emptyDoc();
    const doc: Doc = {
      version: 1,
      title: d.title ?? 'Untitled Graph',
      items: Array.isArray(d.items) ? d.items : base.items,
      settings: { ...base.settings, ...(d.settings ?? {}) },
      viewport: sanitizeViewport(d.viewport),
      squareView: d.squareView,
    };
    for (const it of doc.items) {
      if (!it.id) it.id = uid();
      if (it.type === 'expr' && it.slider) it.slider.playing = false;
    }
    resetColors(doc.items.length);
    return doc;
  }

  scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ ...this.doc, squareView: this.view.isSquare(), filePath: this.filePath }));
      } catch {
        /* quota */
      }
    }, 400);
  }

  private serialize(): string {
    return JSON.stringify({ ...this.doc, viewport: this.view.vp, squareView: this.view.isSquare() }, null, 1);
  }

  loadDoc(d: Doc, path: string | null) {
    this.commitHistory();
    const prev = this.lastSnap;
    this.doc = this.normalize(d);
    this.filePath = path;
    this.selectedId = null;
    this.applyTheme();
    this.view.setViewport(this.doc.viewport, this.doc.squareView !== false);
    this.rebuild(true);
    this.past.push(prev);
    this.future = [];
    this.lastSnap = this.snapshot();
    this.savedSnap = path ? this.lastSnap : '';
    this.updateUndoButtons();
    this.updateTitle();
    this.startAnimationIfNeeded();
  }

  newGraph() {
    this.loadDoc(emptyDoc(), null);
    this.home(); // also stores the view, so autosave restores this one
    this.list.focusItem(this.doc.items[0].id);
  }

  async open() {
    if (this.native) {
      const r = await this.native.openFile();
      if (!r) return;
      this.openContent(r.content, r.path);
    } else {
      const inp = document.getElementById('file-input') as HTMLInputElement;
      inp.onchange = async () => {
        const f = inp.files?.[0];
        if (f) this.openContent(await f.text(), null);
        inp.value = '';
      };
      inp.click();
    }
  }

  private openContent(text: string, path: string | null) {
    try {
      const d = JSON.parse(text);
      if (!Array.isArray(d.items)) throw new Error('bad');
      if (path && (!d.title || d.title === 'Untitled Graph')) d.title = baseName(path).replace(/\.(plotline|json)$/i, '');
      this.loadDoc(d, path);
      toast('Graph opened');
    } catch {
      toast("Couldn't open that file");
    }
  }

  async save(saveAs = false) {
    const content = this.serialize();
    if (this.native) {
      const p = await this.native.saveFile(this.filePath, content, saveAs);
      if (!p) return;
      this.filePath = p;
      this.savedSnap = this.snapshot();
      this.updateTitle();
      toast('Saved');
    } else {
      const blob = new Blob([content], { type: 'application/json' });
      const a = h('a', { href: URL.createObjectURL(blob), download: `${(this.doc.title || 'graph').replace(/[^\w\- ]+/g, '')}.plotline` });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      this.savedSnap = this.snapshot();
      this.updateTitle();
    }
  }

  async exportPng() {
    const url = this.view.exportPng(2);
    if (this.native) {
      const p = await this.native.savePng(url);
      if (p) toast('Image exported');
    } else {
      const a = h('a', { href: url, download: `${(this.doc.title || 'graph').replace(/[^\w\- ]+/g, '')}.png` });
      a.click();
    }
  }

  private updateTitle() {
    const el = document.getElementById('doc-title')!;
    if (document.activeElement !== el) el.textContent = this.doc.title || 'Untitled Graph';
    const dirty = this.snapshot() !== this.savedSnap;
    const t = `${dirty ? '• ' : ''}${this.doc.title || 'Untitled Graph'} — Plotline`;
    document.title = t;
    this.native?.setTitle(t);
  }

  // ---------- chrome ----------
  applyTheme() {
    document.documentElement.classList.toggle('dark', this.doc.settings.theme === 'dark');
    if (window.mathVirtualKeyboard) (window.mathVirtualKeyboard as any).container = document.body;
  }

  setSettings(p: Partial<Settings>) {
    Object.assign(this.doc.settings, p);
    if ('theme' in p) this.applyTheme();
    if ('degrees' in p) this.rebuild();
    else {
      this.view.settings = this.doc.settings;
      this.view.invalidate();
    }
    this.scheduleSave();
    this.commitHistory();
  }

  home() {
    this.view.setViewport(this.view.defaultViewport());
    this.doc.viewport = this.view.vp;
    this.scheduleSave();
  }

  togglePanel() {
    const p = document.getElementById('panel')!;
    p.classList.toggle('collapsed');
    (document.getElementById('btn-show-panel') as HTMLElement).hidden = !p.classList.contains('collapsed');
  }

  toggleKeypad() {
    const kb = window.mathVirtualKeyboard;
    if (!kb) return;
    const btn = document.getElementById('btn-keypad')!;
    if (kb.visible) {
      kb.hide();
      btn.classList.remove('on');
    } else {
      // ensure a math field has focus
      const focused = document.activeElement?.tagName === 'MATH-FIELD';
      if (!focused) {
        const target = this.selectedId ?? this.doc.items.find((i) => i.type === 'expr')?.id;
        if (target) this.list.focusItem(target);
      }
      kb.show({ animate: true });
      btn.classList.add('on');
    }
  }

  private command(cmd: string) {
    switch (cmd) {
      case 'new':
        return this.newGraph();
      case 'open':
        return this.open();
      case 'save':
        return this.save(false);
      case 'saveAs':
        return this.save(true);
      case 'exportPng':
        return this.exportPng();
      case 'undo':
        return this.undo();
      case 'redo':
        return this.redo();
      case 'zoomIn':
        return this.view.zoomCenter(1 / 1.5);
      case 'zoomOut':
        return this.view.zoomCenter(1.5);
      case 'home':
        return this.home();
      case 'togglePanel':
        return this.togglePanel();
      case 'toggleKeypad':
        return this.toggleKeypad();
      case 'toggleTheme':
        return this.setSettings({ theme: this.doc.settings.theme === 'dark' ? 'light' : 'dark' });
      case 'help':
        return openHelp();
      case 'examples':
        return openExamples((i) => this.loadDoc(EXAMPLES[i].make(), null));
    }
  }

  private bindChrome() {
    // shortcut hints read ⌘/⇧ on macOS
    if (isMac()) for (const el of document.querySelectorAll<HTMLElement>('#app [title]')) el.title = shortcutLabel(el.title, true);
    const $ = (id: string) => document.getElementById(id)!;
    $('btn-new').onclick = () => this.command('new');
    $('btn-open').onclick = () => this.command('open');
    $('btn-save').onclick = () => this.command('save');
    $('btn-export').onclick = () => this.command('exportPng');
    $('btn-help').onclick = () => this.command('help');
    $('btn-examples').onclick = () => this.command('examples');
    $('btn-undo').onclick = () => this.undo();
    $('btn-redo').onclick = () => this.redo();
    $('btn-zoom-in').onclick = () => this.view.zoomCenter(1 / 1.5);
    $('btn-zoom-out').onclick = () => this.view.zoomCenter(1.5);
    $('btn-home').onclick = () => this.home();
    $('btn-collapse').onclick = () => this.togglePanel();
    $('btn-show-panel').onclick = () => this.togglePanel();
    $('btn-keypad').onclick = () => this.toggleKeypad();
    $('btn-add').onclick = (e) => {
      openPopover(
        e.currentTarget as HTMLElement,
        menu([
          { label: 'Expression', icon: ICONS.expr, action: () => this.newExprAfter(this.selectedId ?? this.doc.items[this.doc.items.length - 1]?.id ?? null) },
          { label: 'Table', icon: ICONS.table, action: () => this.addTable() },
          { label: 'Note', icon: ICONS.note, action: () => this.addNote() },
        ]),
        'below',
      );
    };
    $('btn-settings').onclick = (e) =>
      openSettingsPopover(e.currentTarget as HTMLElement, this.doc.settings, this.view.vp, {
        change: (p) => this.setSettings(p),
        viewport: (vp: Viewport) => {
          this.view.setViewport(vp);
          this.doc.viewport = vp;
          this.scheduleSave();
        },
        evalConst: (s, f) => this.evalConst(s, f),
      }, this.native ? {
        checked: loadPrefs(localStorage).checkUpdates,
        change: (on) => savePrefs(localStorage, { ...loadPrefs(localStorage), checkUpdates: on }),
      } : undefined);
    // title editing
    const title = $('doc-title');
    title.contentEditable = 'true';
    title.spellcheck = false;
    title.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        title.blur();
      }
    });
    title.addEventListener('blur', () => {
      this.doc.title = title.textContent?.trim() || 'Untitled Graph';
      this.commitHistory();
      this.updateTitle();
    });

    // panel resize
    const res = $('panel-resizer');
    res.addEventListener('pointerdown', (e) => {
      res.setPointerCapture(e.pointerId);
      const move = (ev: PointerEvent) => {
        const w = Math.max(260, Math.min(window.innerWidth * 0.7, ev.clientX));
        document.documentElement.style.setProperty('--panel-w', w + 'px');
      };
      const up = () => {
        res.removeEventListener('pointermove', move);
        res.removeEventListener('pointerup', up);
      };
      res.addEventListener('pointermove', move);
      res.addEventListener('pointerup', up);
    });

    // keyboard shortcuts (in Electron the menu handles most accelerators)
    window.addEventListener('paste', (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.closest('input, textarea, math-field, [contenteditable="true"]') || e.defaultPrevented)) return;
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (text && this.pasteData(text, null)) e.preventDefault();
    });
    window.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'F1') {
        e.preventDefault();
        return this.command('help');
      }
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        return this.undo();
      }
      if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault();
        return this.redo();
      }
      if (this.native) return;
      const map: Record<string, string> = { n: 'new', o: 'open', s: e.shiftKey ? 'saveAs' : 'save', e: 'exportPng', b: 'togglePanel', k: 'toggleKeypad', '0': 'home', '=': 'zoomIn', '-': 'zoomOut' };
      if (map[k]) {
        e.preventDefault();
        this.command(map[k]);
      }
    });
    this.native?.onMenu((cmd) => this.command(cmd));
    this.native?.onOpenFile?.((f) => {
      if (f.error || f.content === undefined) toast(`Couldn't open ${baseName(f.path)}`);
      else this.openContent(f.content, f.path);
    });
    window.addEventListener('beforeunload', () => {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ ...this.doc, viewport: this.view.vp, squareView: this.view.isSquare(), filePath: this.filePath }));
    });
    this.updateUndoButtons();
    // virtual keyboard state
    window.mathVirtualKeyboard?.addEventListener('geometrychange', () => {
      $('btn-keypad').classList.toggle('on', !!window.mathVirtualKeyboard?.visible);
    });
  }
}
