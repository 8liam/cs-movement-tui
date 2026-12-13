// Static flat shading: a fixed sun plus ambient, scaled by surface class.
import { RENDER_LIGHT } from './render.config';
import type { Rgb } from './render.types';

const sunLength = Math.hypot(RENDER_LIGHT.sunDirection.x, RENDER_LIGHT.sunDirection.y, RENDER_LIGHT.sunDirection.z);
const SUN_X = RENDER_LIGHT.sunDirection.x / sunLength;
const SUN_Y = RENDER_LIGHT.sunDirection.y / sunLength;
const SUN_Z = RENDER_LIGHT.sunDirection.z / sunLength;

/** Brightness for a unit normal: ambient + diffuse sun, times floor/wall/ceiling multiplier. */
export function brightnessFor(nx: number, ny: number, nz: number): number {
  const lambert = Math.max(0, nx * SUN_X + ny * SUN_Y + nz * SUN_Z);
  const base = RENDER_LIGHT.ambient + RENDER_LIGHT.diffuse * lambert;
  const surface =
    ny > RENDER_LIGHT.floorThreshold ? RENDER_LIGHT.floor : ny < -RENDER_LIGHT.floorThreshold ? RENDER_LIGHT.ceiling : RENDER_LIGHT.wall;
  return base * surface;
}

/** `color` scaled by `k` per channel, clamped. */
export function scaleRgb(color: Rgb, k: number): Rgb {
  const r = Math.min(255, Math.round(((color >> 16) & 0xff) * k));
  const g = Math.min(255, Math.round(((color >> 8) & 0xff) * k));
  const b = Math.min(255, Math.round((color & 0xff) * k));
  return (r << 16) | (g << 8) | b;
}

export function shadeRgb(color: Rgb, nx: number, ny: number, nz: number): Rgb {
  return scaleRgb(color, brightnessFor(nx, ny, nz));
}
