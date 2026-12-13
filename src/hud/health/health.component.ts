// Health readout and bar, bottom left, plus the death prompt in the middle.
import { type Frame, type Rect, text } from 'tui';
import { HEALTH_FX } from '../../ui/DamageHud.config';
import { isLowHealth } from '../../ui/damage-math';
import { HEALTH_TEXT } from '../../ui/HealthHud.config';
import { textCentered } from '../hud-draw';
import { HEALTH_LAYOUT, HEALTH_STYLE } from './health.config';
import type { HealthModel } from './health.types';

export function drawHealth(frame: Frame, rect: Rect, model: HealthModel): void {
  if (!model.visible) return;
  const hp = Math.max(0, Math.min(HEALTH_FX.maxHp, Math.round(model.hp)));
  const low = isLowHealth(hp);
  const hit = model.hitAge < HEALTH_LAYOUT.hitFlash;
  const y = rect.y + rect.rows - 1 - HEALTH_LAYOUT.margin;
  const style = hit ? HEALTH_STYLE.hit : low ? HEALTH_STYLE.low : HEALTH_STYLE.normal;
  let x = text(frame, rect.x + HEALTH_LAYOUT.margin, y, ` ${HEALTH_LAYOUT.icon} ${String(hp).padStart(3)} `, style, rect);
  const filled = Math.round((hp / HEALTH_FX.maxHp) * HEALTH_LAYOUT.barCells);
  const bar = HEALTH_LAYOUT.barFull.repeat(filled) + HEALTH_LAYOUT.barEmpty.repeat(HEALTH_LAYOUT.barCells - filled);
  x = text(frame, x, y, bar + ' ', low ? HEALTH_STYLE.barLow : HEALTH_STYLE.bar, rect);
  if (model.dead) textCentered(frame, rect, rect.x + rect.columns / 2, rect.y + Math.floor(rect.rows / 2) + 2, ` ${HEALTH_TEXT.death} `, HEALTH_STYLE.death);
}
