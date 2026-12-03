// Expression list (left panel)
import type { MathfieldElement } from 'mathlive';
import type { ItemOutput } from '../engine';
import { formatNumber, formatShort } from '../math/format';
import { displayName } from '../math/names';
import { REG_MODELS } from '../math/regmodels';
import { createMathField, setFieldValue } from '../mathfield';
import { defaultSlider, snapValue, tToValue, valueToT } from '../slider';
import type { ExprItem, Item, NoteItem, SliderCfg, TableItem } from '../types';
import { shouldWriteCell } from './cells';
import { h, ICONS, svg } from './dom';

export interface AppApi {
  items(): Item[];
  output(id: string): ItemOutput | undefined;
  selectedId: string | null;
  setLatex(id: string, latex: string): void;
  patchItem(id: string, patch: Record<string, unknown>, rebuild?: boolean): void;
  select(id: string | null, fromGraph?: boolean): void;
  newExprAfter(id: string | null, latex?: string): void;
  removeItem(id: string, focusPrev?: boolean): void;
  moveItem(id: string, toIndex: number): void;
  addSliders(names: string[], afterId: string): void;
  setSlider(id: string, value: number, commit: boolean): void;
  toggleHidden(id: string, colId?: string): void;
  openStyle(id: string, anchor: HTMLElement, colId?: string): void;
  setCell(id: string, colId: string, row: number, text: string): void;
  setColumnLatex(id: string, colId: string, latex: string): void;
  addColumn(id: string): void;
  evalConst(latex: string, fallback: number): number;
  undo(): void;
  redo(): void;
  commitHistory(): void;
  togglePlay(id: string): void;
  flush(): void;
  pasteData(text: string, targetId: string | null): boolean;
  pasteIntoTable(id: string, colId: string, row: number, text: string): boolean;
  openRegressionMenu(tableId: string, anchor: HTMLElement, colId?: string): void;
  setRegressionModel(id: string, kind: string): void;
}

const isMod = (e: KeyboardEvent) => e.ctrlKey || e.metaKey;

function handleUndoKeys(e: KeyboardEvent, app: AppApi): boolean {
  if (!isMod(e)) return false;
  const k = e.key.toLowerCase();
  if (k === 'z' && !e.shiftKey) {
    e.preventDefault();
    e.stopPropagation();
    app.undo();
    return true;
  }
  if ((k === 'z' && e.shiftKey) || k === 'y') {
    e.preventDefault();
    e.stopPropagation();
    app.redo();
    return true;
  }
  return false;
}

abstract class Row {
  el!: HTMLElement;
  gutter!: HTMLElement;
  idxEl!: HTMLElement;
  constructor(
    public id: string,
    public app: AppApi,
    public list: ExpressionList,
  ) {}
  abstract update(item: Item, out: ItemOutput | undefined): void;
  abstract focus(where?: 'start' | 'end'): void;
  setIndex(i: number) {
    this.idxEl.textContent = String(i + 1);
  }
  makeShell(cls: string): HTMLElement {
    this.idxEl = h('span', { class: 'idx' });
    this.gutter = h('div', { class: 'gutter' }, this.idxEl);
    const del = h('button', { class: 'del', title: 'Delete', onclick: () => this.app.removeItem(this.id) }, svg(ICONS.close, 15));
    this.el = h('div', { class: `item ${cls}`, 'data-id': this.id }, this.gutter, del);
    this.list.bindDrag(this);
    return this.el;
  }
}

class ExprRow extends Row {
  mf: MathfieldElement;
  swatch: HTMLButtonElement;
  warn: HTMLElement;
  extra: HTMLElement;
  body: HTMLElement;
  lastInput = 0;
  errTimer = 0;
  // persistent sections
  sliderEl?: HTMLElement;
  sliderRange?: HTMLInputElement;
  sliderMin?: HTMLInputElement;
  sliderMax?: HTMLInputElement;
  sliderPlay?: HTMLButtonElement;
  sliderOpts?: HTMLElement;
  domainEl?: HTMLElement;
  domainMin?: HTMLInputElement;
  domainMax?: HTMLInputElement;
  domainVar?: HTMLElement;
  sliderDragging = false;
  item!: ExprItem;
  // fixed slots: nodes inside are created once and never moved (moving a node under the
  // pointer cancels drags and swallows clicks)
  sliderSlot = h('div', { class: 'slot' });
  domainSlot = h('div', { class: 'slot' });
  dynSlot = h('div', { class: 'slot' });
  dynKey = '';
  playState: boolean | null = null;

