// Arrows on an ellipse around the crosshair pointing at whoever hit you (down for a fall).
import { type Frame, type Rect, text } from 'tui';
import { DAMAGE_LAYOUT, DAMAGE_STYLE } from './damage.config';
import type { DamageModel } from './damage.types';

const DEG = Math.PI / 180;
const SECTOR = 360 / DAMAGE_LAYOUT.arrows.length;

export function drawDamageArcs(frame: Frame, rect: Rect, model: DamageModel): void {
  const cx = rect.x + Math.floor(rect.columns / 2);
  const cy = rect.y + Math.floor(rect.rows / 2);
  for (const arc of model.arcs) {
    if (arc.opacity <= 0) continue;
    const x = Math.round(cx + Math.sin(arc.angle * DEG) * DAMAGE_LAYOUT.radiusColumns);
    const y = Math.round(cy - Math.cos(arc.angle * DEG) * DAMAGE_LAYOUT.radiusRows);
    const sector = ((Math.round(arc.angle / SECTOR) % DAMAGE_LAYOUT.arrows.length) + DAMAGE_LAYOUT.arrows.length) % DAMAGE_LAYOUT.arrows.length;
    const glyph = DAMAGE_LAYOUT.arrows[sector] ?? DAMAGE_LAYOUT.arrows[0];
    if (y < rect.y || y >= rect.y + rect.rows) continue;
    text(frame, x, y, glyph, arc.opacity < DAMAGE_LAYOUT.dimBelow ? DAMAGE_STYLE.faint : DAMAGE_STYLE.strong, rect);
  }
}
