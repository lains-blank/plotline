// Slider geometry: position t runs 0 → 1 from the first (left) value to the second (right) value.
// The first value may be greater than the second; the slider is then reversed.
import type { SliderCfg } from './types';

type Bounds = Pick<SliderCfg, 'min' | 'max' | 'step'>;

/** Range given to a new slider: −10…10, widened to include its value */
export function defaultSlider(v: number): SliderCfg {
  return { min: Math.min(-10, Math.floor(v)), max: Math.max(10, Math.ceil(v)), step: 0, speed: 1, mode: 'loop' };
}

/** Position (0 = left/first value, 1 = right/second value) of a value; may lie outside [0,1] */
export function valueToT(cfg: Bounds, v: number): number {
  const span = cfg.max - cfg.min;
  return span === 0 ? 0 : (v - cfg.min) / span + 0; // + 0 turns -0 into 0
}

export function tToValue(cfg: Bounds, t: number): number {
  return cfg.min + t * (cfg.max - cfg.min);
}

/**
 * Snap a value to the slider: steps count from the first value toward the second,
 * and the result never leaves the slider's range. Without a step, rounds to ~1/1000 of the range.
 */
export function snapValue(cfg: Bounds, v: number, fine = false): number {
  const span = cfg.max - cfg.min;
  if (span === 0 || !Number.isFinite(span)) return cfg.min;
  let t = Math.min(1, Math.max(0, valueToT(cfg, v)));
  if (cfg.step > 0) {
    const stepT = cfg.step / Math.abs(span);
    let k = Math.round(t / stepT);
    if (k * stepT > 1 + 1e-9) k--;
    t = k * stepT;
    return Number(tToValue(cfg, t).toPrecision(12));
  }
  const out = tToValue(cfg, t);
  if (fine) return Number(out.toPrecision(6));
  const q = Math.pow(10, Math.floor(Math.log10(Math.abs(span) / 1000)));
  return Number((Math.round(out / q) * q).toPrecision(10));
}
