import { describe, expect, it } from 'vitest';
import { playerView, step } from '../../src/gamemode';
import { DT, floorWorld, lobby, ofType, openWorld, player, pose, run, steps, toActive, v } from './helpers';

const knife = (targetId: string | null, attack: 'primary' | 'secondary' = 'primary') => ({ knife: { attack, targetId } });

describe('knife', () => {
  const active = toActive(lobby({ a: 'ct', b: 't' })).state;

  it('T cannot knife and deals no damage', () => {
    const r = step(active, DT, { b: pose(v(0, 0, 0), v(0, 0, 1), knife('a')), a: pose(v(0, 0, 20)) }, openWorld);
    expect(ofType(r.events, 'actionRejected')).toEqual([
      { type: 'actionRejected', playerId: 'b', action: 'knife', reason: 'wrongTeam' },
    ]);
    expect(player(r.state, 'a').hp).toBe(100);
  });

  it('CT stab does 55, two hits kill, cooldown charged on a miss too', () => {
    const miss = step(active, DT, { a: pose(v(0, 0, 0), v(0, 0, 1), knife(null)), b: pose(v(0, 0, 50)) }, openWorld);
    expect(ofType(miss.events, 'knifeSwing')).toHaveLength(1);
    const tooSoon = step(miss.state, DT, { a: pose(v(0, 0, 0), v(0, 0, 1), knife('b')) }, openWorld);
    expect(ofType(tooSoon.events, 'actionRejected')[0]?.reason).toBe('cooldown');

    const later = run(miss.state, steps(0.4));
    const hit = step(later.state, DT, { a: pose(v(0, 0, 0), v(0, 0, 1), knife('b')) }, openWorld);
    expect(player(hit.state, 'b').hp).toBe(45);
    const again = step(run(hit.state, steps(3.5)).state, DT, { a: pose(v(0, 0, 0), v(0, 0, 1), knife('b')) }, openWorld);
    expect(player(again.state, 'b').alive).toBe(false);
    expect(ofType(again.events, 'playerKilled')).toEqual([{ type: 'playerKilled', playerId: 'b', attackerId: 'a' }]);
  });

  it('a stabbed T is knife-immune for 3.5 s, and the blocked swing still costs cooldown', () => {
    const hit = step(active, DT, { a: pose(v(0, 0, 0), v(0, 0, 1), knife('b')), b: pose(v(0, 0, 20)) }, openWorld);
    expect(player(hit.state, 'b').hp).toBe(45);
    expect(playerView(hit.state, 'b').knifeImmuneTimeLeft).toBeCloseTo(3.5);

    const early = step(run(hit.state, steps(3.4)).state, DT, { a: pose(v(0, 0, 0), v(0, 0, 1), knife('b')) }, openWorld);
    expect(ofType(early.events, 'actionRejected')[0]?.reason).toBe('immune');
    expect(player(early.state, 'b').hp).toBe(45);
    expect(player(early.state, 'a').nextKnifeAt).toBeGreaterThan(early.state.time);

    const late = step(run(hit.state, steps(3.6)).state, DT, { a: pose(v(0, 0, 0), v(0, 0, 1), knife('b')) }, openWorld);
    expect(player(late.state, 'b').alive).toBe(false);
  });

  it('rejects a target out of range', () => {
    const r = step(active, DT, { a: pose(v(0, 0, 0), v(0, 0, 1), knife('b')), b: pose(v(0, 0, 145)) }, openWorld);
    expect(ofType(r.events, 'actionRejected')[0]?.reason).toBe('outOfRange');
    expect(player(r.state, 'b').hp).toBe(100);
  });

  it('CT cannot knife during the round-start freeze, and the attempt costs no cooldown', () => {
    const freeze = run(lobby({ a: 'ct', b: 't' }), 1).state;
    const r = step(freeze, DT, { a: pose(v(0, 0, 0), v(0, 0, 1), knife('b')), b: pose(v(0, 0, 20)) }, openWorld);
    expect(ofType(r.events, 'actionRejected')[0]?.reason).toBe('phase');
    expect(player(r.state, 'b').hp).toBe(100);
    expect(player(r.state, 'a').nextKnifeAt).toBe(0);
  });

  it('decoy-frozen CT cannot knife until the freeze ends', () => {
    // T drops a decoy at the CT's feet; it rests, then pops 1.5 s later.
    const thrown = step(active, DT, {
      a: pose(v(0, 0, 0)),
      b: pose(v(0, 0, 40), v(0, -1, 0), { throw: 'decoy' }),
    }, floorWorld);
    const popped = run(thrown.state, steps(4), () => ({}), floorWorld);
    const frozen = ofType(popped.events, 'playerFrozen');
    expect(frozen.map((e) => e.playerId)).toEqual(['a']);
    expect(playerView(popped.state, 'a').canMove).toBe(false);
    expect(playerView(popped.state, 'a').frozenUntil).toBe(frozen[0]?.until);

    const stab = step(popped.state, DT, { a: pose(v(0, 0, 0), v(0, 0, 1), knife('b')) }, floorWorld);
    expect(ofType(stab.events, 'actionRejected')[0]?.reason).toBe('frozen');
    expect(player(stab.state, 'b').hp).toBe(100);

    const thawed = run(popped.state, steps(3), () => ({}), floorWorld).state;
    const ok = step(thawed, DT, { a: pose(v(0, 0, 0), v(0, 0, 1), knife('b')) }, floorWorld);
    expect(player(ok.state, 'b').hp).toBe(45);
  });
});

describe('throwing', () => {
  it('T cannot throw during the CT freeze; inventory is kept', () => {
    const freeze = run(lobby({ a: 'ct', b: 't' }), 1).state;
    const r = step(freeze, DT, { b: pose(v(0, 0, 0), v(0, 0, 1), { throw: 'flash' }) }, openWorld);
    expect(ofType(r.events, 'actionRejected')[0]).toMatchObject({ action: 'throw', reason: 'phase' });
    expect(r.state.grenades).toHaveLength(0);
    expect(player(r.state, 'b').inventory.flash).toBe(2);
  });

  it('T throws in active until out of ammo; CT cannot throw', () => {
    let s = toActive(lobby({ a: 'ct', b: 't' })).state;
    for (let i = 0; i < 2; i++) s = step(s, DT, { b: pose(v(0, 0, 0), v(0, 0, 1), { throw: 'flash' }) }, openWorld).state;
    expect(player(s, 'b').inventory.flash).toBe(0);
    expect(s.grenades.map((g) => g.id)).toEqual([1, 2]);
    const empty = step(s, DT, { b: pose(v(0, 0, 0), v(0, 0, 1), { throw: 'flash' }) }, openWorld);
    expect(ofType(empty.events, 'actionRejected')[0]?.reason).toBe('noAmmo');
    const ct = step(s, DT, { a: pose(v(0, 0, 0), v(0, 0, 1), { throw: 'decoy' }) }, openWorld);
    expect(ofType(ct.events, 'actionRejected')[0]?.reason).toBe('wrongTeam');
  });
});
