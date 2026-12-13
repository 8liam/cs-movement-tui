import { describe, expect, it } from 'vitest';
import { DECOY_CONFIG, FLASH_CONFIG, flashIntensityAt, playerView, step, type GrenadeState, type PlayerState } from '../../src/gamemode';
import { computeFlash, mergeFlash, resolveDetonation } from '../../src/gamemode/effects';
import { DT, floorWorld, lobby, ofType, openWorld, player, pose, run, steps, toActive, v, wallWorld } from './helpers';

const T0 = 20;

/** CT `a`, Ts `b` (thrower) and `c`, all alive, eyes at y = 64. */
function players(over: Partial<Record<'a' | 'b' | 'c', Partial<PlayerState>>> = {}): PlayerState[] {
  const base = lobby({ a: 'ct', b: 't', c: 't' }).players;
  return base.map((p) => ({
    ...p,
    alive: true,
    origin: v(0, 0, 0),
    eye: v(0, 64, 0),
    forward: v(0, 0, 1),
    ...over[p.id as 'a' | 'b' | 'c'],
  }));
}

const nade = (kind: GrenadeState['kind'], pos = v(0, 64, 100), ownerId = 'b'): GrenadeState => ({
  id: 7,
  kind,
  ownerId,
  ownerTeam: 't',
  pos,
  vel: v(0, 0, 0),
  thrownAt: 0,
  restingSince: null,
});

const byId = (ps: readonly PlayerState[], id: string): PlayerState => {
  const p = ps.find((x) => x.id === id);
  if (p === undefined) throw new Error(id);
  return p;
};

describe('flash immunity', () => {
  it('blinds the CT, never a T or the thrower', () => {
    const r = resolveDetonation(players(), nade('flash'), T0, openWorld);
    expect(ofType(r.events, 'playerFlashed').map((e) => e.playerId)).toEqual(['a']);
    expect(byId(r.players, 'b').flash).toBeNull();
    expect(byId(r.players, 'c').flash).toBeNull();
  });

  it('thrower is immune by owner check, independent of team', () => {
    // A CT owner (not possible in play) still is not hit by their own grenade.
    const r = resolveDetonation(players(), nade('flash', v(0, 64, 100), 'a'), T0, openWorld);
    expect(byId(r.players, 'a').flash).toBeNull();
  });

  it('end-to-end: a T flash in active only touches CTs', () => {
    const active = toActive(lobby({ a: 'ct', b: 't', c: 't' })).state;
    const thrown = step(active, DT, {
      a: pose(v(0, 0, 1400), v(0, 0, -1)),
      b: pose(v(0, 0, 0), v(0, 0, 1), { throw: 'flash' }),
      c: pose(v(50, 0, 0), v(0, 0, 1)),
    }, floorWorld);
    const popped = run(thrown.state, steps(FLASH_CONFIG.fuse), () => ({}), floorWorld);
    expect(ofType(popped.events, 'grenadeDetonated')).toHaveLength(1);
    expect(ofType(popped.events, 'playerFlashed').map((e) => e.playerId)).toEqual(['a']);
    expect(playerView(popped.state, 'a').flashIntensity).toBe(1);
    expect(playerView(popped.state, 'b').flashIntensity).toBe(0);
    expect(playerView(popped.state, 'c').flashIntensity).toBe(0);
  });
});

