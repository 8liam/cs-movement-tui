// Ported from the web game's tests/viewmodel-grenade-idle.test.ts. Blocks that drive ViewmodelClipPlayer
// or clip-smoothness (three.js quaternion blending) are not ported; the
// terminal viewmodel blends in 2D instead.
// The shipped grenade idle loops: micro-motion only, seamless at the seam and
// at every crossfade the game makes into and out of them.

import { describe, expect, it } from 'vitest';
import { CHANNELS, emptyFrame, sampleClip } from '../../src/viewmodel/ViewmodelClip';
import { CLIPS, LIBRARY } from '../../src/viewmodel/ViewmodelData';

const GRENADES = ['flashbang', 'decoy'] as const;
const LOOPS = ['nadeIdleThumb', 'nadeIdleRegrip', 'nadeIdleBreath'] as const;
/** Micro-motion: the largest offset an idle loop may reach, per channel group (m, deg). */
const LIMIT = { armPos: 0.003, armRot: 0.5, handRot: 1.5, curl: 10 } as const;
/** Off-hand wrist, rotation and fingers: leftPos, leftHandRot and every leftCurl joint. */
const OFF_HAND = CHANNELS.filter((ch) => ch.name.startsWith('left') && ch.name !== 'left');

describe('grenade idle loops', () => {
  it('ships three shared loops for both grenades', () => {
    for (const item of GRENADES) expect(LIBRARY.idles[item].map((e) => e.clip).sort()).toEqual([...LOOPS].sort());
  });

  it('stays micro: zero at both ends, offsets under the idle limits, no spin or off hand (blend, pos, rot or fingers)', () => {
    for (const name of LOOPS) {
      const keys = CLIPS[name];
      const end = keys[keys.length - 1].t;
      for (const t of [0, end]) CHANNELS.forEach((ch) => expect(Math.abs(ch.get(sampleClip(keys, t, emptyFrame(), 'cubic', true))), `${name} ${ch.name} @${t}`).toBeLessThan(1e-9));
      for (let t = 0; t <= end; t += 0.01) {
        const f = sampleClip(keys, t, emptyFrame(), 'cubic', true);
        for (const k of [0, 1, 2]) {
          expect(Math.abs(f.armPos[k]), `${name} armPos`).toBeLessThanOrEqual(LIMIT.armPos);
          expect(Math.abs(f.armRot[k]), `${name} armRot`).toBeLessThanOrEqual(LIMIT.armRot);
          expect(Math.abs(f.handRot[k]), `${name} handRot`).toBeLessThanOrEqual(LIMIT.handRot);
        }
        CHANNELS.filter((ch) => ch.group === 'curl').forEach((ch) => expect(Math.abs(ch.get(f)), `${name} ${ch.name}`).toBeLessThanOrEqual(LIMIT.curl));
        expect(f.spin).toBe(0);
        expect(f.left).toBe(0);
        OFF_HAND.forEach((ch) => expect(ch.get(f), `${name} ${ch.name}`).toBe(0));
      }
    }
  });

});
