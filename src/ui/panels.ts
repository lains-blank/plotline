// Style popover, settings popover, help & examples modals
import { EXAMPLES } from '../doc';
import { regIconPath, REG_MODELS } from '../math/regmodels';
import { toLatexNumber } from '../math/format';
import { isMac, shortcutLabel } from '../platform';
import { COLORS, Settings, Style, Viewport } from '../types';
import { closePopover, h, openModal, openPopover } from './dom';

export function openStylePopover(
  anchor: HTMLElement,
  style: Style,
  opts: { kind: 'curve' | 'points' | 'region' | 'any'; onChange: (p: Partial<Style>) => void; extra?: HTMLElement[] },
) {
  const content = h('div', { style: 'width:258px' });
  const render = () => {
    content.replaceChildren();
    // colors
    const colors = h('div', { class: 'colors' });
    for (const c of COLORS) {
      colors.append(
        h('button', {
          class: `color-dot${style.color.toLowerCase() === c ? ' on' : ''}`,
          style: `--c:${c}`,
          title: c,
          onclick: () => set({ color: c }),
        }),
      );
    }
    const custom = h('input', { type: 'color', class: 'color-custom', value: style.color, title: 'Custom color' });
    custom.addEventListener('input', () => set({ color: custom.value }));
    colors.append(custom);
    content.append(h('div', { class: 'pop-section' }, h('div', { class: 'pop-title' }, 'Color'), colors));

    const showLines = opts.kind !== 'points';
    const showPoints = opts.kind === 'points' || opts.kind === 'any';
    if (showLines || style.lines) {
      const seg = h('div', { class: 'seg' });
      for (const [k, label] of [
        ['solid', '━━'],
        ['dashed', '╍╍'],
        ['dotted', '┉┉'],
      ] as const) {
        seg.append(h('button', { class: style.lineStyle === k ? 'on' : '', title: k, onclick: () => set({ lineStyle: k }) }, label));
      }
      content.append(
        h(
          'div',
          { class: 'pop-section' },
          h('div', { class: 'pop-title' }, 'Line'),
          seg,
          slider('Thickness', style.lineWidth, 0.5, 10, 0.5, (v) => set({ lineWidth: v }, false)),
          slider('Opacity', style.lineOpacity, 0, 1, 0.05, (v) => set({ lineOpacity: v }, false)),
          opts.kind === 'region' || opts.kind === 'any' ? slider('Fill', style.fillOpacity, 0, 1, 0.05, (v) => set({ fillOpacity: v }, false)) : null,
        ),
      );
    }
    if (showPoints) {
      const seg = h('div', { class: 'seg' });
      for (const [k, label] of [
        ['point', '●'],
        ['open', '○'],
        ['cross', '✕'],
      ] as const) {
        seg.append(h('button', { class: style.pointStyle === k ? 'on' : '', title: k, onclick: () => set({ pointStyle: k }) }, label));
      }
      const lbl = h('input', { type: 'checkbox', checked: style.showLabel });
      lbl.addEventListener('change', () => set({ showLabel: lbl.checked }));
      const lblText = h('input', { class: 'txt', placeholder: 'Custom label (optional)', value: style.label ?? '' });
      lblText.addEventListener('input', () => set({ label: lblText.value }, false));
      const lines = h('input', { type: 'checkbox', checked: !!style.lines });
      lines.addEventListener('change', () => set({ lines: lines.checked }));
      content.append(
        h(
          'div',
          { class: 'pop-section' },
          h('div', { class: 'pop-title' }, 'Points'),
          seg,
          slider('Size', style.pointSize, 3, 24, 1, (v) => set({ pointSize: v }, false)),
          h('label', { class: 'check' }, lines, 'Connect with lines'),
          h('label', { class: 'check' }, lbl, 'Show label'),
          style.showLabel ? lblText : null,
        ),
      );
    }
    if (opts.extra?.length) content.append(h('div', { class: 'pop-section' }, ...opts.extra));
  };
  const set = (p: Partial<Style>, rerender = true) => {
    Object.assign(style, p);
    opts.onChange(p);
    if (rerender) render();
  };
  render();
  openPopover(anchor, content, 'right');
}

