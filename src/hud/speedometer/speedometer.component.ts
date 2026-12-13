// Live horizontal speed, bottom centre, with the takeoff speed in brackets under it.
import type { Frame, Rect } from 'tui';
import { textCentered } from '../hud-draw';
import { SPEEDOMETER, SPEEDOMETER_STYLE } from './speedometer.config';
import type { SpeedometerModel } from './speedometer.types';

export function drawSpeedometer(frame: Frame, rect: Rect, model: SpeedometerModel): void {
  if (!model.visible) return;
  const cx = rect.x + rect.columns / 2;
  const y = rect.y + rect.rows - 1 - Math.round(rect.rows * SPEEDOMETER.bottomFraction);
  textCentered(frame, rect, cx, y, String(Math.round(model.speed)), model.perfect ? SPEEDOMETER_STYLE.perfect : SPEEDOMETER_STYLE.speed);
  if (model.takeoff !== null) textCentered(frame, rect, cx, y + 1, `(${Math.round(model.takeoff)})`, SPEEDOMETER_STYLE.takeoff);
}
