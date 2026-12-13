// Grenades and detonation effects as renderer boxes. Replaces the web game's
// GrenadeFx (GLTF grenade props, additive flash sphere with a light, decoy ring).

import { DECOY_CONFIG, type GrenadeKind, type GrenadeState, type Vec3 } from '../gamemode';
import type { DynamicBox } from '../render/render.types';
import { GRENADE_FX } from './chasemod.config';
import { GRENADE_BOX, MATCH_FX } from './match.config';

interface Burst {
  readonly kind: GrenadeKind;
  readonly pos: Vec3;
  age: number;
}

/** An axis-aligned cube of edge `size` centred on (x, y, z). */
export function cube(x: number, y: number, z: number, size: number, color: number): DynamicBox {
  const h = size / 2;
  return { min: { x: x - h, y: y - h, z: z - h }, max: { x: x + h, y: y + h, z: z + h }, color };
}

export class MatchFx {
  private readonly bursts: Burst[] = [];

  detonate(kind: GrenadeKind, pos: Vec3): void {
    this.bursts.push({ kind, pos: { x: pos.x, y: pos.y, z: pos.z }, age: 0 });
  }

  update(dt: number): void {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      if (b === undefined) continue;
      b.age += dt;
      if (b.age >= lifeOf(b.kind)) this.bursts.splice(i, 1);
    }
  }

  clear(): void {
    this.bursts.length = 0;
  }

  /** Grenades in state, extrapolated `lead` s along velocity since the last rule step. */
  grenadeBoxes(grenades: readonly GrenadeState[], lead: number, out: DynamicBox[]): void {
    for (const g of grenades) {
      const color = GRENADE_FX.placeholder.color[g.kind];
      out.push(cube(g.pos.x + g.vel.x * lead, g.pos.y + g.vel.y * lead, g.pos.z + g.vel.z * lead, GRENADE_BOX.size, color));
    }
  }

  burstBoxes(out: DynamicBox[]): void {
    for (const b of this.bursts) {
      if (b.kind === 'flash') {
        const c = MATCH_FX.flashPop;
        const k = Math.min(1, b.age / c.duration);
        out.push(cube(b.pos.x, b.pos.y, b.pos.z, c.startSize + (c.endSize - c.startSize) * k, GRENADE_FX.flashPop.color));
        continue;
      }
      // Decoy: blocks on a ring growing to the freeze radius, then lingering (web easing).
      const ring = GRENADE_FX.decoyRing;
      const c = MATCH_FX.decoyRing;
      if (b.age > ring.duration + ring.linger) continue;
      const grow = Math.min(1, b.age / ring.duration);
      const r = DECOY_CONFIG.radius * Math.max(ring.startScale, 1 - (1 - grow) ** 3);
      const y = b.pos.y + c.lift + c.blockSize / 2;
      for (let i = 0; i < c.blocks; i++) {
        const a = (i / c.blocks) * Math.PI * 2;
        out.push(cube(b.pos.x + Math.cos(a) * r, y, b.pos.z + Math.sin(a) * r, c.blockSize, ring.color));
      }
    }
  }
}

function lifeOf(kind: GrenadeKind): number {
  return kind === 'flash' ? MATCH_FX.flashPop.duration : GRENADE_FX.decoyRing.duration + GRENADE_FX.decoyRing.linger;
}
