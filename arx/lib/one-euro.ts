/**
 * One Euro filter — adaptive low-pass filter for pointer / hand tracking.
 * Fast movement -> high cutoff (responsive), stillness -> low cutoff (no jitter).
 * Timestamps are in seconds.
 */
class LowPass {
  private y: number | null = null;
  private s = 0;

  filter(value: number, alpha: number): number {
    if (this.y === null) {
      this.y = value;
    } else {
      this.y = alpha * value + (1 - alpha) * this.y;
    }
    return this.y;
  }

  get last(): number {
    return this.y ?? 0;
  }

  get raw(): number | null {
    return this.y;
  }

  reset(): void {
    this.y = null;
    this.s = 0;
  }

  set value(v: number | null) {
    this.y = v;
  }
}

function alpha(cutoff: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

export class OneEuroFilter {
  private xFilter = new LowPass();
  private dxFilter = new LowPass();

  constructor(
    private minCutoff = 1.0,
    private beta = 0.012,
    private dCutoff = 1.0,
  ) {}

  filter(value: number, timestamp: number): number {
    const dt = Math.max(1 / 240, Math.min(0.1, timestamp - (this.lastT ?? timestamp)));
    this.lastT = timestamp;

    const dx = (value - (this.xFilter.raw ?? value)) / dt;
    const edx = this.dxFilter.filter(dx, alpha(this.dCutoff, dt));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.xFilter.filter(value, alpha(cutoff, dt));
  }

  private lastT: number | null = null;

  reset(): void {
    this.xFilter.reset();
    this.dxFilter.reset();
    this.lastT = null;
  }
}

export class OneEuroPoint {
  private fx = new OneEuroFilter();
  private fy = new OneEuroFilter();

  filter(x: number, y: number, t: number): { x: number; y: number } {
    return { x: this.fx.filter(x, t), y: this.fy.filter(y, t) };
  }

  reset(): void {
    this.fx.reset();
    this.fy.reset();
  }
}
