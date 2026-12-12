import { hostname, homedir } from "node:os";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import {
  row,
  sample,
  antigravity,
  codexResets,
  merge,
  type Row,
} from "./model";

const inventory = z.object({
  resources: z.array(
    z.object({
      id: z.string(),
      scope: z.object({ hostName: z.string().optional() }),
    }),
  ),
});
const reading = z.object({
  accountKey: z.string().nullish(),
  observedAt: z.number(),
  usage: z.object({
    status: z.literal("ok"),
    accountEmail: z.string().nullish(),
    windows: z.array(
      z.object({
        kind: z.string().nullish(),
        label: z.string(),
        usedPercent: z.number().min(0).max(100),
        resetsAt: z.string().nullish(),
      }),
    ),
  }),
});
const saved = row.extend({ identity: z.string() });
export const rpcContract = defineRpcContract({
  runway: { input: z.object({ refresh: z.boolean() }), output: z.array(row) },
});

export default function plugin(bb: BbPluginApi) {
  let stopped = false;
  async function omarchy(id: "agy" | "codex"): Promise<unknown> {
    const state = process.env.XDG_STATE_HOME || join(homedir(), ".local/state");
    return JSON.parse(
      await readFile(join(state, "omarchy/agents/usage", id + ".json"), "utf8"),
    );
  }
  async function collect(name: Row["name"], refresh: boolean) {
    if (name === "Antigravity") {
      return { ...antigravity(await omarchy("agy")), resets: undefined };
    }
    const pluginId =
      name === "Claude" ? "provider-claude-code" : "provider-codex";
    const { resources } = await bb.sdk.plugins.callRpc({
      pluginId,
      method: "provider-usage.v1.listResources",
      input: {},
      outputSchema: inventory,
    });
    const local =
      resources.find((r) => r.scope.hostName === hostname()) ??
      (resources.length === 1 ? resources[0] : undefined);
    if (!local) throw Error("No local provider");
    const result = await bb.sdk.plugins.callRpc({
      pluginId,
      method: "provider-usage.v1.getResource",
      input: { resourceId: local.id, refresh },
      outputSchema: reading,
    });
    return {
      resets:
        name === "Codex" && local.scope.hostName === hostname()
          ? codexResets(
              await omarchy("codex").catch(() => null),
              result.usage.accountEmail,
              Date.now(),
            )
          : undefined,
      account: result.accountKey || result.usage.accountEmail || local.id,
      meters: result.usage.windows.flatMap((w) =>
        w.kind === "weekly" || w.kind === "five-hour"
          ? [
              sample(
                w.kind,
                w.label,
                w.resetsAt ?? null,
                result.observedAt,
                w.usedPercent,
              ),
            ]
          : [],
      ),
    };
  }

  const names = ["Claude", "Codex", "Antigravity"] as const;
  let pending: Promise<Row[]> | undefined;
  async function update(name: Row["name"], refresh: boolean): Promise<Row> {
    const prior = saved.safeParse(await bb.storage.kv.get(name));
    const old = prior.success ? prior.data : undefined;
    try {
      const { account, meters, resets } = await collect(name, refresh);
      const identity = createHash("sha256")
        .update(account || name)
        .digest("hex");
      const previous = old?.identity === identity ? old.meters : [];
      const next = saved.parse({
        name,
        identity,
        issue: meters.length ? "" : "No limits reported",
        meters: meters.map((m) => merge(previous, m)),
      });
      if (!stopped) await bb.storage.kv.set(name, next);
      return row.parse(resets ? { ...next, resets } : next);
    } catch {
      return {
        name,
        issue:
          name === "Antigravity"
            ? "Omarchy usage unavailable"
            : "Check BB provider sign-in",
        meters: old?.meters ?? [],
      };
    }
  }
  function poll(refresh: boolean) {
    return (pending ??= Promise.all(
      names.map((n) => update(n, refresh)),
    ).finally(() => {
      pending = undefined;
    }));
  }
  bb.rpc.register(rpcContract, { runway: ({ refresh }) => poll(refresh) });
  const tick = () => {
    void poll(false).catch(() => bb.log.warn("Unable to store quota history"));
  };
  const timer = setInterval(tick, 300000);
  bb.onDispose(() => {
    stopped = true;
    clearInterval(timer);
  });
  tick();
}
