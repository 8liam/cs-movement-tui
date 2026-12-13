// Direction arcs around the crosshair, drawn in cells. Timing and peaks are
// ui/DamageHud.config (DAMAGE_ARC, DAMAGE_VIGNETTE), shared with the web port.

export const DAMAGE_LAYOUT = {
  /** Ellipse the arcs sit on around the screen centre, cells. Rows are about twice as tall. */
  radiusColumns: 9,
  radiusRows: 4,
  /** Eight arrows clockwise from up, one per 45°. */
  arrows: ['▲', '◥', '▶', '◢', '▼', '◣', '◀', '◤'],
  /** Opacity under which an arc draws dim. */
  dimBelow: 0.5,
} as const;

export const DAMAGE_STYLE = {
  strong: { fg: '#ff3b3b', bold: true },
  faint: { fg: '#a02020' },
} as const;
