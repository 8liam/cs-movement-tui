// Picking clips: which variant an action plays next, and which idle loop
// comes after the one that just ended. Pure logic on a seeded random
// source, so tests can replay a sequence exactly.

import type { ClipId, ClipName, IdleLoop, IdleLoopState, ItemKind, VariantSet } from './Viewmodel.types';

/** A random source: a float in [0, 1) per call. */
export type Rng = () => number;

const UINT32 = 0x100000000;

/**
 * Mulberry32: a small, fast 32-bit generator, plenty for picking clips.
 * Same seed, same sequence, on every platform.
 */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / UINT32;
  };
}

/** A seed for a run that tests don't pin. */
export const randomSeed = (): number => Math.floor(Math.random() * UINT32);

/**
 * Draws one of `clips` by `weights`, leaving out `last` when anything else
 * is on offer, so the same clip never plays twice in a row.
 */
export function drawWeighted(clips: readonly ClipId[], weights: readonly number[], last: ClipId | null, rng: Rng): ClipId {
  const open = clips.length > 1 && last !== null ? clips.map((c) => c !== last) : clips.map(() => true);
  let total = 0;
  clips.forEach((_, i) => {
    if (open[i]) total += weights[i];
  });
  let r = rng() * total;
  let pick = clips.findIndex((_, i) => open[i]);
  for (let i = 0; i < clips.length; i++) {
    if (!open[i]) continue;
    pick = i;
    r -= weights[i];
    if (r < 0) break;
  }
  return clips[pick];
}

/** Picks the clip each action plays, by its variant set's rule. */
export class VariantPicker {
  private readonly last = new Map<ClipName, ClipId>();
  private readonly turn = new Map<ClipName, number>();

  constructor(
    private readonly sets: Readonly<Record<ClipName, VariantSet>>,
    private readonly rng: Rng,
  ) {}

  pick(action: ClipName): ClipId {
    const set = this.sets[action];
    if (set.clips.length === 1) return set.clips[0];
    if (set.pick === 'alternate') {
      const i = this.turn.get(action) ?? 0;
      this.turn.set(action, (i + 1) % set.clips.length);
      return set.clips[i];
    }
    const clip = drawWeighted(set.clips, set.weights, this.last.get(action) ?? null, this.rng);
    this.last.set(action, clip);
    return clip;
  }
}

/**
 * Chains an item's idle loops: each plays one cycle, then the next is drawn
 * by weight, never the one that just played. An item with a single loop
 * keeps looping it. Time past a cycle's end is carried into the next, and a
 * long step that crosses several cycles draws once per cycle, so the
 * sequence is the same at any frame rate.
 */
export class IdleLooper {
  /** Last loop drawn per item, so no item repeats a loop back to back. */
  private readonly last = new Map<ItemKind, ClipId>();

  constructor(
    private readonly idles: Readonly<Record<ItemKind, readonly IdleLoop[]>>,
    private readonly length: (clip: ClipId) => number,
    private readonly rng: Rng,
  ) {}

  /** Start idling on `item`, `carry` seconds in; null when it has no idle loops. */
  start(item: ItemKind, carry: number): IdleLoopState | null {
    const loops = this.idles[item];
    if (loops.length === 0) return null;
    const s: IdleLoopState = { clip: this.draw(item, loops), t: 0 };
    this.advance(item, s, carry);
    return s;
  }

  advance(item: ItemKind, s: IdleLoopState, dt: number): void {
    const loops = this.idles[item];
    s.t += dt;
    for (let len = this.length(s.clip); s.t >= len; len = this.length(s.clip)) {
      s.t -= len;
      if (loops.length > 1) s.clip = this.draw(item, loops);
    }
  }

  private draw(item: ItemKind, loops: readonly IdleLoop[]): ClipId {
    const clip = drawWeighted(
      loops.map((l) => l.clip),
      loops.map((l) => l.weight),
      this.last.get(item) ?? null,
      this.rng,
    );
    this.last.set(item, clip);
    return clip;
  }
}