  constructor(id: string, app: AppApi, list: ExpressionList, item: ExprItem) {
    super(id, app, list);
    this.item = item;
    this.makeShell('expr');
    this.swatch = h('button', { class: 'swatch', title: 'Click to show/hide · Right-click for style' });
    this.warn = h('div', { class: 'warn', hidden: true }, svg(ICONS.warn, 20));
    this.gutter.append(this.swatch, this.warn);
    this.mf = createMathField(item.latex);
    this.extra = h('div', { class: 'extra' }, this.sliderSlot, this.domainSlot, this.dynSlot);
    this.body = h('div', { class: 'item-body' }, this.mf, this.extra);
    this.el.insertBefore(this.body, this.el.lastChild);

    this.swatch.addEventListener('click', () => this.app.toggleHidden(this.id));
    this.swatch.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.app.openStyle(this.id, this.swatch);
    });
    let lp = 0;
    this.swatch.addEventListener('pointerdown', () => {
      lp = window.setTimeout(() => {
        lp = -1;
        this.app.openStyle(this.id, this.swatch);
      }, 480);
    });
    const cancelLp = (e: Event) => {
      if (lp > 0) clearTimeout(lp);
      if (lp === -1 && e.type === 'click') {
        e.stopImmediatePropagation();
        e.preventDefault();
      }
      lp = 0;
    };
    this.swatch.addEventListener('pointerup', () => lp > 0 && clearTimeout(lp));
    this.swatch.addEventListener('pointerleave', () => lp > 0 && clearTimeout(lp));
    this.swatch.addEventListener('click', cancelLp, true);

    // MathLive dispatches 'input' before its value settles; read it on the next tick
    const sync = () => setTimeout(() => this.app.setLatex(this.id, this.mf.value), 0);
    this.mf.addEventListener('input', () => {
      this.lastInput = performance.now();
      sync();
    });
    this.mf.addEventListener('focusin', () => this.app.select(this.id));
    // pasting spreadsheet/CSV data into an expression line creates a table
    this.mf.addEventListener(
      'paste',
      (e: ClipboardEvent) => {
        const text = e.clipboardData?.getData('text/plain') ?? '';
        if (text && this.app.pasteData(text, this.id)) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      { capture: true },
    );
    this.mf.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (handleUndoKeys(e, this.app)) return;
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          e.stopPropagation();
          this.app.newExprAfter(this.id);
        } else if (e.key === 'Backspace' && this.mf.value === '') {
          e.preventDefault();
          e.stopPropagation();
          if (this.app.items().length > 1) this.app.removeItem(this.id, true);
        } else if (e.key === 'Escape') {
          this.mf.blur();
          this.app.select(null);
        }
      },
      { capture: true },
    );
    this.mf.addEventListener('move-out', (e: Event) => {
      const dir = (e as CustomEvent).detail?.direction;
      if (dir === 'upward' || dir === 'backward') {
        if (dir === 'upward') {
          e.preventDefault();
          this.list.focusSibling(this.id, -1);
        }
      } else if (dir === 'downward') {
        e.preventDefault();
        this.list.focusSibling(this.id, 1);
      }
    });
  }

  focus(where: 'start' | 'end' = 'end') {
    this.mf.focus();
    try {
      this.mf.position = where === 'start' ? 0 : this.mf.lastOffset;
    } catch {
      /* ignore */
    }
  }

  update(item: Item, out: ItemOutput | undefined) {
    const it = item as ExprItem;
    this.item = it;
    if (document.activeElement !== this.mf || this.mf.value !== it.latex) {
      if (this.mf.value !== it.latex && (document.activeElement !== this.mf || this.list.forceSync)) setFieldValue(this.mf, it.latex);
    }
    this.swatch.style.setProperty('--c', it.color);
    const hasGraph = !!out && !out.error && (it.latex.trim() !== '') && !out.value && !out.slider && !(out.regression && !out.regression.params.length);
    const empty = !it.latex.trim();
    const showWarn = !!out?.error && !empty;
    this.warn.hidden = !showWarn;
    this.warn.title = out?.error ?? '';
    this.swatch.hidden = showWarn;
    this.swatch.classList.toggle('off', it.hidden);
    this.swatch.classList.toggle('none', empty || (!hasGraph && !out?.isPointDef && !out?.regression));
    this.renderExtra(it, out);
  }

  renderExtra(it: ExprItem, out: ItemOutput | undefined) {
    // slider
    if (out?.slider && !out.error) this.ensureSlider(it, out.slider.value);
    else if (this.sliderEl) {
      this.sliderSlot.replaceChildren();
      this.sliderEl = undefined;
      this.sliderOpts = undefined;
      this.playState = null;
    }
    // domain (t / θ range)
    if (out?.domainVar && !out.error) this.ensureDomain(it, out.domainVar);
    else if (this.domainEl) {
      this.domainSlot.replaceChildren();
      this.domainEl = undefined;
    }
    this.renderDynamic(it, out);
    this.extra.hidden = !(this.sliderSlot.firstChild || this.domainSlot.firstChild || this.dynSlot.firstChild);
  }

  /** the expression is still exactly what the regression menu generated */
  modelAttached(it: ExprItem): boolean {
    return !!it.regModel && it.regModel.latex === it.latex;
  }

  /** Errors, "add slider" chips, values and regression results: rebuilt only when they change */
  renderDynamic(it: ExprItem, out: ItemOutput | undefined) {
    const hasErr = !!out?.error && !!it.latex.trim();
    let showErr = hasErr;
    if (hasErr && performance.now() - this.lastInput < 900 && document.activeElement === this.mf) {
      // don't flash errors while the user is mid-typing
      showErr = false;
      clearTimeout(this.errTimer);
      this.errTimer = window.setTimeout(() => this.update(this.item, this.app.output(this.id)), 950);
    }
    const key = JSON.stringify([
      showErr ? out!.error : null,
      hasErr ? out!.missing ?? null : null,
      !out?.error ? out?.value ?? null : null,
      !out?.error && out?.regression ? out.regression : null,
      this.modelAttached(it) ? it.regModel!.kind : null,
    ]);
    if (key === this.dynKey) return;
    this.dynKey = key;
    const frag: Node[] = [];
    // one-click regressions: switch model type in place
    if (this.modelAttached(it)) {
      const sel = h('select', { class: 'model-select', title: 'Regression model' }, ...REG_MODELS.map((m) => h('option', { value: m.kind, selected: m.kind === it.regModel!.kind }, `${m.label}   ${m.formula}`)));
      sel.addEventListener('change', () => this.app.setRegressionModel(this.id, sel.value));
      frag.push(h('label', { class: 'model-bar' }, 'Model', sel));
    }
    if (hasErr) {
      if (showErr) frag.push(h('div', { class: `errmsg${out!.missing?.length ? '' : ' err'}` }, out!.error!));
      if (out!.missing?.length) {
        const missing = out!.missing;
        const chips = h('div', { class: 'chips' }, 'add slider:');
        for (const n of missing) chips.append(h('button', { class: 'chip', onclick: () => this.app.addSliders([n], this.id) }, displayName(n)));
        if (missing.length > 1) chips.append(h('button', { class: 'chip all', onclick: () => this.app.addSliders(missing, this.id) }, 'all'));
        frag.push(chips);
      }
    }
    if (out?.value !== undefined && !out.error) frag.push(h('div', { class: 'result', title: out.value }, '= ' + out.value));
    if (out?.regression && !out.error) {
      const r = out.regression;
      const box = h('div', { class: 'reg' }, h('div', { class: 'reg-title' }, `Regression · ${r.n} points`));
      for (const p of r.params) box.append(h('div', { class: 'reg-row' }, h('b', {}, displayName(p.name) + ' ='), h('span', {}, formatNumber(p.value, 8))));
      if (r.r2 !== null) box.append(h('div', { class: 'reg-row' }, h('b', {}, 'R² ='), h('span', {}, formatNumber(r.r2, 6))));
      frag.push(box);
    }
    this.dynSlot.replaceChildren(...frag);
  }

  sliderCfg(v: number): SliderCfg {
    const cfg = this.item.slider;
    if (cfg) return cfg;
    return defaultSlider(v);
  }

  ensureSlider(it: ExprItem, value: number) {
    const cfg = this.sliderCfg(value);
    if (!this.sliderEl) {
      this.sliderPlay = h('button', { class: 'play', title: 'Animate', onclick: () => this.app.togglePlay(this.id) });
      this.sliderMin = h('input', { class: 'bound', title: 'Minimum' });
      this.sliderMax = h('input', { class: 'bound', title: 'Maximum' });
      this.sliderRange = h('input', { type: 'range' });
      const optsBtn = h('button', { class: 'mini-link', title: 'Slider settings' }, svg(ICONS.gear, 14));
      this.sliderEl = h('div', { class: 'slider' }, this.sliderPlay, this.sliderMin, this.sliderRange, this.sliderMax, optsBtn);
      optsBtn.onclick = () => {
        if (this.sliderOpts) {
          this.sliderOpts.remove();
          this.sliderOpts = undefined;
        } else {
          this.buildSliderOpts();
          this.sliderSlot.append(this.sliderOpts!);
        }
      };
      const setBound = (which: 'min' | 'max', inp: HTMLInputElement) => {
        const cur = this.sliderCfg(value);
        const v = this.app.evalConst(inp.value, cur[which]);
        this.app.patchItem(this.id, { slider: { ...cur, [which]: v } }, false);
      };
      this.sliderMin.addEventListener('change', () => setBound('min', this.sliderMin!));
      this.sliderMax.addEventListener('change', () => setBound('max', this.sliderMax!));
      for (const b of [this.sliderMin, this.sliderMax])
        b.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') b.blur();
        });
      // grabbing a playing slider pauses it, like Desmos
      this.sliderRange.addEventListener('pointerdown', () => {
        this.sliderDragging = true;
        if (this.item.slider?.playing) this.app.togglePlay(this.id);
      });
      const release = () => {
        if (!this.sliderDragging) return;
        this.sliderDragging = false;
        this.app.commitHistory();
      };
      this.sliderRange.addEventListener('pointerup', release);
      this.sliderRange.addEventListener('pointercancel', release);
      this.sliderRange.addEventListener('input', () => {
        this.sliderDragging = true;
        // the range input runs 0..1 from the first (left) value to the second (right) value
        const c = this.sliderCfg(value);
        const v = snapValue(c, tToValue(c, parseFloat(this.sliderRange!.value)));
        this.app.setSlider(this.id, v, false);
      });
      this.sliderRange.addEventListener('change', release);
      this.sliderSlot.append(this.sliderEl);
    }
    const r = this.sliderRange!;
    const setAttr = (k: 'min' | 'max' | 'step', v: string) => {
      if (r[k] !== v) r[k] = v;
    };
    const span = Math.abs(cfg.max - cfg.min);
    setAttr('min', '0');
    setAttr('max', '1');
    setAttr('step', cfg.step > 0 && span > 0 ? String(cfg.step / span) : 'any');
    const t = Math.min(1, Math.max(0, valueToT(cfg, value)));
    if (!this.sliderDragging && r.value !== String(t)) r.value = String(t);
    r.style.setProperty('--pct', t * 100 + '%');
    r.style.setProperty('--c', it.color);
    if (document.activeElement !== this.sliderMin) this.sliderMin!.value = formatShort(cfg.min);
    if (document.activeElement !== this.sliderMax) this.sliderMax!.value = formatShort(cfg.max);
    const playing = !!it.slider?.playing;
    if (playing !== this.playState) {
      this.playState = playing;
      this.sliderPlay!.classList.toggle('on', playing);
      this.sliderPlay!.title = playing ? 'Pause' : 'Animate';
      this.sliderPlay!.replaceChildren(svg(playing ? ICONS.pause : ICONS.play, 12));
    }
  }

  buildSliderOpts() {
    const cfg = this.sliderCfg(0);
    const step = h('input', { value: cfg.step ? String(cfg.step) : '', placeholder: 'any' });
    step.addEventListener('change', () => {
      const v = step.value.trim() ? this.app.evalConst(step.value, 0) : 0;
      this.app.patchItem(this.id, { slider: { ...this.sliderCfg(0), step: Math.abs(v) } }, false);
    });
    const speed = h('select', {}, ...[0.1, 0.25, 0.5, 1, 1.5, 2, 4, 8].map((s) => h('option', { value: String(s), selected: s === cfg.speed }, `${s}×`)));
    speed.addEventListener('change', () => this.app.patchItem(this.id, { slider: { ...this.sliderCfg(0), speed: parseFloat(speed.value) } }, false));
    const mode = h(
      'select',
      {},
      ...(['loop', 'bounce', 'once'] as const).map((m) => h('option', { value: m, selected: m === cfg.mode }, m === 'loop' ? 'Loop ⟳' : m === 'bounce' ? 'Back & forth ⇄' : 'Once →')),
    );
    mode.addEventListener('change', () => this.app.patchItem(this.id, { slider: { ...this.sliderCfg(0), mode: mode.value } }, false));
    this.sliderOpts = h('div', { class: 'slider-opts' }, h('label', {}, 'Step', step), h('label', {}, 'Speed', speed), h('label', {}, mode));
  }

  ensureDomain(it: ExprItem, v: 't' | 'theta') {
    const defMax = v === 't' ? '1' : '12π';
    if (!this.domainEl || this.domainEl.dataset.v !== v) {
      this.domainMin = h('input', { placeholder: '0', title: 'Minimum' });
      this.domainMax = h('input', { placeholder: defMax, title: 'Maximum' });
      const change = () =>
        this.app.patchItem(this.id, { domainMin: toLatexish(this.domainMin!.value), domainMax: toLatexish(this.domainMax!.value) }, true);
      this.domainMin.addEventListener('change', change);
      this.domainMax.addEventListener('change', change);
      this.domainEl = h('div', { class: 'domain', 'data-v': v }, this.domainMin, '≤', h('i', {}, v === 't' ? 't' : 'θ'), '≤', this.domainMax);
      this.domainSlot.replaceChildren(this.domainEl);
    }
    if (document.activeElement !== this.domainMin) this.domainMin!.value = fromLatexish(it.domainMin ?? '');
    if (document.activeElement !== this.domainMax) this.domainMax!.value = fromLatexish(it.domainMax ?? '');
  }
}

