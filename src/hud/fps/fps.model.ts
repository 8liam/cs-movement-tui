import { FPS_COUNTER } from './fps.config';

/** Averages frame time over a short window so the readout is steady. frame.fps is 0 in test apps. */
export class FpsMeter {
  private frames = 0;
  private sum = 0;
  private windowStart: number | null = null;
  private label = '';

  /** `frameMs` the frame's delta, `now` the frame's clock, both ms. Returns the current readout. */
  update(frameMs: number, now: number): string {
    this.windowStart ??= now;
    this.frames++;
    this.sum += frameMs;
    if (now - this.windowStart >= FPS_COUNTER.windowMs && this.sum > 0) {
      const avg = this.sum / this.frames;
      this.label = `${Math.round(1000 / avg)} fps · ${avg.toFixed(1)} ms`;
      this.frames = 0;
      this.sum = 0;
      this.windowStart = now;
    }
    return this.label;
  }
}
