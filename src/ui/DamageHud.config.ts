// Tuning for the damage vignette, direction arcs and health flash.

export const DAMAGE_VIGNETTE = {
  /** Peak opacity for the smallest hit, so a 1 HP scrape still reads. */
  minPeak: 0.35,
  /** Damage (HP) at or above which the vignette hits full opacity. */
  fullAt: 50,
  /** Seconds the vignette holds its peak before fading. */
  hold: 0.12,
  /** Seconds from peak to gone after the hold. */
  fade: 0.7,
} as const;

export const DAMAGE_ARC = {
  /** Seconds an arc stays at full strength, then its fade time. */
  hold: 0.9,
  fade: 0.6,
  /** Arcs alive at once; the oldest is dropped first. */
  max: 4,
  /** Rotation, in degrees clockwise from screen-up, for the fall indicator. */
  fallAngle: 180,
} as const;

export const HEALTH_FX = {
  /** Below this HP the health readout pulses red. */
  lowHp: 20,
  maxHp: 100,
} as const;

export const DAMAGE_CLASS = {
  root: 'hud-damage',
  vignette: 'hud-damage-vignette',
  arc: 'hud-damage-arc',
  arcFall: 'hud-damage-arc--fall',
} as const;
