import { DECOY_CONFIG, FLASH_CONFIG, PLAYER_CONFIG } from './gamemode.config';
import type {
  FlashEffect,
  GamemodeEvent,
  GamemodeState,
  GamemodeWorld,
  GrenadeState,
  PlayerState,
  Vec3,
} from './gamemode.types';
import { add, distance, dot, normalize, sub, vec } from './vec';

/**
 * Grenade effects only ever land on CTs. The owner check is separate on purpose:
 * it keeps the thrower immune even if team rules change. Fixes Roblox
 * GrenadeServer.luau:122, which hit every player including Ts and the thrower.
 */
export const isGrenadeTarget = (p: PlayerState, grenade: GrenadeState): boolean =>
  p.alive && p.team === 'ct' && p.id !== grenade.ownerId;

/** Round-start freeze (phase) or decoy freeze. Ts are never frozen. */
export function isFrozen(state: GamemodeState, p: PlayerState): boolean {
  if (p.team !== 'ct') return false;
  return state.phase.kind === 'freeze' || p.decoyFrozenUntil > state.time;
}

/** White-out 0..1 at `time`: full during hold, then linear fade. */
export function flashIntensityAt(effect: FlashEffect | null, time: number): number {
  if (effect === null || time >= effect.fadeUntil) return 0;
  if (time <= effect.holdUntil) return effect.intensity;
  const span = effect.fadeUntil - effect.holdUntil;
  return span <= 0 ? 0 : (effect.intensity * (effect.fadeUntil - time)) / span;
}

/**
 * CS 1.6 style flash (combat.cpp:101-163): line of sight from the pop to the eye,
 * linear distance falloff, facing picks the full or back-turned curve.
 * Returns null when the player is out of range or occluded.
 */
export function computeFlash(
  p: PlayerState,
  pos: Vec3,
  time: number,
  world: GamemodeWorld,
): FlashEffect | null {
  const d = distance(pos, p.eye);
  if (d > FLASH_CONFIG.radius) return null;
  if (FLASH_CONFIG.requireLos && world.trace(pos, p.eye).fraction < 1) return null;
  const falloff = 1 - d / FLASH_CONFIG.radius;
  const facing = d === 0 || dot(p.forward, normalize(sub(pos, p.eye))) >= 0;
  const curve = facing ? FLASH_CONFIG.facing : FLASH_CONFIG.away;
  const holdUntil = time + curve.hold * falloff;
  return { intensity: curve.intensity, holdUntil, fadeUntil: holdUntil + curve.fade * falloff };
}

/** A second flash extends hold and fade and keeps the stronger peak (CS 1.6 combat.cpp:148-163). */
export function mergeFlash(current: FlashEffect | null, next: FlashEffect, time: number): FlashEffect {
  if (current === null || time >= current.fadeUntil) return next;
  return {
    intensity: Math.max(flashIntensityAt(current, time), next.intensity),
    holdUntil: Math.max(current.holdUntil, next.holdUntil),
    fadeUntil: Math.max(current.fadeUntil, next.fadeUntil),
  };
}

/** Hull centre: the point the decoy radius is measured to. */
export const hullCentre = (p: PlayerState): Vec3 => add(p.origin, vec(0, PLAYER_CONFIG.hullCentreHeight, 0));

/** Decoy reaches a CT when the hull centre is within the radius, inclusive. No LOS (user rule). */
export function inDecoyRadius(p: PlayerState, pos: Vec3, world: GamemodeWorld): boolean {
  const centre = hullCentre(p);
  if (distance(pos, centre) > DECOY_CONFIG.radius) return false;
  return !DECOY_CONFIG.requireLos || world.trace(pos, centre).fraction >= 1;
}

/** Apply a detonation to every player. Players are visited in state order (sorted by id). */
export function resolveDetonation(
  players: readonly PlayerState[],
  grenade: GrenadeState,
  time: number,
  world: GamemodeWorld,
): { players: PlayerState[]; events: GamemodeEvent[] } {
  const events: GamemodeEvent[] = [];
  const next = players.map((p) => {
    if (!isGrenadeTarget(p, grenade)) return p;
    if (grenade.kind === 'flash') {
      const effect = computeFlash(p, grenade.pos, time, world);
      if (effect === null) return p;
      const merged = mergeFlash(p.flash, effect, time);
      events.push({ type: 'playerFlashed', playerId: p.id, grenadeId: grenade.id, effect: merged });
      return { ...p, flash: merged };
    }
    if (!inDecoyRadius(p, grenade.pos, world)) return p;
    // Re-freeze resets the timer, it never stacks (ceLoFaN hidenseek.sp:1782-1797).
    const until = time + DECOY_CONFIG.freezeTime;
    events.push({ type: 'playerFrozen', playerId: p.id, grenadeId: grenade.id, until });
    return { ...p, decoyFrozenUntil: until };
  });
  return { players: next, events };
}
