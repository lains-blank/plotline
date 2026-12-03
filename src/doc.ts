// Document factories and example graphs
import { COLORS, ExprItem, GraphDoc, NoteItem, Settings, TableColumn, TableItem, Viewport } from './types';

export const uid = () => Math.random().toString(36).slice(2, 10);

let colorCursor = 0;
export function nextColor(): string {
  return COLORS[colorCursor++ % COLORS.length];
}
export function resetColors(n = 0) {
  colorCursor = n;
}

export function newExpr(latex = '', extra: Partial<ExprItem> = {}): ExprItem {
  return {
    id: uid(),
    type: 'expr',
    latex,
    hidden: false,
    lineStyle: 'solid',
    lineWidth: 2.5,
    lineOpacity: 0.9,
    fillOpacity: 0.3,
    pointStyle: 'point',
    pointSize: 9,
    showLabel: false,
    ...extra,
    color: extra.color ?? nextColor(),
  };
}

export function newColumn(latex: string, values: string[] = [], extra: Partial<TableColumn> = {}): TableColumn {
  return {
    id: uid(),
    latex,
    values,
    hidden: false,
    lineStyle: 'solid',
    lineWidth: 2.5,
    lineOpacity: 0.9,
    fillOpacity: 0.3,
    pointStyle: 'point',
    pointSize: 9,
    showLabel: false,
    lines: false,
    ...extra,
    color: extra.color ?? nextColor(),
  };
}

export function newTable(cols: TableColumn[]): TableItem {
  return { id: uid(), type: 'table', columns: cols };
}

export function newNote(text = ''): NoteItem {
  return { id: uid(), type: 'note', text };
}

export function defaultSettings(): Settings {
  return {
    degrees: false,
    grid: true,
    minorGrid: true,
    axes: true,
    axisNumbers: true,
    xLabel: '',
    yLabel: '',
    theme: 'light',
    piLabels: false,
    lockViewport: false,
  };
}

const DEFAULT_VIEWPORT: Viewport = { xmin: -10, xmax: 10, ymin: -7, ymax: 7 };

/** A viewport read from a file or autosave, or the default view if it is missing or unusable */
export function sanitizeViewport(vp: unknown): Viewport {
  const v = vp as Partial<Record<keyof Viewport, unknown>> | null | undefined;
  const ok = (a: unknown, b: unknown) => typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b) && a < b;
  if (!v || !ok(v.xmin, v.xmax) || !ok(v.ymin, v.ymax)) return { ...DEFAULT_VIEWPORT };
  return { xmin: v.xmin as number, xmax: v.xmax as number, ymin: v.ymin as number, ymax: v.ymax as number };
}

export function emptyDoc(): GraphDoc & { title?: string } {
  resetColors();
  return {
    version: 1,
    items: [newExpr('')],
    settings: defaultSettings(),
    viewport: { ...DEFAULT_VIEWPORT },
    title: 'Untitled Graph',
  };
}

function docOf(title: string, items: GraphDoc['items'], vp?: GraphDoc['viewport'], settings: Partial<Settings> = {}): GraphDoc & { title: string } {
  return { version: 1, title, items, settings: { ...defaultSettings(), ...settings }, viewport: vp ?? { ...DEFAULT_VIEWPORT } };
}

export interface Example {
  name: string;
  desc: string;
  make: () => GraphDoc & { title: string };
}

