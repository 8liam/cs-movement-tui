import { LOADOUT, PLAYER_CONFIG, ROUND_CONFIG } from './gamemode.config';
import type { GamemodeEvent, GamemodeState, Phase, PlayerState, RoundResult, SwapReason } from './gamemode.types';
import { countTeam, rebalance, swapAfterRound, swapTeams } from './teams';

type Transition = { state: GamemodeState; events: GamemodeEvent[] };

const phaseEvent = (from: Phase, to: Phase): GamemodeEvent => ({ type: 'phaseChanged', from, to });

const respawn = (p: PlayerState): PlayerState => ({
  ...p,
  alive: true,
  hp: PLAYER_CONFIG.maxHp,
  inventory: { ...LOADOUT[p.team] },
  decoyFrozenUntil: 0,
  flash: null,
  nextKnifeAt: 0,
  knifeImmuneUntil: 0,
});

export const canStartRound = (state: GamemodeState): boolean => state.players.length >= ROUND_CONFIG.minPlayers;

/** Apply a pending swap, rebalance, respawn everyone, clear grenades, freeze CTs. */
export function startRound(state: GamemodeState, swap: SwapReason | null): Transition {
  const from = state.phase.kind;
  if (!canStartRound(state)) {
    const waiting: GamemodeState = { ...state, phase: { kind: 'waiting' }, grenades: [] };
    return { state: waiting, events: from === 'waiting' ? [] : [phaseEvent(from, 'waiting')] };
  }
  const swapped = swap !== null ? swapTeams(state.players) : [...state.players];
  const balanced = rebalance(swapped);
  const round = state.round + 1;
  const next: GamemodeState = {
    ...state,
    round,
    players: balanced.players.map(respawn),
    grenades: [],
    scores: swap !== null ? { t: state.scores.ct, ct: state.scores.t } : state.scores,
    phase: { kind: 'freeze', startedAt: state.time, endsAt: state.time + ROUND_CONFIG.ctFreezeTime },
  };
  const swapEvents: GamemodeEvent[] = swap !== null ? [{ type: 'teamsSwapped', reason: swap }] : [];
  return {
    state: next,
    events: [...swapEvents, ...balanced.events, phaseEvent(from, 'freeze'), { type: 'roundStarted', round }],
  };
}

/** Round result if the round is decided right now, else null. Runs in freeze and active. */
export function checkWin(state: GamemodeState): RoundResult | null {
  const kind = state.phase.kind;
  if (kind !== 'freeze' && kind !== 'active') return null;
  if (!state.players.some((p) => p.team === 't' && p.alive)) return { winner: 'ct', reason: 'elimination' };
  if (countTeam(state.players, 'ct') === 0) return { winner: 't', reason: 'ctsLeft' };
  if (kind === 'active' && state.time >= state.phase.endsAt) return { winner: 't', reason: 'timer' };
  return null;
}

export function endRound(state: GamemodeState, result: RoundResult): Transition {
  const from = state.phase.kind;
  const { swap, tWinStreak } = swapAfterRound(result, state.tWinStreak);
  const next: GamemodeState = {
    ...state,
    scores: { ...state.scores, [result.winner]: state.scores[result.winner] + 1 },
    tWinStreak,
    lastResult: result,
    grenades: [],
    phase: { kind: 'roundEnd', endsAt: state.time + ROUND_CONFIG.roundEndTime, result, pendingSwap: swap },
  };
  return { state: next, events: [phaseEvent(from, 'roundEnd'), { type: 'roundEnded', result }] };
}

/** Timer-driven transitions. Win checks that depend on deaths run separately after actions. */
export function advancePhase(state: GamemodeState): Transition {
  const phase = state.phase;
  switch (phase.kind) {
    case 'waiting':
      return canStartRound(state) ? startRound(state, null) : { state, events: [] };
    case 'freeze': {
      if (state.time < phase.endsAt) return { state, events: [] };
      // Anchor to the scheduled end, not the step time, so round length never drifts.
      const next: GamemodeState = { ...state, phase: { kind: 'active', endsAt: phase.endsAt + ROUND_CONFIG.roundTime } };
      return { state: next, events: [phaseEvent('freeze', 'active'), { type: 'ctsReleased' }] };
    }
    case 'active':
      return { state, events: [] };
    case 'roundEnd':
      return state.time < phase.endsAt ? { state, events: [] } : startRound(state, phase.pendingSwap);
  }
}
