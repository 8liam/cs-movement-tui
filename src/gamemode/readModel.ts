import { LOADOUT, ROUND_CONFIG } from './gamemode.config';
import type { GamemodeState, PlayerId, PlayerView } from './gamemode.types';
import { flashIntensityAt, isFrozen } from './effects';

/** Everything the HUD needs for one player. Pure read, safe to call every frame. */
export function playerView(state: GamemodeState, id: PlayerId): PlayerView {
  const p = state.players.find((x) => x.id === id);
  const phase = state.phase;
  const time = state.time;
  const phaseTimeLeft = phase.kind === 'waiting' ? null : Math.max(0, phase.endsAt - time);
  const isCt = p?.team === 'ct';
  const ctFreeze =
    phase.kind === 'freeze' && isCt
      ? { timeLeft: Math.max(0, phase.endsAt - time), progress: Math.max(0, phase.endsAt - time) / ROUND_CONFIG.ctFreezeTime }
      : null;
  const decoyFrozen = p !== undefined && isCt && p.decoyFrozenUntil > time;
  const flash = p?.flash ?? null;
  return {
    phase: phase.kind,
    round: state.round,
    phaseTimeLeft,
    team: p?.team ?? null,
    alive: p?.alive ?? false,
    hp: p?.hp ?? 0,
    ctFreeze,
    blackout: ctFreeze !== null,
    frozenUntil: decoyFrozen ? p.decoyFrozenUntil : null,
    canMove: p !== undefined && p.alive && !isFrozen(state, p),
    flashIntensity: flashIntensityAt(flash, time),
    flashTimeLeft: flash === null ? 0 : Math.max(0, flash.fadeUntil - time),
    knifeImmuneTimeLeft: p === undefined ? 0 : Math.max(0, p.knifeImmuneUntil - time),
    inventory: p !== undefined ? { ...p.inventory } : { ...LOADOUT.ct },
    scores: { ...state.scores },
    tWinStreak: state.tWinStreak,
    lastResult: state.lastResult,
  };
}