function slider(label: string, v: number, min: number, max: number, step: number, on: (v: number) => void) {
  const val = h('span', { class: 'val' }, String(v));
  const r = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(v) });
  const pct = () => r.style.setProperty('--pct', ((parseFloat(r.value) - min) / (max - min)) * 100 + '%');
  pct();
  r.addEventListener('input', () => {
    val.textContent = r.value;
    pct();
    on(parseFloat(r.value));
  });
  return h('div', { class: 'row' }, h('label', {}, label), r, val);
}

function updatesCheck(u: { checked: boolean; change: (on: boolean) => void }) {
  const c = h('input', { type: 'checkbox', checked: u.checked });
  c.addEventListener('change', () => u.change(c.checked));
  return h('label', { class: 'check' }, c, 'Check for new versions');
}

export function openSettingsPopover(
  anchor: HTMLElement,
  settings: Settings,
  vp: Viewport,
  on: { change: (p: Partial<Settings>) => void; viewport: (vp: Viewport) => void; evalConst: (s: string, f: number) => number },
  /** app preference (desktop only); omitted in the browser */
  updates?: { checked: boolean; change: (on: boolean) => void },
) {
  const content = h('div', { style: 'width:280px' });
  const check = (label: string, key: keyof Settings) => {
    const c = h('input', { type: 'checkbox', checked: !!settings[key] });
    c.addEventListener('change', () => on.change({ [key]: c.checked } as Partial<Settings>));
    return h('label', { class: 'check' }, c, label);
  };
  const angle = h('div', { class: 'seg' });
  const mk = (deg: boolean, label: string) => {
    const b = h('button', { class: settings.degrees === deg ? 'on' : '' }, label);
    b.onclick = () => {
      on.change({ degrees: deg });
      angle.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    };
    return b;
  };
  angle.append(mk(false, 'Radians'), mk(true, 'Degrees'));
  const theme = h('div', { class: 'seg' });
  const mkT = (t: 'light' | 'dark', label: string) => {
    const b = h('button', { class: settings.theme === t ? 'on' : '' }, label);
    b.onclick = () => {
      on.change({ theme: t });
      theme.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
    };
    return b;
  };
  theme.append(mkT('light', 'Light'), mkT('dark', 'Dark'));

  const fmt = (v: number) => String(Number(v.toPrecision(6)));
  const inputs = {
    xmin: h('input', { class: 'txt', value: fmt(vp.xmin) }),
    xmax: h('input', { class: 'txt', value: fmt(vp.xmax) }),
    ymin: h('input', { class: 'txt', value: fmt(vp.ymin) }),
    ymax: h('input', { class: 'txt', value: fmt(vp.ymax) }),
  };
  const applyVp = () => {
    const n = (k: keyof typeof inputs) => on.evalConst(toLatexNumber(inputs[k].value), (vp as any)[k]);
    const nv = { xmin: n('xmin'), xmax: n('xmax'), ymin: n('ymin'), ymax: n('ymax') };
    if (nv.xmin < nv.xmax && nv.ymin < nv.ymax) on.viewport(nv);
  };
  Object.values(inputs).forEach((i) => {
    i.addEventListener('change', applyVp);
    i.addEventListener('keydown', (e) => e.key === 'Enter' && applyVp());
  });
  const xl = h('input', { class: 'txt', placeholder: 'x-axis label', value: settings.xLabel });
  xl.addEventListener('input', () => on.change({ xLabel: xl.value }));
  const yl = h('input', { class: 'txt', placeholder: 'y-axis label', value: settings.yLabel });
  yl.addEventListener('input', () => on.change({ yLabel: yl.value }));

  content.append(
    h('div', { class: 'pop-section' }, h('div', { class: 'pop-title' }, 'Grid'), check('Grid', 'grid'), check('Minor gridlines', 'minorGrid'), check('Axes', 'axes'), check('Axis numbers', 'axisNumbers'), check('x-axis in multiples of π', 'piLabels'), check('Lock viewport', 'lockViewport')),
    h('div', { class: 'pop-section' }, h('div', { class: 'pop-title' }, 'Angles'), angle),
    h('div', { class: 'pop-section' }, h('div', { class: 'pop-title' }, 'Appearance'), theme, ...(updates ? [updatesCheck(updates)] : [])),
    h(
      'div',
      { class: 'pop-section' },
      h('div', { class: 'pop-title' }, 'Viewport'),
      h('div', { class: 'bounds-grid' }, 'x', inputs.xmin, 'to', inputs.xmax, 'y', inputs.ymin, 'to', inputs.ymax),
    ),
    h('div', { class: 'pop-section' }, h('div', { class: 'pop-title' }, 'Axis labels'), h('div', { style: 'display:flex;gap:6px' }, xl, yl)),
  );
  openPopover(anchor, content, 'right');
}

