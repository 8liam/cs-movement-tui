import { type Frame, type Rect, text } from 'tui';
import { FPS_COUNTER, FPS_STYLE } from './fps.config';
import type { FpsModel } from './fps.types';

/** Top-left frame rate readout. */
export function drawFps(frame: Frame, rect: Rect, model: FpsModel): void {
  if (!model.visible || model.text === '') return;
  text(frame, rect.x + FPS_COUNTER.margin, rect.y, ` ${model.text} `, FPS_STYLE, rect);
}
