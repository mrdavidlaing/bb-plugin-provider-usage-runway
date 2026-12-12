import { useState, useEffect, useCallback } from "react";
import { definePluginApp, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "./server";
import { forecast, spans, type Kind, type Meter, type Row } from "./model";

const colors = { Claude: "#db865f", Codex: "#20b694", Antigravity: "#709df6" };
const time = (t: number) =>
  new Date(t).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
const pct = (n: number) => Number(n.toFixed(1)) + "%";
const muted = "var(--muted-foreground)";
const line = "1px solid var(--sidebar-border, var(--border))";
const flex = { display: "flex", alignItems: "center", gap: 6 };
const button = { borderRadius: 6, padding: "4px 7px", cursor: "pointer" };
function Chart({
  m,
  color,
  stale,
}: {
  m: Meter;
  color: string;
  stale: boolean;
}) {
  const [probe, setProbe] = useState<number | null>(null);
  const [at, left] = m.points.at(-1)!;
  const reset = m.reset!;
  const span = spans[m.kind];
  const x = (t: number) =>
    Math.max(0, Math.min(260, 260 * (1 - (reset - t) / span)));
  const y = (p: number) => 59 - p * 0.54;
  const outlook = stale ? null : forecast(m);
  const risk = outlook?.early;
  const accent = risk || !left ? "#df7459" : color;
  const selected =
    probe === null
      ? null
      : m.points.reduce((a, b) =>
          Math.abs(x(a[0]) - probe) < Math.abs(x(b[0]) - probe) ? a : b,
        );
  const summary = stale
    ? "Last known reading"
    : !left
      ? "Limit reached"
      : !outlook
        ? "Collecting data"
        : risk
          ? "Runs out " + time(outlook.end)
          : pct(outlook.left) + " left at reset";
  return (
    <>
      <svg
        role="img"
        aria-label={pct(left) + " remaining. " + summary}
        viewBox="-4 0 268 64"
        preserveAspectRatio="none"
        style={{
          width: "100%",
          height: 60,
          display: "block",
          cursor: "crosshair",
        }}
        onPointerLeave={() => setProbe(null)}
        onPointerMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          setProbe(((e.clientX - b.left) * 268) / b.width - 4);
        }}
      >
        {[5, 32, 59].map((h) => (
          <path
            key={h}
            d={"M0 " + h + "h260"}
            stroke="currentColor"
            opacity=".1"
          />
        ))}
        <path
          d="M0 5L260 59"
          stroke="currentColor"
          strokeDasharray="2 3"
          opacity=".45"
        />
        <polyline
          fill="none"
          stroke={color}
          strokeWidth="2"
          points={m.points.map(([t, p]) => x(t) + "," + y(p)).join(" ")}
        />
        {outlook && (
          <path
            d={`M${x(at)} ${y(left)} L${x(outlook.end)} ${y(outlook.left)}`}
            stroke={accent}
            strokeWidth="2"
            strokeDasharray="5 3"
          />
        )}
        <circle cx={x(at)} cy={y(left)} r="3.3" fill={color} />
        {selected && (
          <g stroke="currentColor">
            <path d={"M" + x(selected[0]) + " 5v54"} opacity=".4" />
            <circle
              cx={x(selected[0])}
              cy={y(selected[1])}
              r="3"
              fill={color}
            />
          </g>
        )}
      </svg>
      <div
        style={{
          ...flex,
          justifyContent: "space-between",
          fontSize: 11,
          color: muted,
          flexWrap: "wrap",
          rowGap: 1,
        }}
      >
        <span style={{ color: risk ? accent : undefined }}>
          {selected ? time(selected[0]) + " · " + pct(selected[1]) : summary}
        </span>
        <span title={new Date(reset).toLocaleString()}>↻ {time(reset)}</span>
      </div>
    </>
  );
}

