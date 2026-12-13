// Flash white-out, CT blackout, decoy frost and damage vignette, mixed straight into the framebuffer.
import type { Framebuffer } from '../../render/render.types';
import { mixRgb } from '../hud-draw';
import { SCREEN_FX } from './screen-fx.config';
import type { ScreenFxModel } from './screen-fx.types';

function tint(color: Uint32Array, to: number, amount: number): void {
  if (amount <= SCREEN_FX.minAmount) return;
  for (let i = 0; i < color.length; i++) color[i] = mixRgb(color[i] ?? 0, to, amount);
}

export function applyScreenFx(fb: Framebuffer, model: ScreenFxModel): void {
  const { width, height, color } = fb;
  if (model.blackout) color.fill(SCREEN_FX.blackoutColor);
  else tint(color, SCREEN_FX.frostColor, model.frost * SCREEN_FX.frostMax);
  if (model.vignette > SCREEN_FX.minAmount) {
    const hx = width / 2;
    const hy = height / 2;
    const span = 1 - SCREEN_FX.vignetteInner;
    for (let y = 0; y < height; y++) {
      const dy = (y + 0.5 - hy) / hy;
      for (let x = 0; x < width; x++) {
        const dx = (x + 0.5 - hx) / hx;
        const d = Math.min(1, Math.sqrt((dx * dx + dy * dy) / 2));
        const edge = (d - SCREEN_FX.vignetteInner) / span;
        if (edge <= 0) continue;
        const i = y * width + x;
        color[i] = mixRgb(color[i] ?? 0, SCREEN_FX.vignetteColor, model.vignette * edge * edge);
      }
    }
  }
  tint(color, SCREEN_FX.flashColor, model.flash);
}
