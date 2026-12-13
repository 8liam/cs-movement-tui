import { describe, expect, it } from 'vitest';
import { addPlayer, createGamemodeState, playerView, removePlayer, step, type GamemodeState } from '../../src/gamemode';
import { rebalance, swapAfterRound } from '../../src/gamemode/teams';
import { DT, lobby, ofType, openWorld, player, pose, run, steps, toActive, v } from './helpers';
import { KNIFE_CONFIG } from '../../src/gamemode/gamemode.config';

/** Stab the T twice, waiting out the hit immunity, so CTs win by elimination. */
function ctWins(state: GamemodeState): GamemodeState {
  const active = toActive(state).state;
  const ct = active.players.find((p) => p.team === 'ct');
  const t = active.players.find((p) => p.team === 't');
  if (ct === undefined || t === undefined) throw new Error('need both teams');
  let s = active;
  for (let hit = 0; hit < 2; hit++) {
    const r = step(s, DT, {
      [ct.id]: pose(v(0, 0, 0), v(0, 0, 1), { knife: { attack: 'secondary', targetId: t.id } }),
      [t.id]: pose(v(0, 0, 50)),
    }, openWorld);
    s = run(r.state, steps(KNIFE_CONFIG.hitImmunity)).state;
  }
  return s;
}

const tWinsByTimer = (state: GamemodeState): GamemodeState => run(toActive(state).state, steps(90)).state;

/** Finish round end so the next round (and any swap) starts. */
const nextRound = (state: GamemodeState): GamemodeState => run(state, steps(5)).state;

