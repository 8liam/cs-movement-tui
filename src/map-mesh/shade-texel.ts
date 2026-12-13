// The web game's colour pipeline for one pixel: sRGB albedo times linear light,
// exposure, three.js NeutralToneMapping, sRGB encode.
import { MAP_MESH_DISPLAY, NEUTRAL_TONE_MAP } from './map-mesh.config';

export const srgbToLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const linearToSrgb = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** sRGB byte to linear 0..1. */
export const SRGB_BYTE_TO_LINEAR: Float32Array = Float32Array.from({ length: 256 }, (_, i) => srgbToLinear(i / 255));

/** NeutralToneMapping from three.js r170, in place on a linear RGB triple. */
export function neutralToneMap(rgb: [number, number, number]): void {
  const { startCompression, desaturation, toeLimit, toeScale, toeOffset } = NEUTRAL_TONE_MAP;
  const x = Math.min(rgb[0], rgb[1], rgb[2]);
  const offset = x < toeLimit ? x - toeScale * x * x : toeOffset;
  rgb[0] -= offset;
  rgb[1] -= offset;
  rgb[2] -= offset;
  const peak = Math.max(rgb[0], rgb[1], rgb[2]);
  if (peak < startCompression) return;
  const d = 1 - startCompression;
  const newPeak = 1 - (d * d) / (peak + d - startCompression);
  const k = newPeak / peak;
  const g = 1 - 1 / (desaturation * (peak - newPeak) + 1);
  for (let i = 0; i < 3; i++) {
    const v = (rgb[i] ?? 0) * k;
    rgb[i] = v + (newPeak - v) * g;
  }
}

const scratch: [number, number, number] = [0, 0, 0];

/** Shades one texel: writes display sRGB bytes into out[at..at+2]. */
export function shadeTexel(
  r: number,
  g: number,
  b: number,
  lr: number,
  lg: number,
  lb: number,
  out: Uint8Array,
  at: number,
): void {
  const e = MAP_MESH_DISPLAY.exposure;
  scratch[0] = (SRGB_BYTE_TO_LINEAR[r] ?? 0) * lr * e;
  scratch[1] = (SRGB_BYTE_TO_LINEAR[g] ?? 0) * lg * e;
  scratch[2] = (SRGB_BYTE_TO_LINEAR[b] ?? 0) * lb * e;
  neutralToneMap(scratch);
  for (let i = 0; i < 3; i++) {
    out[at + i] = Math.round(Math.min(1, Math.max(0, linearToSrgb(scratch[i] ?? 0))) * 255);
  }
}