describe('flash strength', () => {
  const ct = (over: Partial<PlayerState>): PlayerState => ({ ...players()[0], ...over }) as PlayerState;

  it('facing gets full intensity, back turned gets the away curve', () => {
    const facing = computeFlash(ct({ forward: v(0, 0, 1) }), v(0, 64, 100), T0, openWorld);
    const away = computeFlash(ct({ forward: v(0, 0, -1) }), v(0, 64, 100), T0, openWorld);
    expect(facing?.intensity).toBe(FLASH_CONFIG.facing.intensity);
    expect(away?.intensity).toBe(FLASH_CONFIG.away.intensity);
    expect((away?.fadeUntil ?? 0) < (facing?.fadeUntil ?? 0)).toBe(true);
  });

  it('falls off with distance and stops at the radius', () => {
    const near = computeFlash(ct({}), v(0, 64, 100), T0, openWorld);
    const far = computeFlash(ct({}), v(0, 64, 1000), T0, openWorld);
    expect((far?.fadeUntil ?? 0) < (near?.fadeUntil ?? 0)).toBe(true);
    expect(computeFlash(ct({}), v(0, 64, FLASH_CONFIG.radius + 1), T0, openWorld)).toBeNull();
  });

  it('needs line of sight', () => {
    expect(computeFlash(ct({ forward: v(1, 0, 0) }), v(200, 64, 0), T0, wallWorld(100))).toBeNull();
  });

  it('holds, then fades linearly; a second flash extends it', () => {
    const e = { intensity: 1, holdUntil: 2, fadeUntil: 4 };
    expect(flashIntensityAt(e, 1)).toBe(1);
    expect(flashIntensityAt(e, 3)).toBe(0.5);
    expect(flashIntensityAt(e, 4)).toBe(0);
    const merged = mergeFlash(e, { intensity: 0.5, holdUntil: 3, fadeUntil: 3.5 }, 1);
    expect(merged).toEqual({ intensity: 1, holdUntil: 3, fadeUntil: 4 });
  });
});

describe('decoy freeze', () => {
  // Radius is measured from the grenade to the CT hull centre (origin + 36u), inclusive.
  const centreY = 36;
  const at = (z: number) => resolveDetonation(players({ a: { origin: v(0, 0, z) } }), nade('decoy', v(0, centreY, 0)), T0, openWorld);
  const frozenIds = (z: number) => ofType(at(z).events, 'playerFrozen').map((e) => e.playerId);

  it('freezes inside the radius and exactly at it, not beyond', () => {
    expect(frozenIds(DECOY_CONFIG.radius - 0.001)).toEqual(['a']);
    expect(frozenIds(DECOY_CONFIG.radius)).toEqual(['a']);
    expect(frozenIds(DECOY_CONFIG.radius + 0.001)).toEqual([]);
  });

  it('reaches a CT directly above the grenade', () => {
    const above = resolveDetonation(players({ a: { origin: v(0, 130, 0) } }), nade('decoy', v(0, 0, 0)), T0, openWorld);
    expect(ofType(above.events, 'playerFrozen').map((e) => e.playerId)).toEqual(['a']);
  });

  it('works through walls (no LOS)', () => {
    const r = resolveDetonation(players({ a: { origin: v(100, 0, 0) } }), nade('decoy', v(0, centreY, 0)), T0, wallWorld(50));
    expect(byId(r.players, 'a').decoyFrozenUntil).toBe(T0 + DECOY_CONFIG.freezeTime);
  });

  it('never freezes Ts, the thrower or a dead CT', () => {
    const r = resolveDetonation(players({ a: { alive: false } }), nade('decoy', v(0, centreY, 0)), T0, openWorld);
    expect(r.events).toEqual([]);
    expect(r.players.every((p) => p.decoyFrozenUntil === 0)).toBe(true);
  });

  it('a re-freeze resets the timer instead of stacking', () => {
    const first = resolveDetonation(players(), nade('decoy', v(0, centreY, 0)), T0, openWorld);
    const second = resolveDetonation(first.players, nade('decoy', v(0, centreY, 0)), T0 + 1, openWorld);
    expect(byId(second.players, 'a').decoyFrozenUntil).toBe(T0 + 1 + DECOY_CONFIG.freezeTime);
  });

  it('Ts are never frozen by the round-start freeze either', () => {
    const freeze = run(lobby({ a: 'ct', b: 't' }), 1).state;
    expect(playerView(freeze, 'b').canMove).toBe(true);
    expect(player(freeze, 'b').decoyFrozenUntil).toBe(0);
  });
});