/** Domain/bounds inputs accept plain text like 2pi; convert to something the parser reads */
function toLatexish(s: string): string {
  return s.replace(/π/g, '\\pi ').replace(/θ/g, '\\theta ').trim();
}
function fromLatexish(s: string): string {
  return s.replace(/\\pi\s?/g, 'π').replace(/\\theta\s?/g, 'θ');
}

class NoteRow extends Row {
  ta: HTMLTextAreaElement;
  constructor(id: string, app: AppApi, list: ExpressionList, item: NoteItem) {
    super(id, app, list);
    this.makeShell('note-item');
    this.gutter.append(h('div', { class: 'note-icon' }, svg(ICONS.note, 18)));
    this.ta = h('textarea', { class: 'note', placeholder: 'Note', rows: 1 });
    this.ta.value = item.text;
    this.el.insertBefore(h('div', { class: 'item-body' }, this.ta), this.el.lastChild);
    this.ta.addEventListener('input', () => {
      this.autosize();
      this.app.patchItem(this.id, { text: this.ta.value }, false);
    });
    this.ta.addEventListener('focus', () => this.app.select(this.id));
    this.ta.addEventListener('keydown', (e) => {
      if (handleUndoKeys(e, this.app)) return;
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.app.newExprAfter(this.id);
      } else if (e.key === 'Backspace' && this.ta.value === '') {
        e.preventDefault();
        this.app.removeItem(this.id, true);
      } else if (e.key === 'ArrowUp' && this.ta.selectionStart === 0) {
        e.preventDefault();
        this.list.focusSibling(this.id, -1);
      } else if (e.key === 'ArrowDown' && this.ta.selectionEnd === this.ta.value.length) {
        e.preventDefault();
        this.list.focusSibling(this.id, 1);
      }
    });
    requestAnimationFrame(() => this.autosize());
  }
  autosize() {
    this.ta.style.height = 'auto';
    this.ta.style.height = this.ta.scrollHeight + 'px';
  }
  focus(where: 'start' | 'end' = 'end') {
    this.ta.focus();
    const p = where === 'start' ? 0 : this.ta.value.length;
    this.ta.setSelectionRange(p, p);
  }
  update(item: Item) {
    const it = item as NoteItem;
    if (document.activeElement !== this.ta && this.ta.value !== it.text) {
      this.ta.value = it.text;
      this.autosize();
    }
  }
}

