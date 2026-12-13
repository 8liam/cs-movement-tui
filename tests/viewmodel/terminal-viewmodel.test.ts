import { describe, expect, it } from 'vitest';
import { createTerminalViewmodel } from '../../src/viewmodel/terminal-viewmodel';
import { ItemController } from '../../src/viewmodel/ItemController';
import { mulberry32 } from '../../src/viewmodel/clip-select';
import { SLEEVE } from '../../src/viewmodel/terminal-viewmodel.config';
import type { Framebuffer } from '../../src/render/render.types';
import type { MotionPlayerState } from '../../src/viewmodel/viewmodel-motion.types';
import type { ItemEvent, ItemInput, SlashClip } from '../../src/viewmodel/Viewmodel.types';
import type { ViewmodelPort } from '../../src/viewmodel/viewmodel-port.types';

const DT = 1 / 60;
const BG = 0x7f7f7f;
const STILL: MotionPlayerState = { velocity: { x: 0, y: 0, z: 0 }, onGround: true, duckFrac: 0, walking: false, yaw: 0, pitch: 0 };

const fb = (width: number, height: number): Framebuffer => ({
  width,
  height,
  color: new Uint32Array(width * height).fill(BG),
  depth: new Float32Array(width * height).fill(Infinity),
});

const vm = (): ViewmodelPort => createTerminalViewmodel({ rng: mulberry32(3), now: () => 0 });

function run(v: ViewmodelPort, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) v.update(DT, STILL);
}

/** Drawn pixels per quadrant: [top-left, top-right, bottom-left, bottom-right]. */
function quadrants(f: Framebuffer): number[] {
  const q = [0, 0, 0, 0];
  for (let y = 0; y < f.height; y++) {
    for (let x = 0; x < f.width; x++) {
      if (f.color[y * f.width + x] !== BG) q[(y < f.height / 2 ? 0 : 2) + (x < f.width / 2 ? 0 : 1)]++;
    }
  }
  return q;
}

describe('terminal viewmodel', () => {
  it('fires slashes and throws on the same frames as ItemController', () => {
    const script: { frame: number; input: ItemInput }[] = [
      { frame: 60, input: { type: 'primaryDown' } },
      { frame: 140, input: { type: 'primaryUp' } },
      { frame: 150, input: { type: 'secondaryDown' } },
      { frame: 160, input: { type: 'secondaryUp' } },
      { frame: 260, input: { type: 'select', item: 'flashbang' } },
      { frame: 340, input: { type: 'primaryDown' } },
      { frame: 350, input: { type: 'primaryUp' } },
    ];
    const v = vm();
    const c = new ItemController({ rng: mulberry32(3) });
    const fromPort: string[] = [];
    const fromController: string[] = [];
    v.onSlash((clip: SlashClip) => fromPort.push(`${frame} slash ${clip}`));
    v.onThrow((kind) => fromPort.push(`${frame} throw ${kind}`));
    const note = (events: readonly ItemEvent[]): void => {
      for (const e of events) {
        if (e.type === 'slash') fromController.push(`${frame} slash ${e.action}`);
        else if (e.type === 'throw') fromController.push(`${frame} throw ${e.kind}`);
      }
    };
    let frame = 0;
    for (; frame < 500; frame++) {
      for (const s of script) {
        if (s.frame !== frame) continue;
        v.dispatch(s.input);
        note(c.handle(s.input));
      }
      v.update(DT, STILL);
      note(c.update(DT));
    }
    expect(fromPort.some((e) => e.includes('throw flashbang'))).toBe(true);
    expect(fromPort.filter((e) => e.includes('slash')).length).toBeGreaterThan(2);
    expect(fromPort).toEqual(fromController);
    expect(v.loadout.grenades.flashbang).toBe(c.loadout.grenades.flashbang);
  });

  it('draws bottom-right at any framebuffer size, mostly away from the top-left', () => {
    for (const [w, h] of [
      [160, 90],
      [200, 110],
      [400, 200],
    ] as const) {
      const v = vm();
      run(v, 1);
      const f = fb(w, h);
      v.draw(f);
      const [tl, tr, bl, br] = quadrants(f);
      expect(br, `${w}x${h}`).toBeGreaterThan(Math.max(tl, tr, bl));
      expect(tl).toBe(0);
    }
  });

  it('lowers the item out of view while holstering and draws it back', () => {
    const v = vm();
    run(v, 1);
    const before = fb(200, 110);
    v.draw(before);
    v.select('decoy');
    v.update(0.049, STILL);
    const holstered = fb(200, 110);
    v.draw(holstered);
    const drawn = (f: Framebuffer): number => quadrants(f).reduce((a, b) => a + b, 0);
    expect(drawn(holstered)).toBeLessThan(drawn(before));
    run(v, 1);
    expect(v.item).toBe('decoy');
  });

  it('paints the sleeve in the team colour', () => {
    const has = (f: Framebuffer, rgb: number): boolean => {
      const r = (rgb >> 16) & 0xff;
      const b = rgb & 0xff;
      // Shaded, so match the hue: the sleeve's dominant channel.
      return f.color.some((c) => (r > b ? ((c >> 16) & 0xff) > (c & 0xff) + 30 : (c & 0xff) > ((c >> 16) & 0xff) + 30));
    };
    for (const team of ['t', 'ct'] as const) {
      const v = vm();
      v.setTeam(team);
      run(v, 1);
      const f = fb(200, 110);
      v.draw(f);
      expect(has(f, SLEEVE[team].sleeve), team).toBe(true);
    }
  });
});

