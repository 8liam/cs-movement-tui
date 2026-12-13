// Strings and class names for the bottom-left health panel.

export const HEALTH_TEXT = {
  death: 'You died. Press R to respawn',
  label: 'Health',
} as const;

export const HEALTH_CLASS = {
  panel: 'hud-panel hud-health',
  icon: 'hud-health-icon',
  value: 'hud-health-value',
  bar: 'hud-health-bar',
  fill: 'hud-health-fill',
  death: 'hud-death',
  hit: 'is-hit',
  low: 'is-low',
} as const;

/** Keyframes names in hud.css for the hit flash (normal, reduced motion); their end clears the hit class. */
export const HEALTH_HIT_ANIMATIONS: readonly string[] = ['hud-health-hit', 'hud-health-hit-still'];