class TableRow extends Row {
  wrap: HTMLElement;
  grid: HTMLElement;
  headerFields = new Map<string, MathfieldElement>();
  cells = new Map<string, HTMLInputElement[]>();
  swatches = new Map<string, HTMLButtonElement>();
  shape = '';
  /** what each column's cells currently display */
  shown = new Map<string, { computed: boolean; text: string[]; nums: (number | undefined)[] }>();
  constructor(id: string, app: AppApi, list: ExpressionList) {
    super(id, app, list);
    this.makeShell('table-item');
    this.gutter.append(h('div', { class: 'note-icon' }, svg(ICONS.table, 18)));
    this.grid = h('div', { class: 'tbl' });
    const actions = h(
      'div',
      { class: 'tbl-actions' },
      h('button', { onclick: () => this.app.addColumn(this.id) }, '+ Column'),
      h(
        'button',
        { class: 'reg-btn', title: 'Fit a regression to this table', onclick: (e: MouseEvent) => this.app.openRegressionMenu(this.id, e.currentTarget as HTMLElement) },
        svg('<circle cx="5" cy="17" r="1.8" fill="currentColor"/><circle cx="10" cy="12" r="1.8" fill="currentColor"/><circle cx="15" cy="13" r="1.8" fill="currentColor"/><circle cx="19" cy="6" r="1.8" fill="currentColor"/><path d="M3 19 21 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>', 15),
        'Regression',
      ),
    );
    // actions sit above the grid so they're reachable without scrolling past long tables
    this.wrap = h('div', { class: 'tbl-wrap' }, actions, this.grid);
    this.el.insertBefore(h('div', { class: 'item-body' }, this.wrap), this.el.lastChild);
    this.el.addEventListener('focusin', () => this.app.select(this.id));
  }
  focus() {
    const first = this.cells.values().next().value as HTMLInputElement[] | undefined;
    first?.[0]?.focus();
  }
  update(item: Item, out: ItemOutput | undefined) {
    const t = item as TableItem;
    const nrows = Math.max(...t.columns.map((c) => c.values.length), ...t.columns.map((c) => (out?.cols?.[c.id]?.computed ? out.cols[c.id].values.length : 0)), 0) + 1;
    const shape = t.columns.map((c) => c.id).join(',') + '|' + nrows;
    if (shape !== this.shape) this.rebuild(t, nrows);
    this.shape = shape;
    t.columns.forEach((c) => {
      const mf = this.headerFields.get(c.id)!;
      if (mf.value !== c.latex && document.activeElement !== mf) setFieldValue(mf, c.latex);
      const co = out?.cols?.[c.id];
      const sw = this.swatches.get(c.id);
      if (sw) {
        sw.style.setProperty('--c', c.color);
        sw.classList.toggle('off', c.hidden);
        sw.classList.toggle('err', !!co?.error);
        sw.title = co?.error ?? 'Click to show/hide points · Right-click for style';
      }
      const cells = this.cells.get(c.id)!;
      // only touch cells whose text changed (big pasted tables have thousands of inputs)
      const computed = !!co?.computed;
      let shown = this.shown.get(c.id);
      if (!shown || shown.computed !== computed) {
        shown = { computed, text: [], nums: [] };
        this.shown.set(c.id, shown);
        for (const inp of cells) {
          inp.readOnly = computed;
          inp.classList.toggle('computed', computed);
        }
      }
      const active = document.activeElement;
      for (let r = 0; r < cells.length; r++) {
        const inp = cells[r];
        if (computed) {
          const v = co!.values[r];
          if (shown.nums[r] === v && shown.text[r] !== undefined) continue;
          shown.nums[r] = v;
          shown.text[r] = v === undefined ? '' : formatNumber(v, 6);
        } else {
          const text = c.values[r] ?? '';
          if (!shouldWriteCell(shown.text[r], text, inp === active)) continue;
          shown.text[r] = text;
        }
        inp.value = shown.text[r];
      }
    });
  }
  rebuild(t: TableItem, nrows: number) {
    const focused = this.el.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    let refocus: { col: string; row: number; head: boolean } | null = null;
    for (const [cid, cells] of this.cells) {
      const r = cells.indexOf(focused as HTMLInputElement);
      if (r >= 0) refocus = { col: cid, row: r, head: false };
    }
    for (const [cid, mf] of this.headerFields) if (mf === focused) refocus = { col: cid, row: 0, head: true };
    const oldFields = this.headerFields;
    this.shown.clear();
    this.grid.replaceChildren();
    this.headerFields = new Map();
    this.cells = new Map();
    this.swatches = new Map();
    this.grid.style.gridTemplateColumns = `repeat(${t.columns.length}, minmax(92px, auto))`;
    t.columns.forEach((c, k) => {
      let mf = oldFields.get(c.id);
      if (!mf) {
        mf = createMathField(c.latex);
        const field = mf;
        field.addEventListener('input', () => setTimeout(() => this.app.setColumnLatex(this.id, c.id, field.value), 0));
        field.addEventListener('keydown', (e: KeyboardEvent) => {
          if (handleUndoKeys(e, this.app)) return;
          if (e.key === 'Enter' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            this.cells.get(c.id)?.[0]?.focus();
          }
        }, { capture: true });
      }
      this.headerFields.set(c.id, mf);
      const head = h('div', { class: 'thead' });
      if (k > 0) {
        const sw = h('button', { class: 'tswatch' });
        sw.addEventListener('click', () => this.app.toggleHidden(this.id, c.id));
        sw.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          this.app.openStyle(this.id, sw, c.id);
        });
        this.swatches.set(c.id, sw);
        head.append(sw);
      }
      head.append(mf);
      const col = h('div', { class: 'tcol' }, head);
      const cells: HTMLInputElement[] = [];
      for (let r = 0; r < nrows; r++) {
        const inp = h('input', { class: 'cell', spellcheck: false });
        inp.addEventListener('input', () => this.app.setCell(this.id, c.id, r, inp.value));
        inp.addEventListener('paste', (e) => {
          const text = e.clipboardData?.getData('text/plain') ?? '';
          if (text && this.app.pasteIntoTable(this.id, c.id, r, text)) e.preventDefault();
        });
        inp.addEventListener('keydown', (e) => {
          if (handleUndoKeys(e, this.app)) return;
          const move = (dr: number, dc: number) => {
            e.preventDefault();
            const cols = [...this.cells.keys()];
            const ci = cols.indexOf(c.id) + dc;
            if (ci < 0 || ci >= cols.length) return;
            const rr = r + dr;
            const cur = this.cells.get(cols[ci]);
            if (cur && rr >= cur.length) this.app.flush();
            const target = this.cells.get(cols[ci]);
            if (rr < 0) {
              this.headerFields.get(cols[ci])?.focus();
              return;
            }
            target?.[Math.min(rr, target.length - 1)]?.focus();
          };
          if (e.key === 'Enter' || e.key === 'ArrowDown') move(1, 0);
          else if (e.key === 'ArrowUp') move(-1, 0);
          else if (e.key === 'ArrowRight' && inp.selectionStart === inp.value.length) move(0, 1);
          else if (e.key === 'ArrowLeft' && inp.selectionStart === 0) move(0, -1);
        });
        cells.push(inp);
        col.append(inp);
      }
      this.cells.set(c.id, cells);
      this.grid.append(col);
    });
    if (refocus) {
      if (refocus.head) this.headerFields.get(refocus.col)?.focus();
      else {
        const target = this.cells.get(refocus.col)?.[refocus.row];
        if (target) {
          target.focus();
          const len = target.value.length;
          target.setSelectionRange(len, len);
        }
      }
    }
  }
}

