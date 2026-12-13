// CS-style crosshair (size, thickness, gap, outline, dot, T-style) drawn into
// the full-resolution framebuffer, like the web CrosshairRenderer drew on its canvas.
import type { Framebuffer } from '../../render/render.types';
import { parseHexColor } from '../hud-draw';
import { CROSSHAIR_SCALE } from './crosshair.config';
import type { CrosshairModel } from './crosshair.types';

type Box = readonly [x: number, y: number, w: number, h: number];

function fillRect(fb: Framebuffer, [x, y, w, h]: Box, color: number): void {
  const x0 = Math.max(0, Math.round(x));
  const y0 = Math.max(0, Math.round(y));
  const x1 = Math.min(fb.width, Math.round(x + w));
  const y1 = Math.min(fb.height, Math.round(y + h));
  for (let py = y0; py < y1; py++) fb.color.fill(color, py * fb.width + x0, py * fb.width + Math.max(x0, x1));
}

export function drawCrosshair(fb: Framebuffer, model: CrosshairModel): void {
  if (!model.visible) return;
  const ch = model.settings;
  const k = fb.height / CROSSHAIR_SCALE.referenceHeight;
  const px = (v: number): number => Math.max(CROSSHAIR_SCALE.min, Math.round(v * k));
  const size = px(ch.size);
  const t = px(ch.thickness);
  const gap = Math.round(ch.gap * k);
  const cx = Math.floor(fb.width / 2);
  const cy = Math.floor(fb.height / 2);
  const half = Math.floor(t / 2);

  const arms: Box[] = [
    [cx + gap + 1, cy - half, size, t],
    [cx - gap - size, cy - half, size, t],
    [cx - half, cy + gap + 1, t, size],
  ];
  if (!ch.tStyle) arms.push([cx - half, cy - gap - size, t, size]);
  if (ch.dot) arms.push([cx - half, cy - half, t, t]);

  const color = parseHexColor(ch.color) ?? CROSSHAIR_SCALE.fallbackColor;
  if (ch.outline && k >= CROSSHAIR_SCALE.outlineMinPixels) for (const [x, y, w, h] of arms) fillRect(fb, [x - 1, y - 1, w + 2, h + 2], CROSSHAIR_SCALE.outlineColor);
  for (const arm of arms) fillRect(fb, arm, color);
}