describe('round flow', () => {
  it('waits for two players, then freezes CTs for 10 s', () => {
    let s = addPlayer(createGamemodeState(), 'a');
    s = run(s, 10).state;
    expect(s.phase.kind).toBe('waiting');

    s = addPlayer(s, 'b');
    const started = run(s, 1);
    expect(started.state.phase.kind).toBe('freeze');
    expect(ofType(started.events, 'roundStarted')).toEqual([{ type: 'roundStarted', round: 1 }]);

    const ct = started.state.players.find((p) => p.team === 'ct');
    const t = started.state.players.find((p) => p.team === 't');
    expect(ct && t).toBeTruthy();
    const ctView = playerView(started.state, ct?.id ?? '');
    expect(ctView.canMove).toBe(false);
    expect(ctView.blackout).toBe(true);
    expect(ctView.ctFreeze).toEqual({ timeLeft: 10, progress: 1 });
    const tView = playerView(started.state, t?.id ?? '');
    expect(tView.canMove).toBe(true);
    expect(tView.ctFreeze).toBeNull();
    expect(tView.inventory).toEqual({ flash: 2, decoy: 1 });

    const half = run(started.state, steps(5)).state;
    expect(playerView(half, ct?.id ?? '').ctFreeze?.progress).toBeCloseTo(0.5, 10);

    const almost = run(started.state, steps(10) - 1);
    expect(almost.state.phase.kind).toBe('freeze');
    const released = run(almost.state, 1);
    expect(released.state.phase.kind).toBe('active');
    expect(ofType(released.events, 'ctsReleased')).toHaveLength(1);
    expect(playerView(released.state, ct?.id ?? '').canMove).toBe(true);
    expect(playerView(released.state, ct?.id ?? '').phaseTimeLeft).toBe(90);
  });

  it('CT wins by elimination, then teams swap and scores follow the players', () => {
    const s = ctWins(lobby({ a: 'ct', b: 't' }));
    expect(s.phase.kind).toBe('roundEnd');
    expect(s.lastResult).toEqual({ winner: 'ct', reason: 'elimination' });
    expect(s.scores).toEqual({ t: 0, ct: 1 });
    expect(player(s, 'a').team).toBe('ct');

    const next = run(s, steps(5));
    expect(ofType(next.events, 'teamsSwapped')).toEqual([{ type: 'teamsSwapped', reason: 'ctWin' }]);
    expect(player(next.state, 'a').team).toBe('t');
    expect(player(next.state, 'b').team).toBe('ct');
    expect(next.state.scores).toEqual({ t: 1, ct: 0 });
    expect(player(next.state, 'b').alive).toBe(true);
    expect(player(next.state, 'b').inventory).toEqual({ flash: 0, decoy: 0 });
    expect(player(next.state, 'a').inventory).toEqual({ flash: 2, decoy: 1 });
  });

  it('T wins when the 90 s timer expires with a T alive, no swap', () => {
    const active = toActive(lobby({ a: 'ct', b: 't' })).state;
    const almost = run(active, steps(90) - 1);
    expect(almost.state.phase.kind).toBe('active');
    const end = run(almost.state, 1);
    expect(end.state.lastResult).toEqual({ winner: 't', reason: 'timer' });
    expect(end.state.tWinStreak).toBe(1);
    const next = run(end.state, steps(5));
    expect(ofType(next.events, 'teamsSwapped')).toHaveLength(0);
    expect(player(next.state, 'a').team).toBe('ct');
  });

  it('swaps after 5 straight T wins, not 4', () => {
    let s = lobby({ a: 'ct', b: 't' });
    for (let i = 0; i < 4; i++) s = nextRound(tWinsByTimer(s));
    expect(s.tWinStreak).toBe(4);
    expect(player(s, 'b').team).toBe('t');

    s = tWinsByTimer(s);
    expect(s.tWinStreak).toBe(0);
    expect(s.phase.kind === 'roundEnd' && s.phase.pendingSwap).toBe('tStreak');
    const next = run(s, steps(5));
    expect(ofType(next.events, 'teamsSwapped')).toEqual([{ type: 'teamsSwapped', reason: 'tStreak' }]);
    expect(player(next.state, 'b').team).toBe('ct');
    expect(next.state.scores).toEqual({ t: 0, ct: 5 });
  });

  it('a CT win resets the T streak', () => {
    expect(swapAfterRound({ winner: 't', reason: 'timer' }, 3)).toEqual({ swap: null, tWinStreak: 4 });
    expect(swapAfterRound({ winner: 'ct', reason: 'elimination' }, 4)).toEqual({ swap: 'ctWin', tWinStreak: 0 });
  });

  it('last T leaving is a CT win; last CT leaving is a T win', () => {
    const active = toActive(lobby({ a: 'ct', b: 't' })).state;
    expect(removePlayer(active, 'b').state.lastResult).toEqual({ winner: 'ct', reason: 'elimination' });
    expect(removePlayer(active, 'a').state.lastResult).toEqual({ winner: 't', reason: 'ctsLeft' });
  });

  it('mid-round joiners spectate until the next round', () => {
    const active = toActive(lobby({ a: 'ct', b: 't' })).state;
    const joined = addPlayer(active, 'c');
    expect(player(joined, 'c').alive).toBe(false);
  });

  it('rebalance moves the latest joiners until teams are within 1', () => {
    const s = lobby({ a: 'ct', b: 'ct', c: 'ct', d: 'ct' });
    const r = rebalance(s.players);
    expect(r.players.filter((p) => p.team === 't').map((p) => p.id)).toEqual(['c', 'd']);
    expect(r.events).toHaveLength(2);
  });

  it('is deterministic: same inputs give deep-equal state and events', () => {
    const go = () =>
      run(lobby({ a: 'ct', b: 't', c: 't' }), steps(20), (i) => ({
        a: pose(v(i, 0, 0), v(1, 0, 0), i % 50 === 0 ? { knife: { attack: 'primary', targetId: 'b' } } : {}),
        b: pose(v(i + 40, 0, 0), v(-1, 0.2, 0), i === steps(12) ? { throw: 'flash' } : {}),
        c: pose(v(0, 0, i), v(0, 0, 1), i === steps(13) ? { throw: 'decoy' } : {}),
      }));
    const first = go();
    expect(go()).toEqual(first);
    expect(JSON.parse(JSON.stringify(first.state))).toEqual(first.state);
  });
});
