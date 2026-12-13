import { SPEEDOMETER } from './speedometer.config';
import type { HopState } from './speedometer.types';

/** The web Hud's perfect-bhop flash: on a real jump (not a ledge drop) whose hop was perfect. */
export class PerfectHopFlash {
  private wasOnGround = true;
  private until = Number.NEGATIVE_INFINITY;

  constructor(private readonly jumpMinVy: number) {}

  /** `now` in ms. True while the flash shows. */
  update(player: HopState, now: number): boolean {
    const justJumped = this.wasOnGround && !player.onGround && player.velocity.y > this.jumpMinVy;
    this.wasOnGround = player.onGround;
    if (justJumped && player.lastHopQuality === 'perfect') this.until = now + SPEEDOMETER.perfectFlashMs;
    return now < this.until;
  }
}
