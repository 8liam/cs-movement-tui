import { fallDamageFor } from './fallDamage';

/** What the tracker reads off a PlayerController, before and after its tick. */
export interface FallBody {
  readonly onGround: boolean;
  readonly velocity: { readonly y: number };
  readonly onLadder: object | null;
  readonly surfing: boolean;
}

/**
 * Impact speed of one body's falls. The library resets its own internal
 * fallVelocity to 0 inside the same tick() call a landing is detected, before
 * we ever get to read it back — so impact speed has to be tracked
 * independently, the same way, one tick early.
 *
 * Call `before` right before the controller ticks and `after` right after.
 */
export class FallTracker {
  private speed = 0;
  private wasGrounded = true;

  before(body: FallBody): void {
    this.wasGrounded = body.onGround;
    if (!body.onGround) this.speed = Math.max(this.speed, -body.velocity.y);
  }

  /**
   * Fall damage for this tick: non-zero only on the tick the body lands.
   * A ladder or surf ramp touched mid-fall forgives the fall so far, not the
   * rest; landing in water forgives it all.
   */
  after(body: FallBody, inWater: boolean): number {
    // Both onLadder and surfing reflect contact made DURING the tick that
    // just ran (checkLadder/tryPlayerMove set them before this point), so
    // checking post-tick catches a touch the instant it happens. Neither is
    // free-fall — you're gripping the ladder or riding the ramp, not
    // dropping under gravity — so both reset the high-water mark rather
    // than negating damage outright: jump off a ladder (or step off a
    // ramp) partway down a big drop and the REMAINING fall still hurts,
    // only what happened up to that touch is forgiven.
    if (!this.wasGrounded && (body.onLadder !== null || body.surfing)) this.speed = 0;
    if (this.wasGrounded || !body.onGround) return 0;
    const damage = inWater ? 0 : fallDamageFor(this.speed);
    this.speed = 0;
    return damage;
  }

  reset(): void {
    this.speed = 0;
    this.wasGrounded = true;
  }
}
