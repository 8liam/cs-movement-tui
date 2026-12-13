// Port of the web DamageHud's state: vignette peak and decay, and arcs that
// re-aim as the player turns. Drawing is separate (damage.component, screen-fx).
import { DAMAGE_ARC, DAMAGE_VIGNETTE } from '../../ui/DamageHud.config';
import type { DamageEvent, DamageViewState } from '../../ui/DamageHud.types';
import { fadeAt, sourceAngle, vignettePeak } from '../../ui/damage-math';
import type { ArcView, DamageArc } from './damage.types';

export class DamageIndicator {
  private readonly arcList: DamageArc[] = [];
  private peak = 0;
  private age = Number.POSITIVE_INFINITY;
  private view: DamageViewState = { yaw: 0, position: { x: 0, z: 0 } };

  hit(event: DamageEvent): void {
    const peak = vignettePeak(event.damage);
    if (peak === 0) return;
    // A second hit while the first still shows never dims the screen.
    this.peak = Math.max(this.vignette(), peak);
    this.age = 0;
    if (event.source.kind === 'unknown') return;
    this.arcList.push({ source: event.source, peak: Math.max(peak, DAMAGE_VIGNETTE.minPeak * 2), age: 0 });
    while (this.arcList.length > DAMAGE_ARC.max) this.arcList.shift();
  }

  /** Per frame: decay, and remember the view the arcs aim from. */
  update(dt: number, view: DamageViewState): void {
    this.view = view;
    this.age += dt;
    for (let i = this.arcList.length - 1; i >= 0; i--) {
      const arc = this.arcList[i];
      if (arc === undefined) continue;
      arc.age += dt;
      if (arc.age > DAMAGE_ARC.hold + DAMAGE_ARC.fade) this.arcList.splice(i, 1);
    }
  }

  clear(): void {
    this.peak = 0;
    this.age = Number.POSITIVE_INFINITY;
    this.arcList.length = 0;
  }

  /** Red edge opacity now, 0..1. */
  vignette(): number {
    return fadeAt(this.peak, this.age, DAMAGE_VIGNETTE.hold, DAMAGE_VIGNETTE.fade);
  }

  arcs(): ArcView[] {
    return this.arcList.map((arc) => ({
      angle: sourceAngle(arc.source, this.view.yaw, this.view.position),
      opacity: Math.min(1, fadeAt(arc.peak, arc.age, DAMAGE_ARC.hold, DAMAGE_ARC.fade)),
    }));
  }
}