function Provider({ data, kind }: { data: Row; kind: Kind }) {
  const [choice, choose] = useState("");
  const meters = data.meters.filter((m) => m.kind === kind);
  const m = meters.find((item) => item.label === choice) ?? meters[0];
  const color = colors[data.name];
  const [at, left] = m?.points.at(-1) ?? [0, 0];
  const stale =
    !!data.issue ||
    Date.now() - at > 1200000 ||
    (!!m?.reset && m.reset <= Date.now());
  return (
    <section
      style={{ borderTop: line, padding: "10px 12px" }}
      title={at ? "Sampled " + time(at) : undefined}
    >
      <div style={flex}>
        <span
          style={{ background: color, width: 8, height: 8, borderRadius: 8 }}
        />
        <strong style={{ fontWeight: 600 }}>{data.name}</strong>
        {meters.length > 1 && (
          <select
            aria-label={data.name + " limit"}
            style={{
              minWidth: 0,
              maxWidth: "38%",
              fontSize: 11,
              background: "transparent",
              color: muted,
            }}
            value={m.label}
            onChange={(e) => choose(e.target.value)}
          >
            {meters.map((v) => (
              <option key={v.label}>{v.label}</option>
            ))}
          </select>
        )}
        <span style={{ marginLeft: "auto", whiteSpace: "nowrap" }}>
          {m && (
            <>
              <b>{pct(left)}</b> left
            </>
          )}
        </span>
      </div>
      {(data.issue || stale || !m) && (
        <div style={{ color: muted, fontSize: 11 }}>
          {data.issue ||
            (!m ? "No reading for this window" : "Stale · " + time(at))}
        </div>
      )}
      {m &&
        (m.reset ? (
          <Chart m={m} color={color} stale={stale} />
        ) : (
          <div style={{ color: muted, fontSize: 11 }}>No active reset time</div>
        ))}
      {data.name === "Codex" && data.resets && (
        <div
          style={{
            ...flex,
            marginTop: 7,
            paddingTop: 7,
            borderTop: line,
            justifyContent: "space-between",
            flexWrap: "wrap",
          }}
          title={"Omarchy checked " + time(data.resets.checkedAt)}
        >
          <div>
            <strong>
              {data.resets.available}{" "}
              {data.resets.available === 1 ? "reset" : "resets"} available
            </strong>
            {data.resets.expiresAt && (
              <div style={{ fontSize: 11, color: muted }}>
                {data.resets.available === 1 ? "Expires" : "Next expiry"}{" "}
                {time(data.resets.expiresAt)}
              </div>
            )}
          </div>
          <a
            href="https://chatgpt.com/codex/settings/usage"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Use reset in Codex usage settings (opens in a new tab)"
            style={{
              color: "inherit",
              textDecoration: "underline",
              textUnderlineOffset: 3,
            }}
          >
            Use reset ↗
          </a>
        </div>
      )}
    </section>
  );
}

function Runway() {
  const rpc = useRpc<typeof rpcContract>();
  const [kind, setKind] = useState<Kind>("weekly");
  const [rows, setRows] = useState<Row[]>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    async (refresh: boolean) => {
      setBusy(true);
      try {
        setRows(await rpc.call("runway", { refresh }));
        setError(false);
      } catch {
        setError(true);
      } finally {
        setBusy(false);
      }
    },
    [rpc],
  );
  useEffect(() => {
    void load(false);
    const timer = setInterval(() => void load(false), 60000);
    return () => clearInterval(timer);
  }, [load]);
  return (
    <div
      style={{
        minHeight: 0,
        maxHeight: "70vh",
        overflowY: "auto",
        fontSize: 12,
        fontVariantNumeric: "tabular-nums",
        lineHeight: 1.45,
      }}
    >
      <header style={{ ...flex, padding: "8px 10px", flexWrap: "wrap" }}>
        <strong style={{ marginRight: "auto", fontSize: 13 }}>Runway</strong>
        {(["weekly", "five-hour"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            style={{
              ...button,
              background: kind === k ? "var(--sidebar-accent)" : "transparent",
              color: kind === k ? "inherit" : muted,
            }}
            onClick={() => setKind(k)}
          >
            {k === "weekly" ? "Weekly" : "5 hours"}
          </button>
        ))}
        <button
          style={{ ...button, fontSize: 16 }}
          aria-label="Refresh usage"
          title="Refresh BB usage and reread Omarchy"
          disabled={busy}
          onClick={() => void load(true)}
        >
          {busy ? "…" : "↻"}
        </button>
      </header>
      {error ? (
        <div role="alert" style={{ padding: 12 }}>
          Couldn’t load readings. Try refreshing.
        </div>
      ) : rows ? (
        rows.map((data) => (
          <Provider key={data.name + kind} data={data} kind={kind} />
        ))
      ) : (
        <div style={{ padding: 12 }}>Reading quotas…</div>
      )}
      <div
        style={{
          ...flex,
          justifyContent: "space-evenly",
          padding: 8,
          borderTop: line,
          color: muted,
          fontSize: 11,
        }}
      >
        {["History", "Even pace", "Forecast"].map((s, i) => (
          <span key={s} style={flex}>
            <svg width="15" height="4">
              <path
                d="M0 2h15"
                stroke="currentColor"
                strokeWidth="2"
                strokeDasharray={["none", "1 2", "5 3"][i]}
              />
            </svg>
            {s}
          </span>
        ))}
      </div>
    </div>
  );
}
export default definePluginApp((app) => {
  app.experimental_sidebarFooter.register({
    kind: "disclosure",
    id: "runway",
    label: "Provider usage runway",
    icon: "ChartColumn",
    component: Runway,
  });
  app.slots.settingsSection({ id: "runway", component: Runway });
});