describe('terminal viewmodel motion', () => {
  /** Mean position of the drawn pixels at 200x110. */
  function centroid(v: ViewmodelPort): { x: number; y: number } {
    const f = fb(200, 110);
    v.draw(f);
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let i = 0; i < f.color.length; i++) {
      if (f.color[i] === BG) continue;
      sx += i % f.width;
      sy += Math.floor(i / f.width);
      n++;
    }
    return { x: sx / n, y: sy / n };
  }

  /**
   * Topmost drawn row at 400x200: the item's top edge. The centroid can't
   * show a drop, since the bottom edge clips the arm; the larger buffer
   * resolves the few-millimetre dips the web game uses.
   */
  function top(v: ViewmodelPort): number {
    const f = fb(400, 200);
    v.draw(f);
    const i = f.color.findIndex((c) => c !== BG);
    return Math.floor(i / f.width);
  }

  const settled = (): ViewmodelPort => {
    const v = vm();
    run(v, 1);
    return v;
  };

  const stepWith = (v: ViewmodelPort, seconds: number, state: Partial<MotionPlayerState>): void => {
    for (let i = 0; i < Math.round(seconds / DT); i++) v.update(DT, { ...STILL, ...state });
  };

  it('dips down on landing', () => {
    const base = top(settled());
    const v = settled();
    stepWith(v, 0.2, { onGround: false, velocity: { x: 0, y: -600, z: 0 } });
    // The dip peaks about 0.13 s after touchdown.
    stepWith(v, 0.13, {});
    expect(top(v)).toBeGreaterThan(base);
  });

  it('lowers the hand when crouched', () => {
    const base = top(settled());
    const v = settled();
    stepWith(v, 0.5, { duckFrac: 1 });
    expect(top(v)).toBeGreaterThan(base);
  });

  it('sways against a turn, opposite ways for opposite turns', () => {
    const base = centroid(settled());
    const turn = (dir: 1 | -1): number => {
      const v = settled();
      for (let i = 1; i <= 6; i++) v.update(DT, { ...STILL, yaw: dir * i * 3 });
      return centroid(v).x - base.x;
    };
    const left = turn(1);
    const right = turn(-1);
    expect(Math.abs(left)).toBeGreaterThan(0.3);
    expect(Math.sign(left)).toBe(-Math.sign(right));
  });

  it('bobs while running', () => {
    const v = settled();
    const running = { velocity: { x: 250, y: 0, z: 0 } };
    stepWith(v, 1, running);
    const a = centroid(v);
    stepWith(v, 0.09, running);
    const b = centroid(v);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.2);
  });
});
