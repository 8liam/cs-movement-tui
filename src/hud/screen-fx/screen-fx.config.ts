// Full-screen tints applied to the framebuffer before it is blitted.

export const SCREEN_FX = {
  flashColor: 0xffffff,
  vignetteColor: 0xb00000,
  blackoutColor: 0x000000,
  frostColor: 0x9fd8ff,
  /** Frost tint strength at full frost; the scene stays readable under it. */
  frostMax: 0.55,
  /** Distance from centre (0 centre, 1 corner) where the vignette starts. */
  vignetteInner: 0.35,
  /** Below this the overlay is skipped. */
  minAmount: 0.002,
} as const;
