import { KNIFE_CONFIG } from './gamemode.config';
import type { GamemodeEvent, GamemodeState, KnifeAttack, PlayerId, PlayerState, RejectReason } from './gamemode.types';
import { isFrozen } from './effects';
import { distance } from './vec';

/**
 * Why a swing cannot happen at all. A rejected swing does not charge the cooldown.
 * Ts can never swing (they carry a knife they cannot use). Frozen CTs cannot swing,
 * whether from the round-start freeze or a decoy: fixes Roblox HealthManager.luau:85-114.
 */
export function swingBlocker(state: GamemodeState, p: PlayerState, cooldownSlack = 0): RejectReason | null {
  if (!p.alive) return 'dead';
  if (p.team !== 'ct') return 'wrongTeam';
  if (state.phase.kind !== 'active') return 'phase';
  if (isFrozen(state, p)) return 'frozen';
  if (state.time < p.nextKnifeAt - cooldownSlack) return 'cooldown';
  return null;
}

/**
 * Resolve one knife input. A valid swing charges its cooldown, hit or miss.
 * The caller does hit detection and passes the target; this checks it is a live T in range.
 * A viewmodel-paced swing gets KNIFE_CONFIG.viewmodelSlack on the cooldown check.
 */
export function resolveKnife(
  state: GamemodeState,
  attackerId: PlayerId,
  attack: KnifeAttack,
  targetId: PlayerId | null,
  viewmodelPaced = false,
): { players: PlayerState[]; events: GamemodeEvent[] } {
  const players = [...state.players];
  const ai = players.findIndex((p) => p.id === attackerId);
  const attacker = players[ai];
  if (attacker === undefined) return { players, events: [] };
  const blocked = swingBlocker(state, attacker, viewmodelPaced ? KNIFE_CONFIG.viewmodelSlack : 0);
  if (blocked !== null) {
    return { players, events: [{ type: 'actionRejected', playerId: attackerId, action: 'knife', reason: blocked }] };
  }
  players[ai] = { ...attacker, nextKnifeAt: state.time + KNIFE_CONFIG.cooldown[attack] };
  const events: GamemodeEvent[] = [{ type: 'knifeSwing', playerId: attackerId, attack }];
  if (targetId === null) return { players, events };

  const vi = players.findIndex((p) => p.id === targetId);
  const victim = players[vi];
  if (victim === undefined || !victim.alive || victim.team !== 't') {
    events.push({ type: 'actionRejected', playerId: attackerId, action: 'knife', reason: 'invalidTarget' });
    return { players, events };
  }
  if (distance(attacker.origin, victim.origin) > KNIFE_CONFIG.maxRange) {
    events.push({ type: 'actionRejected', playerId: attackerId, action: 'knife', reason: 'outOfRange' });
    return { players, events };
  }
  if (state.time < victim.knifeImmuneUntil) {
    events.push({ type: 'actionRejected', playerId: attackerId, action: 'knife', reason: 'immune' });
    return { players, events };
  }
  const hp = Math.max(0, victim.hp - KNIFE_CONFIG.damage);
  players[vi] = { ...victim, hp, alive: hp > 0, knifeImmuneUntil: state.time + KNIFE_CONFIG.hitImmunity };
  events.push({ type: 'playerDamaged', playerId: victim.id, attackerId, damage: KNIFE_CONFIG.damage, hp });
  if (hp === 0) events.push({ type: 'playerKilled', playerId: victim.id, attackerId });
  return { players, events };
}
