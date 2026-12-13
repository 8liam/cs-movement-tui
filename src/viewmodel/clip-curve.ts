// Per-channel keyframe curves for viewmodel clips.
//
// Each channel component (one Euler angle, one curl joint, the spin) is a
// cubic Hermite spline through its keys. Tangents are Steffen's monotone
// tangents (M. Steffen, "A simple method for monotonic interpolation in one
// dimension", A&A 239, 1990):
//
//   - velocity is continuous through every key (C1), so motion flows through
//     a key instead of stopping on it, which is what the old per-segment
//     smoothstep did;
//   - a key where the channel turns round, or a run of equal keys, gets a
//     zero tangent, so the curve never overshoots its keys and a repeated
//     key is a true hold (no drift into the knife or the can);
//   - the first and last keys are clamped to zero velocity, so a clip starts
//     and ends at rest and the crossfades take it from there.
//
// The scheme is local: a segment only reads its two keys and one neighbour
// either side, so sampling needs no precomputed table. scripts/models/
// clip_sampler.py mirrors this file operation for operation; the parity test
// holds them to 1e-4.

import { CLIP_EASES, type ClipEase } from './Viewmodel.types';

/** 'cubic' is the shipping engine; 'smoothstep' replays the old one for the smoothness report. */
export const CURVE_MODES = ['cubic', 'smoothstep'] as const;
export type CurveMode = (typeof CURVE_MODES)[number];

export const DEFAULT_EASE: ClipEase = CLIP_EASES[0];

/** Hermite end tangents of one segment, in units per second, or a step. */
export type CubicShape = { kind: 'cubic'; m0: number; m1: number };
export type SegmentShape = CubicShape | { readonly kind: 'hold' };

const HOLD: SegmentShape = { kind: 'hold' };

const sign = (x: number): number => (x > 0 ? 1 : x < 0 ? -1 : 0);

/**
 * Steffen tangent at an interior key from its two neighbouring secants.
 * h0/h1 are the segment lengths before and after the key.
 */
export function steffenTangent(s0: number, s1: number, h0: number, h1: number): number {
  const p = (s0 * h1 + s1 * h0) / (h0 + h1);
  return (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p));
}

/**
 * Tangent at key i of a channel whose key values and times are `vals` and
 * `times`. End keys are clamped to zero velocity, unless the track is
 * periodic (an idle loop): then the first and last keys are one key, the
 * wrap point, and both get the Steffen tangent between the last segment and
 * the first, so velocity carries across the wrap.
 */
export function autoTangent(vals: ArrayLike<number>, times: ArrayLike<number>, i: number, periodic = false): number {
  const last = vals.length - 1;
  if (i > 0 && i < last) {
    const h0 = times[i] - times[i - 1];
    const h1 = times[i + 1] - times[i];
    return steffenTangent((vals[i] - vals[i - 1]) / h0, (vals[i + 1] - vals[i]) / h1, h0, h1);
  }
  if (!periodic || last < 1) return 0;
  const h0 = times[last] - times[last - 1];
  const h1 = times[1] - times[0];
  return steffenTangent((vals[last] - vals[last - 1]) / h0, (vals[1] - vals[0]) / h1, h0, h1);
}

/**
 * End tangents of segment i (key i to key i+1) under the segment's ease,
 * written into `out` (pass a scratch shape to sample without allocating).
 * `periodic` marks an idle loop's track (see autoTangent).
 */
export function segmentShape(
  vals: ArrayLike<number>,
  times: ArrayLike<number>,
  i: number,
  ease: ClipEase,
  mode: CurveMode,
  out: CubicShape = { kind: 'cubic', m0: 0, m1: 0 },
  periodic = false,
): SegmentShape {
  let m0 = 0;
  let m1 = 0;
  if (mode === 'cubic') {
    switch (ease) {
      case 'auto':
        m0 = autoTangent(vals, times, i, periodic);
        m1 = autoTangent(vals, times, i + 1, periodic);
        break;
      case 'inOut':
        break;
      case 'in':
        m1 = autoTangent(vals, times, i + 1, periodic);
        break;
      case 'out':
        m0 = autoTangent(vals, times, i, periodic);
        break;
      case 'linear':
        m0 = m1 = (vals[i + 1] - vals[i]) / (times[i + 1] - times[i]);
        break;
      case 'hold':
        return HOLD;
    }
  }
  out.m0 = m0;
  out.m1 = m1;
  return out;
}

/**
 * Value on a segment at u in [0, 1]. Written as p0 + delta so a segment
 * between equal keys with zero tangents returns p0 exactly, and u = 1
 * returns p1 exactly (h01(1) = 1, h10(1) = h11(1) = 0).
 */
export function hermite(p0: number, p1: number, shape: SegmentShape, h: number, u: number): number {
  if (shape.kind === 'hold') return u >= 1 ? p1 : p0;
  const u2 = u * u;
  const h01 = u2 * (3 - 2 * u);
  const h10 = u * (1 - u) * (1 - u);
  const h11 = u2 * (u - 1);
  return p0 + (p1 - p0) * h01 + h * (shape.m0 * h10 + shape.m1 * h11);
}

/** Second derivative (units/s^2) at the start (u = 0) or end (u = 1) of a cubic segment. */
export function hermiteAccel(p0: number, p1: number, m0: number, m1: number, h: number, end: 0 | 1): number {
  const d = (p1 - p0) / (h * h);
  return end === 0 ? 6 * d - (4 * m0 + 2 * m1) / h : -6 * d + (2 * m0 + 4 * m1) / h;
}
