import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RateLimiter } from "../src/lib/limiter";

/** A fake clock: sleeping just moves time forward. */
function fakeClock() {
  let now = 1_000_000;
  return {
    now: () => now,
    sleep: async (ms: number) => {
      now += ms;
    },
    elapsed: (from: number) => now - from,
  };
}

describe("RateLimiter", () => {
  it("spaces requests by 1000/perSecond", async () => {
    const clock = fakeClock();
    const limiter = new RateLimiter({ perSecond: 10, perHour: 1000, now: clock.now, sleep: clock.sleep });
    const start = clock.now();
    for (let i = 0; i < 11; i++) await limiter.take();
    // 11 requests at 100 ms spacing: the last starts 1000 ms after the first.
    assert.equal(clock.elapsed(start), 1000);
  });

  it("never starts more than perHour inside a rolling hour", async () => {
    const clock = fakeClock();
    const limiter = new RateLimiter({ perSecond: 100, perHour: 5, now: clock.now, sleep: clock.sleep });
    const start = clock.now();
    for (let i = 0; i < 5; i++) await limiter.take();
    assert.equal(limiter.usedThisHour(), 5);
    await limiter.take();
    // The sixth waits until the first leaves the window.
    assert.equal(clock.elapsed(start), 3_600_000);
  });

  it("serves concurrent callers one at a time, in order", async () => {
    const clock = fakeClock();
    const limiter = new RateLimiter({ perSecond: 2, perHour: 100, now: clock.now, sleep: clock.sleep });
    const order: number[] = [];
    await Promise.all([1, 2, 3].map((n) => limiter.take().then(() => order.push(n))));
    assert.deepEqual(order, [1, 2, 3]);
  });

  it("rejects nonsense rates", () => {
    assert.throws(() => new RateLimiter({ perSecond: 0, perHour: 10 }));
  });
});
