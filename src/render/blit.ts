// Puts a framebuffer on the terminal as half-block pixels via tui's drawShader, which keeps
// colours at 32 levels a channel in a fixed style table, so a full frame adds no styles.
import { drawShader, type Frame, type Rect } from 'tui';
import type { Framebuffer } from './render.types';

const EMPTY: Framebuffer = { width: 0, height: 0, color: new Uint32Array(0), depth: new Float32Array(0) };

// One module-level shade function reads the current framebuffer, so a blit allocates nothing.
let current: Framebuffer = EMPTY;

function shadeCurrent(x: number, y: number): number {
  const fb = current;
  if (x >= fb.width || y >= fb.height) return 0;
  return fb.color[y * fb.width + x] ?? 0;
}

/** Draws fb with pixel (x, y) in cell (rect.x + x, rect.y + floor(y / 2)), clipped to rect and fb. */
export function blitFramebuffer(frame: Frame, rect: Rect, fb: Framebuffer): void {
  current = fb;
  const columns = Math.min(rect.columns, fb.width);
  const rows = Math.min(rect.rows, Math.ceil(fb.height / 2));
  if (columns > 0 && rows > 0) drawShader(frame, { x: rect.x, y: rect.y, columns, rows }, shadeCurrent);
  current = EMPTY;
}
