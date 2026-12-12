import { z } from "zod";

export const spans = { weekly: 7 * 86400000, "five-hour": 5 * 3600000 };
export type Kind = keyof typeof spans;
export const point = z.tuple([z.number(), z.number().min(0).max(100)]);
export type Point = z.infer<typeof point>;
export const meter = z.object({
  kind: z.enum(["weekly", "five-hour"]),
  label: z.string().max(120),
  reset: z.number().nullable(),
  points: z.array(point).min(1).max(2100),
});
export type Meter = z.infer<typeof meter>;
const resetBalance = z.object({
  available: z.number().int().positive(),
  expiresAt: z.number().nullable(),
  checkedAt: z.number(),
});

export function codexResets(
  raw: unknown,
  email: string | null | undefined,
  now: number,
) {
  if (!email?.trim()) return;
  const parsed = z
    .object({
      id: z.literal("codex"),
      accountName: z.string(),
      limitsStale: z.literal(false),
      limitsFetchedAt: z.number(),
      resetCredits: z.object({
        available: resetBalance.shape.available,
        nextExpiresAt: z.string().nullish(),
      }),
    })
    .safeParse(raw);
  if (!parsed.success) return;
  const { accountName, limitsFetchedAt, resetCredits } = parsed.data;
  if (
    accountName.trim().toLowerCase() !== email.trim().toLowerCase() ||
    limitsFetchedAt > now ||
    now - limitsFetchedAt > 20 * 60000
  )
    return;
  const expiresAt = resetCredits.nextExpiresAt
    ? Date.parse(resetCredits.nextExpiresAt)
    : null;
  if (expiresAt !== null && (!Number.isFinite(expiresAt) || expiresAt <= now))
    return;
  return {
    available: resetCredits.available,
    expiresAt,
    checkedAt: limitsFetchedAt,
  };
}

export const row = z.object({
  name: z.enum(["Claude", "Codex", "Antigravity"]),
  issue: z.string(),
  resets: resetBalance.optional(),
  meters: z.array(meter).max(16),
});
export type Row = z.infer<typeof row>;

export function sample(
  kind: Kind,
  label: string,
  reset: string | null,
  at: number,
  used: number,
): Meter {
  const end = Date.parse(reset ?? "");
  return meter.parse({
    kind,
    label,
    reset: Number.isFinite(end) ? end : null,
    points: [[at, 100 - used]],
  });
}

export function merge(old: Meter[], current: Meter): Meter {
  const prev = old.find(
    (m) => m.kind === current.kind && m.label === current.label,
  );
  if (
    !prev?.reset ||
    !current.reset ||
    Math.abs(prev.reset - current.reset) > 60000
  )
    return current;
  const next = current.points[0];
  const last = prev.points.at(-1)!;
  if (next[0] <= last[0]) return prev;
  const points = prev.points.filter(
    ([t]) => t >= current.reset! - spans[current.kind],
  );
  // Bound writes from repeated manual refreshes to one sample per five-minute bucket.
  if (Math.floor(next[0] / 300000) === Math.floor(last[0] / 300000))
    points.pop();
  return { ...current, points: [...points.slice(-2099), next] };
}

// Average consumption since the window opened. Never fabricate historical observations.
export function forecast(m: Meter) {
  if (!m.reset) return null;
  const [time, left] = m.points.at(-1)!;
  const start = m.reset - spans[m.kind];
  if (time - start < 300000 || time >= m.reset || left === 0) return null;
  const rate = (100 - left) / (time - start);
  const end = rate ? Math.min(m.reset, time + left / rate) : m.reset;
  return {
    end,
    left: Math.max(0, left - rate * (end - time)),
    early: end < m.reset,
  };
}

export function antigravity(raw: unknown) {
  const data = z
    .object({
      id: z.literal("agy"),
      limitsFetchedAt: z.number().positive(),
      limitsStale: z.boolean(),
      accountName: z.string().nullish(),
      limits: z.array(
        z.object({
          label: z.string(),
          percent: z.number().min(0).max(1),
          resetsAt: z.string().nullish(),
        }),
      ),
    })
    .parse(raw);
  if (data.limitsStale) throw Error("Stale Omarchy reading");
  return {
    account: data.accountName,
    meters: data.limits.flatMap((limit) => {
      const kind = /5-hour/i.test(limit.label)
        ? "five-hour"
        : /7-day|weekly/i.test(limit.label)
          ? "weekly"
          : null;
      return kind
        ? [
            sample(
              kind,
              limit.label,
              limit.resetsAt ?? null,
              data.limitsFetchedAt,
              limit.percent * 100,
            ),
          ]
        : [];
    }),
  };
}
