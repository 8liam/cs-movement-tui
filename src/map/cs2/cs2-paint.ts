// Colours CS2 collision brushes by shape: surf ramps, floors, roofs and walls,
// with height bands and a stable per-brush jitter so neighbours stay distinct.
import type { Brush, Vec3 } from '@unsurf/cs-movement';
import type { PaintedBrush, Rgb } from '../../render/render.types';
import { CS2_PAINT } from './cs2-paint.config';

export const SURFACE_KINDS = ['floor', 'roof', 'wall', 'surf'] as const;
export type SurfaceKind = (typeof SURFACE_KINDS)[number];

type Point = readonly [number, number, number];

const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Area of the brush face on plane `index`: a large square on the plane clipped by every other plane. */
function faceArea(brush: Brush, index: number): number {
  const plane = brush.planes[index];
  if (!plane) return 0;
  const n: Point = [plane.normal.x, plane.normal.y, plane.normal.z];
  const helper: Point = Math.abs(n[1]) < CS2_PAINT.helperAxisMaxY ? [0, 1, 0] : [1, 0, 0];
  const u = cross(n, helper);
  const ul = Math.hypot(...u);
  const uu: Point = [u[0] / ul, u[1] / ul, u[2] / ul];
  const vv = cross(n, uu);
  const size =
    Math.hypot(brush.max.x - brush.min.x, brush.max.y - brush.min.y, brush.max.z - brush.min.z) + CS2_PAINT.clipMargin;
  const origin: Point = [n[0] * plane.dist, n[1] * plane.dist, n[2] * plane.dist];
  const at = (a: number, b: number): Point => [
    origin[0] + uu[0] * a + vv[0] * b,
    origin[1] + uu[1] * a + vv[1] * b,
    origin[2] + uu[2] * a + vv[2] * b,
  ];
  let poly: Point[] = [at(-size, -size), at(size, -size), at(size, size), at(-size, size)];
  brush.planes.forEach((other, j) => {
    if (j === index || poly.length === 0) return;
    const on: Point = [other.normal.x, other.normal.y, other.normal.z];
    const side = (p: Point): number => dot(on, p) - other.dist;
    const next: Point[] = [];
    poly.forEach((a, k) => {
      const b = poly[(k + 1) % poly.length] ?? a;
      const da = side(a);
      const db = side(b);
      if (da <= 0) next.push(a);
      if (da <= 0 !== db <= 0) next.push(lerp(a, b, da / (da - db)));
    });
    poly = next;
  });
  let sum: Point = [0, 0, 0];
  poly.forEach((a, k) => {
    const c = cross(a, poly[(k + 1) % poly.length] ?? a);
    sum = [sum[0] + c[0], sum[1] + c[1], sum[2] + c[2]];
  });
  return Math.abs(dot(sum, n)) / 2;
}

/**
 * Dominant-face classification. Collision brushes carry axial bevel planes,
 * so the face with the most area decides, not the most upward plane.
 */
export function classifyBrush(brush: Brush, spawn: Vec3): SurfaceKind {
  const { surfNormalY } = CS2_PAINT;
  let up = 0;
  let steep = 0;
  let side = 0;
  let down = 0;
  let bestUp = { area: 0, ny: 1 };
  brush.planes.forEach((p, i) => {
    const area = faceArea(brush, i);
    const ny = p.normal.y;
    if (ny > surfNormalY.min && area > bestUp.area) bestUp = { area, ny };
    if (ny >= surfNormalY.max) up += area;
    else if (ny > surfNormalY.min) steep += area;
    else if (ny >= -surfNormalY.min) side += area;
    else down += area;
  });
  if (bestUp.ny < surfNormalY.max && steep > up) return 'surf';
  if (side > up + down) return 'wall';
  return brush.max.y - spawn.y > CS2_PAINT.roofAboveSpawn ? 'roof' : 'floor';
}

/** FNV-1a over the brush bounds rounded to whole units: stable across loads, independent of order. */
function boundsHash(brush: Brush): number {
  let h = 0x811c9dc5;
  for (const v of [brush.min.x, brush.min.y, brush.min.z, brush.max.x, brush.max.y, brush.max.z]) {
    h ^= Math.round(v) & 0xffffffff;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function scale(color: Rgb, factor: number): Rgb {
  const channel = (shift: number): number => Math.max(0, Math.min(255, Math.round(((color >> shift) & 0xff) * factor)));
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

export function paintBrush(brush: Brush, spawn: Vec3): Rgb {
  const kind = classifyBrush(brush, spawn);
  const { band, jitter } = CS2_PAINT;
  const steps = kind === 'surf' ? 0 : Math.max(0, Math.min(band.maxSteps, Math.floor((brush.min.y - spawn.y) / band.height)));
  const unit = boundsHash(brush) / 0xffffffff; // 0..1
  return scale(CS2_PAINT.colors[kind], 1 + steps * band.step + (unit * 2 - 1) * jitter);
}

export function paintCs2Brushes(solids: readonly Brush[], spawn: Vec3): PaintedBrush[] {
  return solids.map((brush) => ({ brush, color: paintBrush(brush, spawn) }));
}
