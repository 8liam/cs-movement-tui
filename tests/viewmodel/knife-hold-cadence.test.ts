import { describe, expect, it } from 'vitest';
import { SLASH_TO_ATTACK } from '../../src/chasemod/chasemod.config';
import { KNIFE_CONFIG } from '../../src/gamemode/gamemode.config';
import { step, type GamemodeState, type KnifeAttack } from '../../src/gamemode';
import { ItemController } from '../../src/viewmodel/ItemController';
import { mulberry32 } from '../../src/viewmodel/clip-select';
import type { ItemEvent } from '../../src/viewmodel/Viewmodel.types';
import { DT, lobby, ofType, openWorld, pose, toActive, v } from '../gamemode/helpers';

const HOLD_SECONDS = 20;
const DRAW_SECONDS = 1;
const FRAME_RATES = [60, 144] as const;

interface Tally {
  swings: number;
  cooldownRejections: number;
}

/**
 * Hold an attack button with the knife out for HOLD_SECONDS, rendering at
 * `fps` against the 64 Hz rules. Each frame runs the due rule steps first, as
 * main.ts does, then the viewmodel; a slash reaches the rules on the next step.
 */
function holdAttack(button: 'primaryDown' | 'secondaryDown', fps: number, viewmodelPaced: boolean): Tally {
  let state: GamemodeState = toActive(lobby({ a: 'ct', b: 't' })).state;
  const c = new ItemController({ rng: mulberry32(1) });
  const dt = 1 / fps;
  for (let t = 0; t < DRAW_SECONDS; t += dt) c.update(dt);

  let pending: KnifeAttack | null = null;
  const take = (events: readonly ItemEvent[]): void => {
    for (const e of events) if (e.type === 'slash') pending = SLASH_TO_ATTACK[e.action];
  };
  take(c.handle({ type: button }));

  const tally: Tally = { swings: 0, cooldownRejections: 0 };
  let acc = 0;
  for (let frame = 0; frame < HOLD_SECONDS * fps; frame++) {
    acc += dt;
    while (acc >= DT) {
      acc -= DT;
      const knife = pending === null ? {} : { knife: { attack: pending, targetId: null, viewmodelPaced } };
      pending = null;
      const r = step(state, DT, { a: pose(v(0, 0, 0), v(0, 0, 1), knife) }, openWorld);
      state = r.state;
      tally.swings += ofType(r.events, 'knifeSwing').length;
      tally.cooldownRejections += ofType(r.events, 'actionRejected').filter((e) => e.reason === 'cooldown').length;
    }
    take(c.update(dt));
  }
  return tally;
}

describe('held knife attacks against the 64-tick rules', () => {
  for (const fps of FRAME_RATES) {
    it(`never rejects a held slash or stab at ${fps} fps`, () => {
      const slash = holdAttack('primaryDown', fps, true);
      expect(slash.cooldownRejections).toBe(0);
      // One swing per cooldown: the gate, not the rules, sets the pace.
      expect(slash.swings).toBeGreaterThanOrEqual(HOLD_SECONDS / KNIFE_CONFIG.cooldown.primary - 1);
      const stab = holdAttack('secondaryDown', fps, true);
      expect(stab.cooldownRejections).toBe(0);
      expect(stab.swings).toBeGreaterThanOrEqual(HOLD_SECONDS / KNIFE_CONFIG.cooldown.secondary - 1);
    });
  }

  it('needs the slack: unpaced swings on the same cadence hit the cooldown', () => {
    expect(holdAttack('primaryDown', 60, false).cooldownRejections).toBeGreaterThan(0);
  });
});