export const EXAMPLES: Example[] = [
  {
    name: 'Functions & sliders',
    desc: 'Transform a parabola with sliders, take its derivative.',
    make: () => {
      resetColors();
      return docOf('Functions & sliders', [
        newExpr('f\\left(x\\right)=a\\left(x-h\\right)^{2}+k'),
        newExpr('a=1'),
        newExpr('h=2'),
        newExpr('k=-3'),
        newExpr("f'\\left(x\\right)", { lineStyle: 'dashed' }),
        newExpr('\\left(h,k\\right)', { showLabel: true }),
      ]);
    },
  },
  {
    name: 'Inequalities',
    desc: 'Shaded regions, strict (dashed) and inclusive boundaries.',
    make: () => {
      resetColors();
      return docOf('Inequalities', [
        newExpr('y>x^{2}-4'),
        newExpr('x^{2}+y^{2}\\le16'),
        newExpr('y<\\sin\\left(x\\right)+5'),
        newExpr('\\left|x\\right|+\\left|y\\right|<3'),
      ]);
    },
  },
  {
    name: 'Linear & quadratic regression',
    desc: 'Fit models to table data with R².',
    make: () => {
      resetColors();
      const t = newTable([
        newColumn('x_{1}', ['1', '2', '3', '4', '5', '6', '7', '8']),
        newColumn('y_{1}', ['2.1', '3.9', '6.2', '7.8', '10.1', '12.2', '13.8', '16.1']),
      ]);
      return docOf(
        'Regression',
        [t, newExpr('y_{1}\\sim mx_{1}+b'), newNote('Try changing the model to y₁ ~ ax₁² + bx₁ + c or y₁ ~ a·b^x₁')],
        { xmin: -2, xmax: 12, ymin: -2, ymax: 18 },
      );
    },
  },
  {
    name: 'Exponential regression',
    desc: 'Nonlinear least-squares fit with Levenberg–Marquardt.',
    make: () => {
      resetColors();
      const t = newTable([
        newColumn('x_{1}', ['0', '1', '2', '3', '4', '5', '6']),
        newColumn('y_{1}', ['3.1', '4.4', '6.6', '9.8', '15', '22.2', '33.5']),
      ]);
      return docOf('Exponential regression', [t, newExpr('y_{1}\\sim ab^{x_{1}}')], { xmin: -1, xmax: 8, ymin: -3, ymax: 40 });
    },
  },
  {
    name: 'Parametric & polar',
    desc: 'Lissajous curve, rose and spiral.',
    make: () => {
      resetColors();
      return docOf('Parametric & polar', [
        newExpr('\\left(3\\sin\\left(at\\right),3\\sin\\left(bt\\right)\\right)', { domainMin: '0', domainMax: '2\\pi ' }),
        newExpr('a=3'),
        newExpr('b=2'),
        newExpr('r=4\\cos\\left(5\\theta\\right)'),
        newExpr('r=0.15\\theta'),
      ]);
    },
  },
  {
    name: 'Calculus',
    desc: 'Derivatives, integrals, sums and tangent lines.',
    make: () => {
      resetColors();
      return docOf('Calculus', [
        newExpr('f\\left(x\\right)=\\sin\\left(x\\right)+\\frac{x}{3}'),
        newExpr('g\\left(x\\right)=\\int_{0}^{x}f\\left(t\\right)dt'),
        newExpr("y=f\\left(a\\right)+f'\\left(a\\right)\\left(x-a\\right)", { lineStyle: 'dashed' }),
        newExpr('a=1.5'),
        newExpr('\\left(a,f\\left(a\\right)\\right)'),
        newExpr('\\sum_{n=1}^{100}\\frac{1}{n^{2}}'),
      ]);
    },
  },
  {
    name: 'Lists & points',
    desc: 'Broadcast over lists, draggable points, polygons.',
    make: () => {
      resetColors();
      return docOf('Lists & points', [
        newExpr('y=\\left[1,2,3,4\\right]\\sin\\left(x\\right)'),
        newExpr('A=\\left(-6,2\\right)'),
        newExpr('B=\\left(-2,5\\right)'),
        newExpr('C=\\left(-3,-1\\right)'),
        newExpr('\\operatorname{polygon}\\left(A,B,C\\right)'),
        newExpr('\\left[\\left(n,\\frac{n^{2}}{8}\\right)\\operatorname{for}n=\\left[1...8\\right]\\right]'),
      ]);
    },
  },
  {
    name: 'Implicit curves',
    desc: 'Equations in x and y: conics, a heart, a folium.',
    make: () => {
      resetColors();
      return docOf('Implicit curves', [
        newExpr('x^{3}+y^{3}=6xy'),
        newExpr('\\left(x^{2}+y^{2}-1\\right)^{3}=x^{2}y^{3}'),
        newExpr('\\frac{x^{2}}{36}-\\frac{y^{2}}{9}=1'),
        newExpr('\\sin\\left(x\\right)\\sin\\left(y\\right)=0.3'),
      ]);
    },
  },
  {
    name: 'Piecewise & restrictions',
    desc: 'Piecewise definitions and domain restrictions.',
    make: () => {
      resetColors();
      return docOf('Piecewise', [
        newExpr('y=\\left\\{x<0:-x,x<2:x^{2},4\\right\\}'),
        newExpr('y=\\sqrt{x}\\left\\{1<x<6\\right\\}-4'),
        newExpr('x=\\sin\\left(3y\\right)+6\\left\\{-3<y<3\\right\\}'),
      ]);
    },
  },
  {
    name: 'Statistics',
    desc: 'Summary statistics over a list.',
    make: () => {
      resetColors();
      return docOf('Statistics', [
        newExpr('L=\\left[3,7,1,9,4,6,2,8,5\\right]'),
        newExpr('\\operatorname{mean}\\left(L\\right)'),
        newExpr('\\operatorname{median}\\left(L\\right)'),
        newExpr('\\operatorname{stdev}\\left(L\\right)'),
        newExpr('\\operatorname{sort}\\left(L\\right)'),
        newExpr('\\operatorname{quartile}\\left(L,1\\right)'),
        newExpr('y=\\operatorname{normalpdf}\\left(x,\\operatorname{mean}\\left(L\\right),\\operatorname{stdev}\\left(L\\right)\\right)\\cdot20'),
      ]);
    },
  },
];
