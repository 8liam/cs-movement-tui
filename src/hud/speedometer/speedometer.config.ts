// Speedometer look and timing, from the web Hud.ts and style.css.

export const SPEEDOMETER = {
  /** Green flash after a perfect bhop takeoff, ms. */
  perfectFlashMs: 350,
  /** Row of the live speed, as a fraction of the screen from the bottom (web: bottom 12%). */
  bottomFraction: 0.12,
} as const;

export const SPEEDOMETER_STYLE = {
  speed: { fg: '#ffffff', bold: true },
  perfect: { fg: '#4ade80', bold: true },
  takeoff: { fg: '#c8c8c8' },
} as const;
