import { LOADOUT, PLAYER_CONFIG, THROW_CONFIG } from './gamemode.config';
import type {
  GamemodeEvent,
  GamemodeState,
  GamemodeWorld,
  GrenadeKind,
  PhaseState,
  PlayerId,
  PlayerInput,
  PlayerState,
  RejectReason,
  StepInputs,
  StepResult,
} from './gamemode.types';
import { resolveDetonation } from './effects';
import { advanceGrenade, launchGrenade, shouldDetonate } from './grenadeSim';
import { resolveKnife } from './knife';
import { advancePhase, checkWin, endRound } from './roundMachine';
import { pickJoinTeam } from './teams';
import { ZERO, vec } from './vec';

export function createGamemodeState(): GamemodeState {
  return {
    time: 0,
    round: 0,
    phase: { kind: 'waiting' },
    players: [],
    grenades: [],
    nextGrenadeId: 1,
    nextJoinSeq: 1,
    scores: { t: 0, ct: 0 },
    tWinStreak: 0,
    lastResult: null,
  };
}

const byId = (a: PlayerState, b: PlayerState): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Join on the smaller team (ties to CT). Outside waiting the player spectates
 * until the next round: no respawn mid-round (report section 3, rule 7).
 */
export function addPlayer(state: GamemodeState, id: PlayerId): GamemodeState {
  if (state.players.some((p) => p.id === id)) return state;
  const team = pickJoinTeam(state.players);
  const player: PlayerState = {
    id,
    team,
    joinSeq: state.nextJoinSeq,
    alive: state.phase.kind === 'waiting',
    hp: PLAYER_CONFIG.maxHp,
    origin: ZERO,
    eye: vec(0, PLAYER_CONFIG.hullCentreHeight, 0),
    forward: vec(0, 0, 1),
    velocity: ZERO,
    inventory: { ...LOADOUT[team] },
    decoyFrozenUntil: 0,
    flash: null,
    nextKnifeAt: 0,
    knifeImmuneUntil: 0,
  };
  return { ...state, nextJoinSeq: state.nextJoinSeq + 1, players: [...state.players, player].sort(byId) };
}

/** Leaving counts as dying, so the win check sees it this step (Roblox RoundManager.luau:127-134). */
export function removePlayer(state: GamemodeState, id: PlayerId): StepResult {
  const next = { ...state, players: state.players.filter((p) => p.id !== id) };
  const result = checkWin(next);
  return result === null ? { state: next, events: [] } : endRound(next, result);
}

const applyPose = (p: PlayerState, input: PlayerInput | undefined): PlayerState =>
  input === undefined
    ? p
    : { ...p, origin: input.origin, eye: input.eye, forward: input.forward, velocity: input.velocity };

/** Whether the rules take a grenade throw in this phase. */
export function throwPhaseOpen(phase: PhaseState): boolean {
  return phase.kind === 'active' || (phase.kind === 'freeze' && THROW_CONFIG.allowDuringFreeze);
}

function throwBlocker(state: GamemodeState, p: PlayerState, kind: GrenadeKind): RejectReason | null {
  if (!p.alive) return 'dead';
  if (p.team !== 't') return 'wrongTeam';
  if (!throwPhaseOpen(state.phase)) return 'phase';
  if (p.inventory[kind] <= 0) return 'noAmmo';
  return null;
}

function resolveThrow(state: GamemodeState, id: PlayerId, kind: GrenadeKind): StepResult {
  const idx = state.players.findIndex((p) => p.id === id);
  const p = state.players[idx];
  if (p === undefined) return { state, events: [] };
  const blocked = throwBlocker(state, p, kind);
  if (blocked !== null) {
    return { state, events: [{ type: 'actionRejected', playerId: id, action: 'throw', reason: blocked }] };
  }
  const grenade = launchGrenade({
    id: state.nextGrenadeId,
    kind,
    ownerId: id,
    ownerTeam: p.team,
    eye: p.eye,
    forward: p.forward,
    velocity: p.velocity,
    time: state.time,
  });
  const players = [...state.players];
  players[idx] = { ...p, inventory: { ...p.inventory, [kind]: p.inventory[kind] - 1 } };
  return {
    state: { ...state, players, grenades: [...state.grenades, grenade], nextGrenadeId: state.nextGrenadeId + 1 },
    events: [{ type: 'grenadeThrown', grenadeId: grenade.id, kind, ownerId: id }],
  };
}

function advanceGrenades(state: GamemodeState, dt: number, world: GamemodeWorld): StepResult {
  const events: GamemodeEvent[] = [];
  let players = state.players;
  const grenades = [];
  for (const g of state.grenades) {
    // A grenade thrown this step starts moving next step.
    const moved = g.thrownAt === state.time ? { grenade: g, events: [] } : advanceGrenade(g, dt, state.time, world);
    events.push(...moved.events);
    if (!shouldDetonate(moved.grenade, state.time)) {
      grenades.push(moved.grenade);
      continue;
    }
    const { pos, kind, id } = moved.grenade;
    events.push({ type: 'grenadeDetonated', grenadeId: id, kind, pos });
    const resolved = resolveDetonation(players, moved.grenade, state.time, world);
    players = resolved.players;
    events.push(...resolved.events);
  }
  return { state: { ...state, players, grenades }, events };
}

/**
 * Advance the game by dt. Pure: same state, dt, inputs and world give the same result.
 * Use a fixed dt that is exact in binary (1/64) so client and server stay bit-identical.
 *
 * Order inside a step, all evaluated at the new time:
 * 1. clock, 2. phase timers (freeze release, round end, next round),
 * 3. poses, 4. knife then throw per player in id order, before this step's detonations,
 * 5. grenade flight and detonation (a grenade thrown this step moves from the next one),
 * 6. win check.
 */
export function step(state: GamemodeState, dt: number, inputs: StepInputs, world: GamemodeWorld): StepResult {
  const events: GamemodeEvent[] = [];
  let s: GamemodeState = { ...state, time: state.time + dt };

  const phased = advancePhase(s);
  s = phased.state;
  events.push(...phased.events);

  s = { ...s, players: s.players.map((p) => applyPose(p, inputs[p.id])) };

  const ids = s.players.map((p) => p.id);
  for (const id of ids) {
    const input = inputs[id];
    if (input?.knife !== undefined) {
      const k = resolveKnife(s, id, input.knife.attack, input.knife.targetId, input.knife.viewmodelPaced === true);
      s = { ...s, players: k.players };
      events.push(...k.events);
    }
    if (input?.throw !== undefined) {
      const t = resolveThrow(s, id, input.throw);
      s = t.state;
      events.push(...t.events);
    }
  }

  const flown = advanceGrenades(s, dt, world);
  s = flown.state;
  events.push(...flown.events);

  const result = checkWin(s);
  if (result !== null) {
    const ended = endRound(s, result);
    s = ended.state;
    events.push(...ended.events);
  }
  return { state: s, events };
}