export class ExpressionList {
  el: HTMLElement;
  rows = new Map<string, Row>();
  addRow: HTMLElement;
  forceSync = false;
  private drag: { row: Row; startY: number; active: boolean; target: number } | null = null;

  constructor(
    el: HTMLElement,
    public app: AppApi,
  ) {
    this.el = el;
    this.addRow = h(
      'div',
      { class: 'add-row', title: 'Click to add an expression' },
      h('div', { class: 'gutter' }),
      h('div', { class: 'item-body' }),
    );
    this.addRow.addEventListener('click', () => {
      const items = this.app.items();
      this.app.newExprAfter(items.length ? items[items.length - 1].id : null);
    });
  }

  /** Reconcile DOM with item list */
  render(force = false) {
    this.forceSync = force;
    const items = this.app.items();
    const seen = new Set<string>();
    let prev: Element | null = null;
    items.forEach((it, i) => {
      seen.add(it.id);
      let row = this.rows.get(it.id);
      const kindOk = row && ((it.type === 'expr' && row instanceof ExprRow) || (it.type === 'table' && row instanceof TableRow) || (it.type === 'note' && row instanceof NoteRow));
      if (!row || !kindOk) {
        row?.el.remove();
        row = it.type === 'expr' ? new ExprRow(it.id, this.app, this, it) : it.type === 'table' ? new TableRow(it.id, this.app, this) : new NoteRow(it.id, this.app, this, it as NoteItem);
        this.rows.set(it.id, row);
      }
      const expectedPrev = prev;
      const actualPrev = row.el.previousElementSibling;
      if (!row.el.isConnected || actualPrev !== expectedPrev) {
        if (expectedPrev) expectedPrev.after(row.el);
        else this.el.prepend(row.el);
      }
      row.setIndex(i);
      row.update(it, this.app.output(it.id));
      row.el.classList.toggle('selected', this.app.selectedId === it.id);
      prev = row.el;
    });
    for (const [id, row] of this.rows) {
      if (!seen.has(id)) {
        row.el.remove();
        this.rows.delete(id);
      }
    }
    if (this.addRow.parentElement !== this.el || this.el.lastElementChild !== this.addRow) this.el.append(this.addRow);
    this.forceSync = false;
  }

