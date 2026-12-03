// Shared state types
export type LineStyle = 'solid' | 'dashed' | 'dotted';
export type PointStyle = 'point' | 'open' | 'cross';

export interface Style {
  color: string;
  hidden: boolean;
  lineStyle: LineStyle;
  lineWidth: number;
  lineOpacity: number;
  fillOpacity: number;
  pointStyle: PointStyle;
  pointSize: number;
  showLabel: boolean;
  label?: string;
  lines?: boolean; // connect points
}

export interface SliderCfg {
  min: number;
  max: number;
  step: number; // 0 = continuous
  playing?: boolean;
  speed: number; // multiplier
  mode: 'loop' | 'bounce' | 'once';
  dir?: 1 | -1;
}

export interface ExprItem extends Style {
  id: string;
  type: 'expr';
  latex: string;
  slider?: SliderCfg;
  /** set when created from the regression menu; `latex` is what was generated (edits detach it) */
  regModel?: { kind: string; x: string; y: string; latex: string };
  /** id of the curve this point was saved from (double-clicked point of interest) */
  poiOf?: string;
  domainMin?: string;
  domainMax?: string;
}

export interface TableColumn extends Style {
  id: string;
  latex: string;
  values: string[];
}

export interface TableItem {
  id: string;
  type: 'table';
  columns: TableColumn[];
}

export interface NoteItem {
  id: string;
  type: 'note';
  text: string;
}

export type Item = ExprItem | TableItem | NoteItem;

export interface Settings {
  degrees: boolean;
  grid: boolean;
  minorGrid: boolean;
  axes: boolean;
  axisNumbers: boolean;
  xLabel: string;
  yLabel: string;
  theme: 'light' | 'dark';
  piLabels: boolean;
  lockViewport: boolean;
  /** look for a newer release once per launch (desktop app only) */
  checkUpdates: boolean;
}

export interface Viewport {
  xmin: number;
  xmax: number;
  ymin: number;
  ymax: number;
}

export interface GraphDoc {
  version: 1;
  items: Item[];
  settings: Settings;
  viewport: Viewport;
  /** false when the saved view deliberately uses different x/y scales (e.g. fitted to data) */
  squareView?: boolean;
}

export const COLORS = ['#c74440', '#2d70b3', '#388c46', '#6042a6', '#fa7e19', '#000000'];
