// Bottom-left health panel. Strings come from ui/HealthHud.config (shared with the web port).

export const HEALTH_LAYOUT = {
  /** Cells between the panel and the screen edge. */
  margin: 1,
  icon: '✚',
  barCells: 10,
  barFull: '█',
  barEmpty: '░',
  /** Seconds the readout shows red after a hit (web: hud-health-hit animation). */
  hitFlash: 0.35,
} as const;

export const HEALTH_STYLE = {
  normal: { fg: '#f2f2f2', bg: '#16181d', bold: true },
  low: { fg: '#ff5a5a', bg: '#16181d', bold: true },
  hit: { fg: '#ffffff', bg: '#a01818', bold: true },
  bar: { fg: '#e6e6e6', bg: '#16181d' },
  barLow: { fg: '#ff5a5a', bg: '#16181d' },
  death: { fg: '#ffffff', bg: '#5a0c0c', bold: true },
} as const;