const HELP: [string, [string, string][]][] = [
  [
    'Graphing',
    [
      ['y = x^2', 'Explicit function'],
      ['x = sin(y)', 'Function of y'],
      ['x^2 + y^2 = 9', 'Implicit curve'],
      ['y > x^2,  x^2+y^2 ≤ 4', 'Inequalities (shaded; < > dashed)'],
      ['r = 2cos(3θ)', 'Polar (type theta for θ)'],
      ['(cos t, sin t)', 'Parametric curve (edit t range below)'],
      ['(1, 2),  A = (3, 4)', 'Points (drag points with numeric coordinates)'],
      ['y = x^2 {x > 0}', 'Domain restriction'],
      ['y = {x < 0: -x, x}', 'Piecewise function'],
      ['polygon((0,0),(1,0),(0,1))', 'Filled polygon'],
    ],
  ],
  [
    'Definitions & sliders',
    [
      ['a = 2', 'Variable → slider (press ▶ to animate)'],
      ['f(x) = x^3 - x', 'Function definition, use as f(2)'],
      ["f'(x),  d/dx sin x", 'Derivatives (symbolic)'],
      ['∫ from 0 to x of f(t) dt', 'Type "int" for an integral'],
      ['Σ n=1..10 of n^2', 'Type "sum" or "prod"'],
    ],
  ],
  [
    'Lists, tables & statistics',
    [
      ['L = [1, 2, 3]', 'List'],
      ['[1...10],  [0, 2, ..., 20]', 'Ranges'],
      ['[n^2 for n = [1...5]]', 'List comprehension'],
      ['L[2],  L[L > 1]', 'Indexing and filtering (1-based)'],
      ['y = [1,2,3] x', 'Broadcasting: draws three lines'],
      ['mean, median, stdev, var, total, min, max, quartile, quantile, sort, unique, join, cov, corr, length', 'List functions'],
      ['Regression button on a table', 'One-click fits: linear, quadratic, cubic, quartic, exponential, log, power, logistic, sinusoidal (switch with the Model menu)'],
      ['y_1 ~ m x_1 + b', 'Regression (any model with free parameters)'],
      ['Paste from a spreadsheet or CSV', 'Creates a table (or fills cells when pasted into a table)'],
    ],
  ],
  [
    'Functions',
    [
      ['sin cos tan sec csc cot (+ arc…, …h)', 'Trigonometric & hyperbolic'],
      ['ln, log, log_b, exp, sqrt, nthroot', 'Logs & roots'],
      ['abs |x|, floor, ceil, round, sign, mod', 'Rounding & misc'],
      ['nCr, nPr, n!, gcd, lcm', 'Combinatorics'],
      ['distance(p,q), midpoint(p,q), p.x', 'Point functions'],
      ['normalpdf(x,μ,σ), normalcdf(a,b,μ,σ), erf', 'Distributions'],
    ],
  ],
  [
    'Keyboard & mouse',
    [
      ['Enter', 'New expression below'],
      ['↑ / ↓', 'Move between expressions'],
      ['Backspace on empty', 'Delete expression'],
      ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'],
      ['Scroll / pinch', 'Zoom around cursor'],
      ['Drag graph', 'Pan'],
      ['Click & hold a curve', 'Trace coordinates; gray dots show intercepts, extrema & intersections'],
      ['Right-click a color circle', 'Change color & style'],
      ['Drag the left gutter', 'Reorder items'],
      ['Ctrl+B / Ctrl+K', 'Toggle panel / keypad'],
    ],
  ],
];

