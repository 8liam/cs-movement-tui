// Small drawing helpers shared by the HUD components.
import { type Frame, type Rect, type StyleInput, text, widthOf } from 'tui';

/** Draws `value` centred on column `cx` of row `y`, clipped to `rect`. */
export function textCentered(frame: Frame, rect: Rect, cx: number, y: number, value: string, style: StyleInput): void {
  if (y < rect.y || y >= rect.y + rect.rows) return;
  const x = Math.round(cx - Number(widthOf(value)) / 2);
  text(frame, Math.max(rect.x, x), y, value, style, rect);
}

/** Draws `value` ending at column `right` (exclusive) on row `y`. */
export function textRight(frame: Frame, rect: Rect, right: number, y: number, value: string, style: StyleInput): void {
  if (y < rect.y || y >= rect.y + rect.rows) return;
  text(frame, Math.max(rect.x, right - Number(widthOf(value))), y, value, style, rect);
}

/** Parses '#rrggbb' (or '#rgb') to 0xrrggbb; null when it is not a hex colour. */
export function parseHexColor(value: string): number | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  const hex = m?.[1];
  if (hex === undefined) return null;
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  return Number.parseInt(full, 16);
}

/** Mixes two 0xrrggbb colours: t 0 is `a`, 1 is `b`. */
export function mixRgb(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ch = (shift: number): number => {
    const x = (a >> shift) & 0xff;
    const y = (b >> shift) & 0xff;
    return Math.round(x + (y - x) * k) & 0xff;
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