  /** Update outputs only (values, sliders) */
  updateOutputs() {
    const items = this.app.items();
    for (const it of items) {
      const row = this.rows.get(it.id);
      if (row) row.update(it, this.app.output(it.id));
    }
  }

  /** Show a value the app wrote (slider, animation) in an expression's field, unless the user is typing in it */
  syncField(id: string, latex: string) {
    const row = this.rows.get(id);
    if (!(row instanceof ExprRow) || row.mf.value === latex) return;
    if (document.activeElement === row.mf && performance.now() - row.lastInput < 2000) return;
    row.mf.setValue(latex, { silenceNotifications: true });
  }

  updateRow(id: string) {
    const it = this.app.items().find((i) => i.id === id);
    const row = this.rows.get(id);
    if (it && row) row.update(it, this.app.output(id));
  }

  setSelected(id: string | null) {
    for (const [rid, row] of this.rows) row.el.classList.toggle('selected', rid === id);
  }

  focusItem(id: string, where: 'start' | 'end' = 'end') {
    const row = this.rows.get(id);
    if (!row) return;
    row.focus(where);
    row.el.scrollIntoView({ block: 'nearest' });
  }

  scrollTo(id: string) {
    this.rows.get(id)?.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  focusSibling(id: string, dir: 1 | -1) {
    const items = this.app.items();
    const i = items.findIndex((it) => it.id === id);
    const j = i + dir;
    if (j < 0) return;
    if (j >= items.length) {
      // moving down past the last item creates a new one only if current isn't empty
      const cur = items[i];
      if (cur.type === 'expr' && !cur.latex.trim()) return;
      this.app.newExprAfter(id);
      return;
    }
    this.focusItem(items[j].id, dir === 1 ? 'start' : 'end');
  }

  bindDrag(row: Row) {
    row.gutter.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      if (e.button !== 0) return;
      this.drag = { row, startY: e.clientY, active: false, target: -1 };
      const move = (ev: PointerEvent) => {
        const d = this.drag;
        if (!d) return;
        if (!d.active && Math.abs(ev.clientY - d.startY) > 5) {
          d.active = true;
          d.row.el.classList.add('dragging');
        }
        if (!d.active) return;
        this.el.querySelectorAll('.drop-before,.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
        const items = this.app.items();
        let target = items.length;
        for (let i = 0; i < items.length; i++) {
          const r = this.rows.get(items[i].id)!.el.getBoundingClientRect();
          if (ev.clientY < r.top + r.height / 2) {
            target = i;
            break;
          }
        }
        d.target = target;
        if (target < items.length) this.rows.get(items[target].id)!.el.classList.add('drop-before');
        else if (items.length) this.rows.get(items[items.length - 1].id)!.el.classList.add('drop-after');
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        const d = this.drag;
        this.drag = null;
        this.el.querySelectorAll('.drop-before,.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
        if (!d) return;
        d.row.el.classList.remove('dragging');
        if (d.active && d.target >= 0) {
          const items = this.app.items();
          const from = items.findIndex((it) => it.id === d.row.id);
          let to = d.target;
          if (to > from) to--;
          if (to !== from) this.app.moveItem(d.row.id, to);
        } else if (!d.active) {
          this.focusItem(d.row.id);
        }
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }
}
