import type { GamemodeEvent, GamemodeState, PlayerId } from '../gamemode';
import { FALL_DAMAGE_PHASES } from './chasemod.config';

const hurtPhases: ReadonlySet<string> = new Set(FALL_DAMAGE_PHASES);

/**
 * Apply fall damage to one player between rule steps. The pure rules have no
 * world damage, so the match edits their state here: HP drops with a
 * playerDamaged event, and at zero the player dies; both carry no attacker. The rules' own win check sees the death on the
 * next step. Dead players, and phases outside FALL_DAMAGE_PHASES, take none.
 */
export function applyFallDamage(state: GamemodeState, id: PlayerId, damage: number): { state: GamemodeState; events: GamemodeEvent[] } {
  const p = state.players.find((q) => q.id === id);
  if (p === undefined || !p.alive || damage <= 0 || !hurtPhases.has(state.phase.kind)) return { state, events: [] };
  const hp = Math.max(0, p.hp - damage);
  const players = state.players.map((q) => (q.id === id ? { ...q, hp, alive: hp > 0 } : q));
  const events: GamemodeEvent[] = [{ type: 'playerDamaged', playerId: id, attackerId: null, damage, hp }];
  if (hp === 0) events.push({ type: 'playerKilled', playerId: id, attackerId: null });
  return { state: { ...state, players }, events };
}
