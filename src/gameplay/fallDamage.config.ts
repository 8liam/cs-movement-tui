// Both derived from CS:GO's Mapper's Reference fall-damage formula collapsed
// into a linear function of impact speed — see fallDamage.ts for the derivation.
export const SAFE_FALL_SPEED = 585; // u/s; below this, zero damage
export const DAMAGE_PER_UNIT = 0.238125; // per u/s above the safe speed
