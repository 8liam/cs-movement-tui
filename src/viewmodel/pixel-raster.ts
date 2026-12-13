// A tiny vector rasteriser for the terminal viewmodel: affine transforms,
// even-odd polygon fill (holes allowed) with a screen-space light gradient,
// and a composite pass that outlines each shape before copying it over the
// framebuffer. Shapes are authored in sprite units, so the same art scales
// to any framebuffer size and rotates, flips and scales freely.

import { LIGHT } from './terminal-viewmodel.config';
import type { Affine, Contour, PixelLayer, Vec2 } from './terminal-viewmodel.types';

export const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** m * n: apply n first, then m. */
export function compose(m: Affine, n: Affine): Affine {
  return {
    a: m.a * n.a + m.c * n.b,
    b: m.b * n.a + m.d * n.b,
    c: m.a * n.c + m.c * n.d,
    d: m.b * n.c + m.d * n.d,
    e: m.a * n.e + m.c * n.f + m.e,
    f: m.b * n.e + m.d * n.f + m.f,
  };
}

export const translate = (x: number, y: number): Affine => ({ a: 1, b: 0, c: 0, d: 1, e: x, f: y });
export const scale = (sx: number, sy: number): Affine => ({ a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 });

/** Clockwise on screen (y down) for positive angles, in radians. */
export function rotate(rad: number): Affine {
  const cs = Math.cos(rad);
  const sn = Math.sin(rad);
  return { a: cs, b: sn, c: -sn, d: cs, e: 0, f: 0 };
}

/** Rotate about a point. */
export const rotateAbout = (rad: number, p: Vec2): Affine => compose(translate(p.x, p.y), compose(rotate(rad), translate(-p.x, -p.y)));

export function apply(m: Affine, p: Vec2): Vec2 {
  return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
}

/** An ellipse as a polygon. */
export function ellipse(cx: number, cy: number, rx: number, ry: number, segments: number): Contour {
  const pts: Vec2[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  return pts;
}

/** A capsule-ish box with cut corners, which reads as rounded at low resolution. */
export function roundedRect(x0: number, y0: number, x1: number, y1: number, r: number): Contour {
  return [
    { x: x0 + r, y: y0 },
    { x: x1 - r, y: y0 },
    { x: x1, y: y0 + r },
    { x: x1, y: y1 - r },
    { x: x1 - r, y: y1 },
    { x: x0 + r, y: y1 },
    { x: x0, y: y1 - r },
    { x: x0, y: y0 + r },
  ];
}

export function createLayer(width: number, height: number): PixelLayer {
  return { width, height, color: new Uint32Array(width * height), id: new Uint16Array(width * height) };
}

export function clearLayer(layer: PixelLayer): void {
  layer.id.fill(0);
}

function shadeColor(rgb: number, k: number): number {
  const ch = (v: number): number => Math.max(0, Math.min(255, Math.round(v * k)));
  return (ch((rgb >> 16) & 0xff) << 16) | (ch((rgb >> 8) & 0xff) << 8) | ch(rgb & 0xff);
}

/**
 * Fill contours (even-odd, so an inner contour cuts a hole) through `m`.
 * Pixels are lit by a gradient toward LIGHT.dir across the shape's screen
 * bounds, scaled by `shade` (0 = flat colour).
 */
export function fillShape(layer: PixelLayer, contours: readonly Contour[], m: Affine, color: number, id: number, shade = 1): void {
  const pts = contours.map((c) => c.map((p) => apply(m, p)));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of pts) {
    for (const p of c) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(layer.height - 1, Math.ceil(maxY));
  if (y0 > y1 || maxX < 0 || minX >= layer.width) return;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const radius = Math.max(1, Math.hypot(maxX - minX, maxY - minY) / 2);
  const len = Math.hypot(LIGHT.dir.x, LIGHT.dir.y);
  const lx = LIGHT.dir.x / len;
  const ly = LIGHT.dir.y / len;
  const xs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    const sy = y + 0.5;
    xs.length = 0;
    for (const c of pts) {
      for (let i = 0; i < c.length; i++) {
        const p = c[i];
        const q = c[(i + 1) % c.length];
        if (p.y <= sy === q.y <= sy) continue;
        xs.push(p.x + ((sy - p.y) / (q.y - p.y)) * (q.x - p.x));
      }
    }
    xs.sort((u, v) => u - v);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k] - 0.5));
      const xb = Math.min(layer.width - 1, Math.floor(xs[k + 1] - 0.5));
      const row = y * layer.width;
      for (let x = xa; x <= xb; x++) {
        const lit = 1 + shade * LIGHT.amount * (((x + 0.5 - cx) * lx + (sy - cy) * ly) / radius);
        layer.color[row + x] = shadeColor(color, lit);
        layer.id[row + x] = id;
      }
    }
  }
}

/**
 * Copy the layer over `out` (same size). A drawn pixel with an empty
 * 4-neighbour gets the silhouette outline; one in front of a shape drawn
 * earlier (lower id) gets a softer inner edge, so overlapping parts separate.
 */
export function composite(layer: PixelLayer, out: Uint32Array): void {
  const { width: w, height: h, id, color } = layer;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const own = id[i];
      if (own === 0) continue;
      let lowest = own;
      if (x > 0) lowest = Math.min(lowest, id[i - 1]);
      if (x < w - 1) lowest = Math.min(lowest, id[i + 1]);
      if (y > 0) lowest = Math.min(lowest, id[i - w]);
      if (y < h - 1) lowest = Math.min(lowest, id[i + w]);
      const k = lowest === 0 ? LIGHT.outline : lowest < own ? LIGHT.innerEdge : 1;
      out[i] = k === 1 ? color[i] : shadeColor(color[i], k);
    }
  }
}
