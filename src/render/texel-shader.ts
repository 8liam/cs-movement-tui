// shadeTexel (src/map-mesh/shade-texel.ts) without per-pixel pow calls: the same exposure and
// NeutralToneMapping arithmetic, then an exact threshold lookup for the sRGB-encoded byte.
import { MAP_MESH_DISPLAY, NEUTRAL_TONE_MAP } from '../map-mesh/map-mesh.config';
import { linearToSrgb } from '../map-mesh/shade-texel';
import { RENDER_TEXTURED } from './render.config';

const BYTE_MAX = 255;

/** The byte shadeTexel writes for one tone-mapped linear channel. */
function encodeReference(c: number): number {
  return Math.round(Math.min(1, Math.max(0, linearToSrgb(c))) * BYTE_MAX);
}

/** THRESHOLD[k]: smallest linear value whose encoded byte is at least k (k = 1..255). */
const THRESHOLD = new Float64Array(BYTE_MAX + 2);
THRESHOLD[0] = -Infinity;
THRESHOLD[BYTE_MAX + 1] = Infinity;
for (let k = 1; k <= BYTE_MAX; k++) {
  // encodeReference is non-decreasing, so bisection finds the switch point to the last double.
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < RENDER_TEXTURED.srgbBisectSteps; i++) {
    const mid = (lo + hi) / 2;
    if (mid === lo || mid === hi) break;
    if (encodeReference(mid) >= k) hi = mid;
    else lo = mid;
  }
  THRESHOLD[k] = encodeReference(lo) >= k ? lo : hi;
}

const BUCKETS = RENDER_TEXTURED.srgbBuckets;
/** Encoded byte at the start of each bucket; the fix-up loop walks the rest. */
const BUCKET_START = new Uint8Array(BUCKETS);
for (let b = 0; b < BUCKETS; b++) {
  const c = b / BUCKETS;
  let k = 0;
  while (k < BYTE_MAX && c >= (THRESHOLD[k + 1] ?? Infinity)) k++;
  BUCKET_START[b] = k;
}

/** Identical to shadeTexel's `round(clamp(linearToSrgb(c)) * 255)`. */
export function encodeSrgbByte(c: number): number {
  if (c <= 0) return 0;
  if (c >= 1) return BYTE_MAX;
  let k = BUCKET_START[(c * BUCKETS) | 0] ?? 0;
  while (c >= (THRESHOLD[k + 1] ?? Infinity)) k++;
  return k;
}

const EXPOSURE = MAP_MESH_DISPLAY.exposure;
const { startCompression, desaturation, toeLimit, toeScale, toeOffset } = NEUTRAL_TONE_MAP;
const COMPRESS_D = 1 - startCompression;

/**
 * Display colour 0xrrggbb for linear albedo (SRGB_BYTE_TO_LINEAR values) times linear light.
 * Same operations in the same order as shadeTexel, so the bytes match exactly.
 */
export function shadeLinear(ar: number, ag: number, ab: number, lr: number, lg: number, lb: number): number {
  let r = ar * lr * EXPOSURE;
  let g = ag * lg * EXPOSURE;
  let b = ab * lb * EXPOSURE;
  const x = Math.min(r, g, b);
  const offset = x < toeLimit ? x - toeScale * x * x : toeOffset;
  r -= offset;
  g -= offset;
  b -= offset;
  const peak = Math.max(r, g, b);
  if (peak >= startCompression) {
    const newPeak = 1 - (COMPRESS_D * COMPRESS_D) / (peak + COMPRESS_D - startCompression);
    const k = newPeak / peak;
    const s = 1 - 1 / (desaturation * (peak - newPeak) + 1);
    const vr = r * k;
    r = vr + (newPeak - vr) * s;
    const vg = g * k;
    g = vg + (newPeak - vg) * s;
    const vb = b * k;
    b = vb + (newPeak - vb) * s;
  }
  return (encodeSrgbByte(r) << 16) | (encodeSrgbByte(g) << 8) | encodeSrgbByte(b);
}
