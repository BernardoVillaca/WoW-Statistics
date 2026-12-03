/**
 * Keeps us inside Blizzard's API quota (documented as 100 requests a second and 36,000 an hour
 * per client). `take()` resolves when a request may start:
 *  - requests are spaced at least 1000/perSecond ms apart;
 *  - no more than `perHour` start inside any rolling hour.
 * The clock and sleep are injectable so tests run instantly.
 */
export type LimiterOptions = {
  perSecond: number;
  perHour: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

export class RateLimiter {
  private readonly spacing: number;
  private readonly perHour: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private nextSlot = 0;
  /** Start times inside the last hour, oldest first. */
  private readonly window: number[] = [];
  private chain: Promise<void> = Promise.resolve();

  constructor(options: LimiterOptions) {
    if (options.perSecond <= 0 || options.perHour <= 0) throw new Error("limiter rates must be positive");
    this.spacing = 1000 / options.perSecond;
    this.perHour = options.perHour;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  /** Waits for a slot. Calls are served in order. */
  take(): Promise<void> {
    const turn = this.chain.then(() => this.wait());
    this.chain = turn.catch(() => undefined);
    return turn;
  }

  /** Requests started in the last hour. */
  usedThisHour(): number {
    this.prune(this.now());
    return this.window.length;
  }

  private prune(at: number) {
    while (this.window.length && this.window[0]! <= at - 3_600_000) this.window.shift();
  }

  private async wait(): Promise<void> {
    for (;;) {
      const at = this.now();
      this.prune(at);
      let delay = Math.max(0, this.nextSlot - at);
      if (this.window.length >= this.perHour) {
        delay = Math.max(delay, this.window[0]! + 3_600_000 - at);
      }
      if (delay <= 0) break;
      await this.sleep(delay);
    }
    const start = this.now();
    this.window.push(start);
    this.nextSlot = start + this.spacing;
  }
}
