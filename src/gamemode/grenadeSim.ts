import { DECOY_CONFIG, FLASH_CONFIG, GRENADE_PHYSICS, THROW_CONFIG } from './gamemode.config';
import type { GamemodeEvent, GamemodeWorld, GrenadeKind, GrenadeState, PlayerId, Team, Vec3 } from './gamemode.types';
import { add, length, lerp, normalize, reflect, scale, vec } from './vec';

const DEG = Math.PI / 180;
const MAX_PITCH = 90 * DEG;

/** View direction raised by the throw pitch bias. Straight up/down stays as is. */
export function throwDirection(forward: Vec3): Vec3 {
  const f = normalize(forward);
  const h = Math.hypot(f.x, f.z);
  if (h === 0) return f;
  const pitch = Math.min(Math.atan2(f.y, h) + THROW_CONFIG.pitchBiasDeg * DEG, MAX_PITCH);
  const c = Math.cos(pitch);
  return vec((f.x / h) * c, Math.sin(pitch), (f.z / h) * c);
}

export interface LaunchParams {
  readonly id: number;
  readonly kind: GrenadeKind;
  readonly ownerId: PlayerId;
  readonly ownerTeam: Team;
  readonly eye: Vec3;
  readonly forward: Vec3;
  readonly velocity: Vec3;
  readonly time: number;
}

/** Spawn at the eye, along the biased view, plus the thrower's velocity (CS 1.6 wpn_flashbang.cpp:183-196). */
export function launchGrenade(p: LaunchParams): GrenadeState {
  const base = scale(throwDirection(p.forward), THROW_CONFIG.speed);
  return {
    id: p.id,
    kind: p.kind,
    ownerId: p.ownerId,
    ownerTeam: p.ownerTeam,
    pos: p.eye,
    vel: THROW_CONFIG.inheritVelocity ? add(base, p.velocity) : base,
    thrownAt: p.time,
    restingSince: null,
  };
}

/**
 * Advance one grenade by dt at absolute end time `time`. Semi-implicit Euler:
 * gravity first, then a swept point trace. A hit reflects the velocity, scales
 * it by the restitution and pushes the position off the surface; leftover time
 * is spent on further traces, up to GRENADE_PHYSICS.maxBouncesPerStep.
 */
export function advanceGrenade(
  g: GrenadeState,
  dt: number,
  time: number,
  world: GamemodeWorld,
): { grenade: GrenadeState; events: GamemodeEvent[] } {
  if (g.restingSince !== null) return { grenade: g, events: [] };
  const events: GamemodeEvent[] = [];
  let pos = g.pos;
  let vel = add(g.vel, vec(0, -GRENADE_PHYSICS.gravity * dt, 0));
  let remaining = dt;
  for (let i = 0; i < GRENADE_PHYSICS.maxBouncesPerStep && remaining > 0; i++) {
    const to = add(pos, scale(vel, remaining));
    const hit = world.trace(pos, to);
    if (hit.fraction >= 1 || hit.normal === null) {
      pos = to;
      break;
    }
    const n = hit.normal;
    pos = add(lerp(pos, to, hit.fraction), scale(n, GRENADE_PHYSICS.surfaceEpsilon));
    remaining *= 1 - hit.fraction;
    vel = scale(reflect(vel, n), GRENADE_PHYSICS.restitution);
    // Rest needs a floor and low speed; a grenade sliding down a wall keeps moving.
    if (n.y > GRENADE_PHYSICS.restMinNormalY && length(vel) < GRENADE_PHYSICS.restSpeed) {
      events.push({ type: 'grenadeRested', grenadeId: g.id, pos });
      return { grenade: { ...g, pos, vel: vec(0, 0, 0), restingSince: time }, events };
    }
    events.push({ type: 'grenadeBounced', grenadeId: g.id, pos });
  }
  return { grenade: { ...g, pos, vel }, events };
}

/** Flash: fixed fuse from the throw. Decoy: fuse from rest, or a lifetime cap if it never rests. */
export function shouldDetonate(g: GrenadeState, time: number): boolean {
  const age = time - g.thrownAt;
  if (g.kind === 'flash') return age >= FLASH_CONFIG.fuse;
  if (g.restingSince !== null && time - g.restingSince >= DECOY_CONFIG.fuseAfterRest) return true;
  return age >= DECOY_CONFIG.maxLifetime;
}
