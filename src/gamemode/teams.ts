import { ROUND_CONFIG } from './gamemode.config';
import type { GamemodeEvent, PlayerState, RoundResult, SwapReason, Team } from './gamemode.types';

export const otherTeam = (team: Team): Team => (team === 't' ? 'ct' : 't');

export const countTeam = (players: readonly PlayerState[], team: Team): number =>
  players.filter((p) => p.team === team).length;

/** Smaller team; ties go to CT (Roblox TeamBalancer.luau:49-53). */
export function pickJoinTeam(players: readonly PlayerState[]): Team {
  return countTeam(players, 't') < countTeam(players, 'ct') ? 't' : 'ct';
}

/** Every player changes side. */
export function swapTeams(players: readonly PlayerState[]): PlayerState[] {
  return players.map((p) => ({ ...p, team: otherTeam(p.team) }));
}

/**
 * Move the most recent joiners off the larger team until sizes differ by at most
 * ROUND_CONFIG.maxTeamDiff. Join order makes the choice identical on every peer.
 */
export function rebalance(players: readonly PlayerState[]): { players: PlayerState[]; events: GamemodeEvent[] } {
  const next = [...players];
  const events: GamemodeEvent[] = [];
  for (;;) {
    const t = countTeam(next, 't');
    const ct = countTeam(next, 'ct');
    if (Math.abs(t - ct) <= ROUND_CONFIG.maxTeamDiff) return { players: next, events };
    const from: Team = t > ct ? 't' : 'ct';
    let idx = -1;
    next.forEach((p, i) => {
      const cur = idx >= 0 ? next[idx] : undefined;
      if (p.team === from && (cur === undefined || p.joinSeq > cur.joinSeq)) idx = i;
    });
    const mover = next[idx];
    if (mover === undefined) return { players: next, events };
    const team = otherTeam(from);
    next[idx] = { ...mover, team };
    events.push({ type: 'playerMoved', playerId: mover.id, team });
  }
}

/** Swap rule and new T streak after a round. */
export function swapAfterRound(result: RoundResult, tWinStreak: number): { swap: SwapReason | null; tWinStreak: number } {
  if (result.winner === 'ct') return { swap: ROUND_CONFIG.swapOnCtWin ? 'ctWin' : null, tWinStreak: 0 };
  const streak = tWinStreak + 1;
  if (streak >= ROUND_CONFIG.tWinStreakSwap) return { swap: 'tStreak', tWinStreak: 0 };
  return { swap: null, tWinStreak: streak };
}
