import { describe, expect, it } from 'vitest';
import { DECOY_CONFIG, FLASH_CONFIG, GRENADE_PHYSICS, THROW_CONFIG, type GrenadeState } from '../../src/gamemode';
import { advanceGrenade, launchGrenade, shouldDetonate, throwDirection } from '../../src/gamemode/grenadeSim';
import { DT, floorWorld, openWorld, v, wallWorld } from './helpers';

const launch = (over: Partial<Parameters<typeof launchGrenade>[0]> = {}): GrenadeState =>
  launchGrenade({
    id: 1,
    kind: 'decoy',
    ownerId: 'b',
    ownerTeam: 't',
    eye: v(0, 64, 0),
    forward: v(0, 0, 1),
    velocity: v(0, 0, 0),
    time: 0,
    ...over,
  });

/** Fly until rest or `maxSteps`; returns the grenade and its bounce count. */
function fly(g: GrenadeState, world = floorWorld, maxSteps = 64 * 10) {
  let cur = g;
  let bounces = 0;
  let time = g.thrownAt;
  for (let i = 0; i < maxSteps && cur.restingSince === null; i++) {
    time += DT;
    const r = advanceGrenade(cur, DT, time, world);
    bounces += r.events.filter((e) => e.type === 'grenadeBounced').length;
    cur = r.grenade;
  }
  return { grenade: cur, bounces };
}

describe('grenade launch', () => {
  it('raises a level view by the pitch bias', () => {
    const d = throwDirection(v(0, 0, 1));
    expect(d.y).toBeCloseTo(Math.sin((THROW_CONFIG.pitchBiasDeg * Math.PI) / 180), 12);
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 12);
  });

  it('leaves straight down alone and caps at straight up', () => {
    expect(throwDirection(v(0, -1, 0))).toEqual(v(0, -1, 0));
    expect(throwDirection(v(0, 0.999, 0.01)).y).toBeCloseTo(1, 6);
  });

  it('spawns at the eye and inherits the thrower velocity', () => {
    const still = launch();
    const running = launch({ velocity: v(250, 0, 0) });
    expect(still.pos).toEqual(v(0, 64, 0));
    expect(running.vel.x - still.vel.x).toBeCloseTo(250, 9);
    expect(Math.hypot(still.vel.x, still.vel.y, still.vel.z)).toBeCloseTo(THROW_CONFIG.speed, 9);
  });
});

describe('grenade flight', () => {
  it('falls under 800 u/s^2 gravity in open air', () => {
    const g = { ...launch(), vel: v(0, 0, 0) };
    const r = advanceGrenade(g, DT, DT, openWorld);
    expect(r.grenade.vel.y).toBeCloseTo(-GRENADE_PHYSICS.gravity * DT, 12);
  });

  it('bounces off the floor with restitution and stays above it', () => {
    const g = { ...launch(), pos: v(0, 1, 0), vel: v(100, -400, 0) };
    const r = advanceGrenade(g, DT, DT, floorWorld);
    const vy = 400 + GRENADE_PHYSICS.gravity * DT;
    expect(r.events[0]?.type).toBe('grenadeBounced');
    expect(r.grenade.vel.y).toBeCloseTo(vy * GRENADE_PHYSICS.restitution, 9);
    expect(r.grenade.vel.x).toBeCloseTo(100 * GRENADE_PHYSICS.restitution, 9);
    expect(r.grenade.pos.y).toBeGreaterThan(0);
  });

  it('comes to rest on the floor after a few bounces', () => {
    const { grenade, bounces } = fly(launch());
    expect(bounces).toBeGreaterThan(1);
    expect(grenade.restingSince).not.toBeNull();
    expect(grenade.vel).toEqual(v(0, 0, 0));
    expect(grenade.pos.y).toBeGreaterThanOrEqual(0);
    expect(grenade.pos.y).toBeLessThan(1);
  });

  it('does not rest on a wall even when slow', () => {
    const g = { ...launch(), pos: v(99, 500, 0), vel: v(20, 0, 0) };
    const r = advanceGrenade(g, 0.1, 0.1, wallWorld(100));
    expect(r.grenade.restingSince).toBeNull();
    expect(r.grenade.vel.x).toBeLessThan(0);
  });
});

describe('fuses', () => {
  it('flash pops at its fuse whether moving or not', () => {
    const g = launch({ kind: 'flash' });
    expect(shouldDetonate(g, FLASH_CONFIG.fuse - DT)).toBe(false);
    expect(shouldDetonate(g, FLASH_CONFIG.fuse)).toBe(true);
  });

  it('decoy pops 1.5 s after rest', () => {
    const g = { ...launch(), restingSince: 2 };
    expect(shouldDetonate(g, 2 + DECOY_CONFIG.fuseAfterRest - DT)).toBe(false);
    expect(shouldDetonate(g, 2 + DECOY_CONFIG.fuseAfterRest)).toBe(true);
  });

  it('a decoy that never rests pops at its lifetime cap', () => {
    const g = launch();
    expect(shouldDetonate(g, DECOY_CONFIG.maxLifetime - DT)).toBe(false);
    expect(shouldDetonate(g, DECOY_CONFIG.maxLifetime)).toBe(true);
  });
});
