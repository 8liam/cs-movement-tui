import {
  addPlayer,
  createGamemodeState,
  step,
  type GamemodeEvent,
  type GamemodeState,
  type GamemodeWorld,
  type PlayerInput,
  type StepInputs,
  type Team,
  type Vec3,
} from '../../src/gamemode';

/** 1/64 is exact in binary, so phase boundaries land on exact steps. */
export const DT = 1 / 64;

export const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Nothing to hit. */
export const openWorld: GamemodeWorld = { trace: () => ({ fraction: 1, normal: null }) };

/** Infinite floor at y = 0. */
export const floorWorld: GamemodeWorld = {
  trace(from, to) {
    if (to.y >= 0 || from.y < 0) return { fraction: 1, normal: null };
    return { fraction: from.y / (from.y - to.y), normal: v(0, 1, 0) };
  },
};

/** Infinite wall at x = wallX, normal facing -x. Blocks LOS across it. */
export const wallWorld = (wallX: number): GamemodeWorld => ({
  trace(from, to) {
    if ((from.x - wallX) * (to.x - wallX) >= 0) return { fraction: 1, normal: null };
    return { fraction: (wallX - from.x) / (to.x - from.x), normal: v(from.x < wallX ? -1 : 1, 0, 0) };
  },
});

export function pose(origin: Vec3, forward: Vec3 = v(0, 0, 1), extra: Partial<PlayerInput> = {}): PlayerInput {
  return { origin, eye: v(origin.x, origin.y + 64, origin.z), forward, velocity: v(0, 0, 0), ...extra };
}

/** Players with fixed teams, already in waiting. Ids sort in the given order. */
export function lobby(teams: Record<string, Team>): GamemodeState {
  let s = createGamemodeState();
  for (const id of Object.keys(teams)) s = addPlayer(s, id);
  return { ...s, players: s.players.map((p) => ({ ...p, team: teams[p.id] ?? p.team })) };
}

export interface Run {
  state: GamemodeState;
  events: GamemodeEvent[];
}

/** Step `n` times; `inputs` may depend on the step index. */
export function run(
  state: GamemodeState,
  n: number,
  inputs: (i: number, s: GamemodeState) => StepInputs = () => ({}),
  world: GamemodeWorld = openWorld,
): Run {
  let s = state;
  const events: GamemodeEvent[] = [];
  for (let i = 0; i < n; i++) {
    const r = step(s, DT, inputs(i, s), world);
    s = r.state;
    events.push(...r.events);
  }
  return { state: s, events };
}

export const steps = (seconds: number): number => Math.round(seconds / DT);

/** Start a round (one step from waiting) then run out the CT freeze. */
export function toActive(state: GamemodeState): Run {
  const started = run(state, 1);
  const active = run(started.state, steps(10));
  return { state: active.state, events: [...started.events, ...active.events] };
}

export const player = (s: GamemodeState, id: string) => {
  const p = s.players.find((x) => x.id === id);
  if (p === undefined) throw new Error(`no player ${id}`);
  return p;
};

export const ofType = <T extends GamemodeEvent['type']>(events: readonly GamemodeEvent[], type: T) =>
  events.filter((e): e is Extract<GamemodeEvent, { type: T }> => e.type === type);
