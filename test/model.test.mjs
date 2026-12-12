import test from "node:test";
import assert from "node:assert/strict";
import { sample, merge, forecast, antigravity, spans } from "../model.ts";
const end = spans.weekly;
const read = (time, used, reset = end, label = "Weekly") =>
  sample("weekly", label, new Date(reset).toISOString(), time, used);

test("window average forecasts exhaustion without inventing earlier points", () => {
  const meter = read(end / 4, 50);
  assert.deepEqual(forecast(meter), { end: end / 2, left: 0, early: true });
  assert.deepEqual(meter.points, [[end / 4, 50]]);
});
test("below pace, idle, and just on pace", () => {
  assert.equal(forecast(read(end / 2, 20)).left, 60);
  assert.equal(forecast(read(end / 4, 0)).left, 100);
  assert.equal(forecast(read(end / 2, 50)).early, false);
});
test("unknown, new, empty and expired windows have no forecast", () => {
  for (const m of [
    sample("five-hour", "Session", null, 1, 0),
    read(10, 10),
    read(end / 2, 100),
    read(end, 70),
  ])
    assert.equal(forecast(m), null);
});
test("deduplicate cache hits, roll buckets forward, separate resets and models", () => {
  const first = read(300000, 10);
  const next = merge([first], read(400000, 20));
  assert.deepEqual(next.points, [[400000, 80]]);
  assert.deepEqual(merge([next], first), next);
  assert.equal(merge([next], read(600000, 25, end + 300)).points.length, 2);
  assert.equal(merge([next], read(600000, 25, end * 2)).points.length, 1);
  assert.equal(merge([next], read(600000, 25, end, "Fable")).points.length, 1);
});
test("Omarchy reports used fractions, rejects stale and invalid values", () => {
  const data = {
    id: "agy",
    limitsFetchedAt: 123,
    limitsStale: false,
    limits: [
      { label: "Weekly (7-day)", percent: 0.25 },
      { label: "Session (5-hour)", percent: 0 },
    ],
  };
  assert.deepEqual(
    antigravity(data).meters.map((m) => [m.kind, m.points[0][1]]),
    [
      ["weekly", 75],
      ["five-hour", 100],
    ],
  );
  assert.throws(() => antigravity({ ...data, limitsStale: true }));
  assert.throws(() =>
    antigravity({ ...data, limits: [{ label: "Weekly", percent: 120 }] }),
  );
});

import { codexResets } from "../model.ts";
test("banked resets require a fresh matching account and unexpired credits", () => {
  const now = Date.now();
  const record = {
    id: "codex",
    accountName: "a@example.com",
    limitsStale: false,
    limitsFetchedAt: now,
    resetCredits: {
      available: 2,
      nextExpiresAt: new Date(now + 60000).toISOString(),
    },
  };
  const read = (overrides = {}, email = "A@example.com") =>
    codexResets({ ...record, ...overrides }, email, now);
  assert.deepEqual(read(), {
    available: 2,
    expiresAt: now + 60000,
    checkedAt: now,
  });
  assert.equal(
    read({ resetCredits: { available: 1, nextExpiresAt: "" } }).expiresAt,
    null,
  );
  assert.equal(read({}, "other@example.com"), undefined);
  assert.equal(read({}, null), undefined);
  for (const patch of [
    { limitsStale: true },
    { limitsFetchedAt: now - 1200001 },
    { resetCredits: null },
    { resetCredits: { available: 0 } },
    { resetCredits: { available: 1, nextExpiresAt: "invalid" } },
    {
      resetCredits: {
        available: 1,
        nextExpiresAt: new Date(now).toISOString(),
      },
    },
  ])
    assert.equal(read(patch), undefined);
});
