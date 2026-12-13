// CS:GO's own Mapper's Reference gives fall damage (128-tick, running off a
// ledge) as `damage = 9.525*sqrt(height) - 139.25`, zero below ~214 units of
// fall height. Since v = sqrt(2*GRAVITY*height) and this library's
// GRAVITY (800) matches Source's sv_gravity, substituting
// height = v^2 / (2*800) collapses that into a plain linear function of
// impact speed — convenient since the sandbox tracks velocity, not height.
import { SAFE_FALL_SPEED, DAMAGE_PER_UNIT } from './fallDamage.config';

export function fallDamageFor(impactSpeed: number): number {
  return Math.min(100, Math.max(0, impactSpeed - SAFE_FALL_SPEED) * DAMAGE_PER_UNIT);
}
