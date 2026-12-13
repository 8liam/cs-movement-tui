// Crosshair settings are CSS pixels at desktop size; a terminal framebuffer is
// a few hundred pixels across, so they scale down to framebuffer pixels.

export const CROSSHAIR_SCALE = {
  /** Framebuffer pixels per CSS pixel of the CS crosshair settings. */
  pixelsPerCssPixel: 0.5,
  /** Smallest arm length and thickness, framebuffer pixels. */
  min: 1,
  outlineColor: 0x000000,
  /** Used when settings.crosshair.color is not a hex colour. */
  fallbackColor: 0x00ff00,
} as const;
