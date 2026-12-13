// Crosshair settings are CSS pixels on the web game's screen. They scale by
// framebuffer height against a 1080p screen, so the crosshair keeps the same
// share of the view as in the browser instead of filling a dozen cells.

export const CROSSHAIR_SCALE = {
  /** Screen height the CS crosshair settings are sized for, CSS pixels. */
  referenceHeight: 1080,
  /** Smallest arm length and thickness, framebuffer pixels. */
  min: 1,
  /** The 1 px outline is drawn only once it scales to at least this many framebuffer pixels. */
  outlineMinPixels: 0.5,
  outlineColor: 0x000000,
  /** Used when settings.crosshair.color is not a hex colour. */
  fallbackColor: 0x00ff00,
} as const;
