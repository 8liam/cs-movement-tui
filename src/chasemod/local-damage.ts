import type { PlayerId } from '../gamemode';
import type { DamageSource } from '../ui/DamageHud.types';

/** Ground position (x/z) of a player, or null if no controller is known for it. */
type PositionOf = (id: PlayerId) => { readonly x: number; readonly z: number } | null;

/**
 * The local player took a hit: damage, HP left, and its cause. An attack
 * carries where the attacker stood (x/z), or null once they are gone.
 */
export type LocalDamage =
  | { readonly cause: 'fall'; readonly damage: number; readonly hp: number }
  | { readonly cause: 'attack'; readonly damage: number; readonly hp: number; readonly from: { readonly x: number; readonly z: number } | null };

/** Turn a rules damage event into a local hit. A null attacker is world damage, which the match only deals for falls. */
export function localDamageOf(
  e: { readonly attackerId: PlayerId | null; readonly damage: number; readonly hp: number },
  positionOf: PositionOf,
): LocalDamage {
  if (e.attackerId === null) return { cause: 'fall', damage: e.damage, hp: e.hp };
  return { cause: 'attack', damage: e.damage, hp: e.hp, from: positionOf(e.attackerId) };
}

/** Where the HUD points for a local hit: down for a fall, at the attacker, or nowhere if they are gone. */
export function damageSourceOf(hit: LocalDamage): DamageSource {
  if (hit.cause === 'fall') return { kind: 'fall' };
  return hit.from === null ? { kind: 'unknown' } : { kind: 'attacker', position: hit.from };
}
