import { type Frame, type Rect, text } from 'tui';
import { DEBUG_INFO, DEBUG_STYLE } from './debug-info.config';
import type { DebugInfoModel } from './debug-info.types';

/** Position, velocity and movement state above the health panel (web: showDebug). */
export function drawDebugInfo(frame: Frame, rect: Rect, m: DebugInfoModel): void {
  if (!m.visible) return;
  const v3 = (v: DebugInfoModel['origin']): string => `${v.x.toFixed(0)} ${v.y.toFixed(0)} ${v.z.toFixed(0)}`;
  const flags = [m.onGround ? 'ground' : 'air', m.surfing ? 'surf' : '', m.onLadder ? 'ladder' : '', m.ducked ? 'duck' : '']
    .filter(Boolean)
    .join(' ');
  const y = rect.y + rect.rows - 3 - DEBUG_INFO.margin;
  text(frame, rect.x + DEBUG_INFO.margin, y, ` pos ${v3(m.origin)} · vel ${v3(m.velocity)} · ${flags} `, DEBUG_STYLE, rect);
}