export function openHelp() {
  const c = h('div');
  let close = () => {};
  c.append(
    h('button', { class: 'btn close', onclick: () => close() }, 'Close'),
    h('h2', {}, 'Plotline reference'),
    h('div', { style: 'color:var(--text-2);font-size:13px' }, 'Type naturally: "/" makes a fraction, "^" an exponent, and words like sqrt, pi, theta, sum, int convert automatically.'),
  );
  for (const [title, rows] of HELP) {
    c.append(h('h3', {}, title));
    const t = h('table');
    for (const [a, b] of rows) t.append(h('tr', {}, h('td', {}, shortcutLabel(a, isMac())), h('td', {}, b)));
    c.append(t);
  }
  close = openModal(c);
}

export function openExamples(load: (i: number) => void) {
  const c = h('div');
  let close = () => {};
  const grid = h('div', { class: 'examples' });
  EXAMPLES.forEach((ex, i) => {
    grid.append(
      h(
        'button',
        {
          class: 'example',
          onclick: () => {
            close();
            load(i);
          },
        },
        h('b', {}, ex.name),
        h('span', {}, ex.desc),
      ),
    );
  });
  c.append(h('button', { class: 'btn close', onclick: () => close() }, 'Close'), h('h2', {}, 'Examples'), h('div', { style: 'color:var(--text-2);font-size:13px' }, 'Opens in place of the current graph (undo brings it back).'), grid);
  close = openModal(c);
}

/** Model chooser for one-click regressions */
export function openRegressionPicker(
  anchor: HTMLElement,
  opts: { columns: { id: string; label: string; color: string }[]; selected: string; onPick: (colId: string, kind: string) => void },
) {
  let colId = opts.selected;
  const content = h('div', { class: 'reg-picker' });
  content.append(h('div', { class: 'pop-title' }, 'Fit a regression'));
  if (opts.columns.length > 1) {
    const seg = h('div', { class: 'seg' });
    for (const c of opts.columns) {
      const b = h('button', { class: c.id === colId ? 'on' : '', title: `Fit ${c.label}` }, h('span', { class: 'dot', style: `--c:${c.color}` }), c.label);
      b.onclick = () => {
        colId = c.id;
        seg.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
      };
      seg.append(b);
    }
    content.append(h('div', { class: 'reg-cols' }, h('span', {}, 'Fit column'), seg));
  }
  const grid = h('div', { class: 'reg-grid' });
  for (const m of REG_MODELS) {
    const t = document.createElement('template');
    t.innerHTML = `<svg class="reg-icon" viewBox="0 0 40 26" width="40" height="26"><path d="${regIconPath(m)}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    const icon = t.content.firstElementChild as SVGElement;
    grid.append(
      h(
        'button',
        { class: 'reg-model', onclick: () => (closePopover(), opts.onPick(colId, m.kind)) },
        icon,
        h('span', { class: 'reg-text' }, h('b', {}, m.label), h('span', {}, m.formula)),
      ),
    );
  }
  content.append(grid);
  openPopover(anchor, content, 'right');
}
