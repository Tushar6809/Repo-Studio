"use client";

import { StudioBuddy, type BuddyMood } from "@/components/StudioBuddy";
import {
  extractMoneyValue,
  formatPrice,
  formatUsd,
  getNumericPrice,
  type DiscoverResult,
  type InspectResponse,
  type WalletBalance,
} from "@/lib/monid";
import { useCallback, useEffect, useMemo, useState } from "react";

interface ToolsPanelProps {
  onSwitchMode: (mode: "repo" | "mcp" | "tools") => void;
}

type Screen = "ask" | "compare" | "run";
type SortBy = "price" | "latency" | "health";

const EXAMPLE_QUERIES = [
  "company enrichment for a domain",
  "amazon product prices",
  "linkedin company profile",
  "web search results",
  "text to speech",
];

function healthRank(status?: string): number {
  const s = (status ?? "").toLowerCase();
  if (s === "healthy" || s === "up") return 0;
  if (s === "stable") return 1;
  if (s === "degraded" || s === "slow") return 2;
  if (s === "outage" || s === "down" || s === "unavailable") return 4;
  return 3;
}

function healthColorClass(status?: string): string {
  const s = (status ?? "").toLowerCase();
  if (s === "healthy" || s === "up") return "health-green";
  if (s === "stable") return "health-amber";
  if (s === "degraded" || s === "slow") return "health-orange";
  if (s === "outage" || s === "down" || s === "unavailable") return "health-red";
  return "health-grey";
}

function formatLatency(ms?: number): string {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}

function extractSchemaFields(
  section: Record<string, unknown> | undefined,
): Array<{ key: string; type: string; description?: string; required?: boolean; defaultVal?: unknown }> {
  if (!section || typeof section !== "object") return [];
  const props =
    section.properties && typeof section.properties === "object"
      ? (section.properties as Record<string, Record<string, unknown>>)
      : null;
  const requiredSet = new Set(Array.isArray(section.required) ? (section.required as string[]) : []);

  if (props) {
    return Object.entries(props).map(([key, def]) => ({
      key,
      type: typeof def?.type === "string" ? def.type : "string",
      description: typeof def?.description === "string" ? def.description : undefined,
      required: requiredSet.has(key),
      defaultVal: def?.default ?? def?.example,
    }));
  }

  return Object.entries(section)
    .filter(([k]) => k !== "type" && k !== "required" && k !== "additionalProperties")
    .map(([key, val]) => {
      const def = val && typeof val === "object" && !Array.isArray(val) ? (val as Record<string, unknown>) : null;
      return {
        key,
        type: def && typeof def.type === "string" ? def.type : typeof val === "number" ? "number" : typeof val === "boolean" ? "boolean" : "string",
        description: def && typeof def.description === "string" ? def.description : undefined,
        required: def ? Boolean(def.required) : false,
        defaultVal: def ? (def.default ?? def.example) : typeof val === "string" || typeof val === "number" || typeof val === "boolean" ? val : undefined,
      };
    });
}

function prefillFromQuery(
  fields: Array<{ key: string; defaultVal?: unknown }>,
  query: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const domainMatch = query.match(/\b([a-z0-9-]+\.[a-z]{2,})\b/i);
  const urlMatch = query.match(/https?:\/\/[^\s]+/i);

  for (const f of fields) {
    if (f.defaultVal !== undefined) {
      out[f.key] = f.defaultVal;
      continue;
    }
    const k = f.key.toLowerCase();
    if (urlMatch && (k.includes("url") || k.includes("link"))) {
      out[f.key] = urlMatch[0];
    } else if (domainMatch && (k.includes("domain") || k.includes("host") || k.includes("company"))) {
      out[f.key] = domainMatch[1];
    } else if (k === "query" || k === "q" || k === "text" || k === "prompt" || k === "search") {
      out[f.key] = query;
    } else {
      out[f.key] = "";
    }
  }
  return out;
}

function isFlatObjectArray(val: unknown): val is Array<Record<string, unknown>> {
  if (!Array.isArray(val) || val.length === 0) return false;
  return val.every(
    (item) =>
      item !== null &&
      typeof item === "object" &&
      !Array.isArray(item) &&
      Object.values(item).every((v) => v === null || typeof v !== "object"),
  );
}

function CollapsibleTree({ data, label }: { data: unknown; label?: string }) {
  const [open, setOpen] = useState(true);
  if (data === null || typeof data !== "object") {
    return (
      <div className="tree-leaf">
        {label && <span className="tree-key">{label}: </span>}
        <span className="tree-val">{String(data)}</span>
      </div>
    );
  }
  const entries = Array.isArray(data)
    ? data.map((v, i) => [String(i), v] as const)
    : Object.entries(data as Record<string, unknown>);

  return (
    <div className="tree-node">
      <button type="button" className="tree-toggle" onClick={() => setOpen((o) => !o)}>
        <span>{open ? "▾" : "▸"}</span>
        <span>{label ?? (Array.isArray(data) ? `Array (${data.length})` : "Object")}</span>
      </button>
      {open && (
        <div className="tree-children">
          {entries.map(([k, v]) => (
            <CollapsibleTree key={k} label={k} data={v} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function ToolsPanel({ onSwitchMode }: ToolsPanelProps) {
  const [screen, setScreen] = useState<Screen>("ask");

  // Wallet
  const [wallet, setWallet] = useState<WalletBalance | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [walletBeforeRun, setWalletBeforeRun] = useState<number | null>(null);

  // Screen 1: Ask
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(6);
  const [includeUnavailable, setIncludeUnavailable] = useState(false);

  // Screen 2: Compare
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discoverResults, setDiscoverResults] = useState<DiscoverResult[]>([]);
  const [sortBy, setSortBy] = useState<SortBy>("price");
  const [expandedAltKey, setExpandedAltKey] = useState<string | null>(null);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [selectedDiscoverItem, setSelectedDiscoverItem] = useState<DiscoverResult | null>(null);

  // Right Inspector
  const [isInspecting, setIsInspecting] = useState(false);
  const [inspectData, setInspectData] = useState<InspectResponse | null>(null);

  // Screen 3: Run
  const [bodyValues, setBodyValues] = useState<Record<string, unknown>>({});
  const [queryValues, setQueryValues] = useState<Record<string, unknown>>({});
  const [pathValues, setPathValues] = useState<Record<string, unknown>>({});
  const [rawJsonInput, setRawJsonInput] = useState("{}");
  const [maxCost, setMaxCost] = useState<string>("0.05");
  const [isRunning, setIsRunning] = useState(false);
  const [runResult, setRunResult] = useState<Record<string, unknown> | null>(null);
  const [resultTab, setResultTab] = useState<"ui" | "json">("ui");
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(true);

  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const fetchWallet = useCallback(async (): Promise<WalletBalance | null> => {
    try {
      const res = await fetch("/api/monid/wallet");
      const data = (await res.json()) as WalletBalance & { error?: string; message?: string };
      if (!res.ok) {
        setWalletError(data.error || data.message || `HTTP ${res.status}`);
        return null;
      }
      setWallet(data);
      setWalletError(null);
      return data;
    } catch {
      setWalletError("Could not reach wallet balance.");
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/monid/wallet")
      .then(async (res) => {
        const data = (await res.json()) as WalletBalance & { error?: string; message?: string };
        if (!active) return;
        if (!res.ok) {
          setWalletError(data.error || data.message || `HTTP ${res.status}`);
          return;
        }
        setWallet(data);
        setWalletError(null);
      })
      .catch(() => {
        if (active) setWalletError("Could not reach wallet balance.");
      });
    return () => {
      active = false;
    };
  }, []);

  const handleDiscover = async (e?: React.FormEvent, overrideQuery?: string) => {
    e?.preventDefault();
    const q = (overrideQuery ?? query).trim();
    if (!q) {
      setErrorBanner("Describe the data or generation job you need.");
      return;
    }

    setErrorBanner(null);
    setIsDiscovering(true);
    setScreen("compare");
    setSelectedRowKey(null);
    setSelectedDiscoverItem(null);
    setInspectData(null);

    try {
      const res = await fetch("/api/monid/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q, limit, includeUnavailable }),
      });
      const data = (await res.json()) as {
        results?: DiscoverResult[];
        error?: string;
        message?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || data.message || `Discover failed (HTTP ${res.status})`);
      }
      setDiscoverResults(Array.isArray(data.results) ? data.results : []);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Discover failed.");
      setDiscoverResults([]);
    } finally {
      setIsDiscovering(false);
    }
  };

  const handleSelectRow = async (item: DiscoverResult) => {
    const key = `${item.provider}::${item.endpoint}`;
    setSelectedRowKey(key);
    setSelectedDiscoverItem(item);
    setIsInspecting(true);
    setInspectData(null);
    setErrorBanner(null);

    try {
      const res = await fetch("/api/monid/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: item.provider, endpoint: item.endpoint }),
      });
      const data = (await res.json()) as InspectResponse & { error?: string; message?: string };
      if (!res.ok) {
        throw new Error(data.error || data.message || `Inspect failed (HTTP ${res.status})`);
      }
      setInspectData(data);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Inspect failed.");
    } finally {
      setIsInspecting(false);
    }
  };

  const sortedResults = useMemo(() => {
    const list = [...discoverResults];
    list.sort((a, b) => {
      if (sortBy === "price") {
        const pa = getNumericPrice(a.price) ?? Number.POSITIVE_INFINITY;
        const pb = getNumericPrice(b.price) ?? Number.POSITIVE_INFINITY;
        if (pa !== pb) return pa - pb;
        return healthRank(a.metrics?.status) - healthRank(b.metrics?.status);
      }
      if (sortBy === "latency") {
        const la = a.metrics?.runTimeMs?.p50 ?? Number.POSITIVE_INFINITY;
        const lb = b.metrics?.runTimeMs?.p50 ?? Number.POSITIVE_INFINITY;
        return la - lb;
      }
      return healthRank(a.metrics?.status) - healthRank(b.metrics?.status);
    });
    return list;
  }, [discoverResults, sortBy]);

  const cheapestHealthyKey = useMemo(() => {
    const healthy = sortedResults.filter((r) => healthRank(r.metrics?.status) <= 1);
    if (healthy.length === 0) return null;
    const cheapest = [...healthy].sort(
      (a, b) =>
        (getNumericPrice(a.price) ?? Number.POSITIVE_INFINITY) -
        (getNumericPrice(b.price) ?? Number.POSITIVE_INFINITY),
    )[0];
    return cheapest ? `${cheapest.provider}::${cheapest.endpoint}` : null;
  }, [sortedResults]);

  const bodyFields = useMemo(
    () => extractSchemaFields(inspectData?.input?.body ?? inspectData?.inputSchema?.body),
    [inspectData],
  );
  const queryFields = useMemo(
    () =>
      extractSchemaFields(inspectData?.input?.queryParams ?? inspectData?.inputSchema?.queryParams),
    [inspectData],
  );
  const pathFields = useMemo(
    () =>
      extractSchemaFields(inspectData?.input?.pathParams ?? inspectData?.inputSchema?.pathParams),
    [inspectData],
  );

  const openRunScreen = () => {
    if (!selectedDiscoverItem) return;
    setBodyValues(prefillFromQuery(bodyFields, query));
    setQueryValues(prefillFromQuery(queryFields, query));
    setPathValues(prefillFromQuery(pathFields, query));
    setRawJsonInput("{}");
    const est = getNumericPrice(inspectData?.price ?? selectedDiscoverItem.price);
    setMaxCost(est !== null ? String(est) : "0.05");
    setRunResult(null);
    setResultTab("ui");
    setScreen("run");
  };

  const handleExecuteRun = async () => {
    if (!selectedDiscoverItem) return;
    setErrorBanner(null);
    setIsRunning(true);
    setRunResult(null);

    const before = await fetchWallet();
    const beforeBal = extractMoneyValue(before?.balance ?? wallet?.balance);
    setWalletBeforeRun(beforeBal);

    let bodyPayload: Record<string, unknown> = { ...bodyValues };
    if (bodyFields.length === 0 && queryFields.length === 0 && pathFields.length === 0) {
      try {
        const parsed = JSON.parse(rawJsonInput);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          bodyPayload = parsed as Record<string, unknown>;
        }
      } catch {
        setErrorBanner("Input JSON is invalid.");
        setIsRunning(false);
        return;
      }
    }

    const parsedMaxCost = parseFloat(maxCost);

    try {
      const res = await fetch("/api/monid/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: selectedDiscoverItem.provider,
          endpoint: selectedDiscoverItem.endpoint,
          maxCost: Number.isFinite(parsedMaxCost) ? parsedMaxCost : undefined,
          input: {
            body: bodyPayload,
            queryParams: queryValues,
            pathParams: pathValues,
          },
        }),
      });

      let data = (await res.json()) as Record<string, unknown>;
      if (!res.ok && !data.status) {
        throw new Error(String(data.error || data.message || `Run failed (HTTP ${res.status})`));
      }

      // Poll if still running
      const runId = typeof data.runId === "string" ? data.runId : null;
      let attempts = 0;
      while (
        runId &&
        data.status !== "COMPLETED" &&
        data.status !== "BLOCKED" &&
        data.status !== "FAILED" &&
        data.status !== "STOPPED" &&
        data.status !== "TIMED_OUT" &&
        attempts < 25
      ) {
        await new Promise((r) => setTimeout(r, 1200));
        const pollRes = await fetch(`/api/monid/run?runId=${encodeURIComponent(runId)}`);
        if (!pollRes.ok) break;
        data = (await pollRes.json()) as Record<string, unknown>;
        attempts++;
      }

      setRunResult(data);
      await fetchWallet();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Run failed.");
    } finally {
      setIsRunning(false);
    }
  };

  const buddyMood: BuddyMood = errorBanner
    ? "error"
    : isDiscovering || isInspecting || isRunning
      ? "thinking"
      : runResult?.status === "COMPLETED" || discoverResults.length > 0
        ? "happy"
        : "idle";

  const estimatedLabel = formatPrice(
    inspectData?.price ?? selectedDiscoverItem?.price,
    inspectData?.tags ?? selectedDiscoverItem?.tags,
  );

  const actualChargeNum = useMemo(() => {
    if (!runResult) return null;
    for (const k of ["cost", "charged", "charge", "amount", "actualCost"]) {
      const val = extractMoneyValue(runResult[k]);
      if (val !== null) return val;
    }
    const p = runResult.price as Record<string, unknown> | undefined;
    if (p) {
      const amt = extractMoneyValue(p.amount);
      if (amt !== null) return amt;
    }
    return null;
  }, [runResult]);

  const walletBalanceNum = extractMoneyValue(wallet?.balance);

  const renderCompletedOutput = (output: unknown) => {
    if (isFlatObjectArray(output)) {
      const cols = Array.from(new Set(output.flatMap((row) => Object.keys(row))));
      const sorted = [...output].sort((a, b) => {
        if (!sortCol) return 0;
        const va = String(a[sortCol] ?? "");
        const vb = String(b[sortCol] ?? "");
        return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
      });
      return (
        <div className="monid-table-wrap">
          <table className="monid-table">
            <thead>
              <tr>
                {cols.map((col) => (
                  <th key={col}>
                    <button
                      type="button"
                      className="table-sort-btn"
                      onClick={() => {
                        if (sortCol === col) setSortAsc((s) => !s);
                        else {
                          setSortCol(col);
                          setSortAsc(true);
                        }
                      }}
                    >
                      {col} {sortCol === col ? (sortAsc ? "↑" : "↓") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((row, i) => (
                <tr key={i}>
                  {cols.map((col) => (
                    <td key={col}>{row[col] === null || row[col] === undefined ? "—" : String(row[col])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }

    if (
      output !== null &&
      typeof output === "object" &&
      !Array.isArray(output) &&
      Object.values(output).every((v) => v === null || typeof v !== "object")
    ) {
      return (
        <div className="kv-grid">
          {Object.entries(output as Record<string, unknown>).map(([k, v]) => (
            <div key={k} className="kv-card">
              <div className="kv-key">{k}</div>
              <div className="kv-val">{v === null || v === undefined ? "—" : String(v)}</div>
            </div>
          ))}
        </div>
      );
    }

    return (
      <div className="tree-container">
        <CollapsibleTree data={output} />
      </div>
    );
  };

  return (
    <div className="mcp-app">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-brand">
          <StudioBuddy mood={buddyMood} size="sm" />
          <span className="brand-title">Tools</span>
          <div className="mode-switch" role="tablist" aria-label="Workspace Mode">
            <button type="button" role="tab" aria-selected={false} className="mode-btn" onClick={() => onSwitchMode("repo")}>
              GitHub Repo
            </button>
            <button type="button" role="tab" aria-selected={false} className="mode-btn" onClick={() => onSwitchMode("mcp")}>
              MCP
            </button>
            <button type="button" role="tab" aria-selected={true} className="mode-btn mode-btn-active">
              Tools
            </button>
          </div>
        </div>

        <form className="connect-form" onSubmit={(e) => void handleDiscover(e)}>
          <div className="url-input-wrap">
            <input
              type="text"
              className="url-input"
              placeholder="Describe the data or generation job you need"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Job description"
            />
          </div>
          <button type="submit" className="btn-primary" disabled={isDiscovering}>
            {isDiscovering ? "Discovering..." : "Discover"}
          </button>
        </form>

        <div className="topbar-right">
          <div
            className={`status-pill ${wallet ? "status-connected" : walletError ? "status-error" : ""}`}
            title={walletError ?? "Monid Wallet Balance"}
          >
            <span className="status-indicator" />
            <span>{walletBalanceNum !== null ? `Wallet: ${formatUsd(walletBalanceNum)}` : "Wallet: —"}</span>
          </div>
          <a
            href="https://app.monid.ai"
            target="_blank"
            rel="noreferrer"
            className="btn-ghost btn-compact"
          >
            Top up
          </a>
        </div>
      </header>

      {errorBanner && (
        <div className="error-banner" role="alert">
          <div className="error-banner-text">
            <strong>Error:</strong> {errorBanner}
          </div>
          <button type="button" className="error-dismiss" onClick={() => setErrorBanner(null)} aria-label="Dismiss error">
            ×
          </button>
        </div>
      )}

      {/* Screen 1 — Ask */}
      {screen === "ask" && (
        <main className="studio-onboarding">
          <div className="state-card state-card-wide">
            <div className="state-buddy">
              <StudioBuddy mood={buddyMood} size="lg" />
            </div>
            <h3>Discover, Price-Compare &amp; Run Live Monid Tools</h3>
            <p>
              Describe any data or generation job. Compare live endpoints side by side by price,
              health, and latency before spending a cent.
            </p>

            <form className="ask-form" onSubmit={(e) => void handleDiscover(e)}>
              <input
                type="text"
                className="schema-input ask-input"
                placeholder="Describe the data or generation job you need"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="ask-options-row">
                <label className="ask-opt">
                  <span>Limit</span>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    className="slider-value-input"
                    value={limit}
                    onChange={(e) => setLimit(Math.max(1, Math.min(20, Number(e.target.value) || 6)))}
                  />
                </label>

                <button
                  type="button"
                  role="switch"
                  aria-checked={includeUnavailable}
                  className={`toggle-switch ${includeUnavailable ? "toggle-switch-on" : ""}`}
                  onClick={() => setIncludeUnavailable((v) => !v)}
                >
                  <span className="toggle-thumb" />
                  <span className="toggle-text">include endpoints in outage</span>
                </button>

                <button type="submit" className="btn-run ask-submit" disabled={isDiscovering}>
                  {isDiscovering ? "Discovering..." : "Discover Endpoints"}
                </button>
              </div>
            </form>

            <div className="quick-examples">
              {EXAMPLE_QUERIES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  className="example-pill"
                  onClick={() => {
                    setQuery(ex);
                    void handleDiscover(undefined, ex);
                  }}
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        </main>
      )}

      {/* Screen 2 — Compare */}
      {screen === "compare" && (
        <div className="studio-grid">
          <aside className="studio-sidebar">
            <div className="sidebar-section-header">
              <h2>Compare</h2>
              <span className="count-chip">{sortedResults.length}</span>
            </div>

            <div className="compare-controls">
              <span className="schema-label">Sort by</span>
              <div className="seg-group" role="group" aria-label="Sort endpoints">
                {(["price", "latency", "health"] as SortBy[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`seg-btn ${sortBy === mode ? "seg-btn-active" : ""}`}
                    onClick={() => setSortBy(mode)}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              <label className="ask-opt compare-limit">
                <span>Limit</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  className="slider-value-input"
                  value={limit}
                  onChange={(e) => setLimit(Math.max(1, Math.min(20, Number(e.target.value) || 6)))}
                />
              </label>

              <button
                type="button"
                className="btn-ghost btn-compact"
                onClick={() => setScreen("ask")}
              >
                ← Back to Ask
              </button>
            </div>
          </aside>

          <section className="studio-stage">
            <div className="stage-canvas">
              {isDiscovering ? (
                <div className="state-card">
                  <div className="spinner" />
                  <h3>Discovering endpoints...</h3>
                  <p>Comparing live pricing, health, and latency on Monid.</p>
                </div>
              ) : sortedResults.length === 0 ? (
                <div className="state-card">
                  <h3>No endpoints matched</h3>
                  <p>No endpoints matched. Try a shorter query, or include unavailable endpoints.</p>
                </div>
              ) : (
                <div className="compare-board">
                  {sortedResults.map((item) => {
                    const rowKey = `${item.provider}::${item.endpoint}`;
                    const isSelected = selectedRowKey === rowKey;
                    const isSuggested = cheapestHealthyKey === rowKey;
                    const isAltsOpen = expandedAltKey === rowKey;
                    const priceText = formatPrice(item.price, item.tags, item.label);
                    const statusText = item.metrics?.status ?? "unknown";

                    return (
                      <div
                        key={rowKey}
                        role="button"
                        tabIndex={0}
                        className={`compare-row ${isSelected ? "compare-row-active" : ""} ${
                          isSuggested ? "compare-row-suggested" : ""
                        }`}
                        onClick={() => void handleSelectRow(item)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            void handleSelectRow(item);
                          }
                        }}
                      >
                        <div className="compare-row-top">
                          <div className="compare-provider">
                            <span className={`health-dot ${healthColorClass(statusText)}`} title={`Health: ${statusText}`} />
                            <strong>{item.providerName || item.provider}</strong>
                            <span className="endpoint-mono">· {item.endpoint}</span>
                            {isSuggested && <span className="suggested-badge">Cheapest Healthy</span>}
                          </div>
                          <div className="compare-price">{priceText}</div>
                        </div>

                        {item.description && <p className="compare-desc">{item.description}</p>}

                        <div className="compare-meta">
                          <span className="latency-text">
                            p50 {formatLatency(item.metrics?.runTimeMs?.p50)} · p95{" "}
                            {formatLatency(item.metrics?.runTimeMs?.p95)}
                          </span>

                          <div className="tag-row">
                            {(item.tags ?? []).map((tag) => (
                              <span key={tag} className="monid-tag">
                                {tag}
                              </span>
                            ))}
                            {Array.isArray(item.alternatives) && item.alternatives.length > 0 && (
                              <button
                                type="button"
                                className="alt-toggle"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedAltKey(isAltsOpen ? null : rowKey);
                                }}
                              >
                                also: {item.alternatives.map((a) => a.label || formatPrice(a.price, a.tags)).join(" / ")}
                              </button>
                            )}
                          </div>
                        </div>

                        {isAltsOpen && Array.isArray(item.alternatives) && (
                          <div className="alt-drawer" onClick={(e) => e.stopPropagation()}>
                            {item.alternatives.map((alt, idx) => (
                              <div key={idx} className="alt-item">
                                <strong>{alt.label || "Alternative"}</strong>
                                <span>{formatPrice(alt.price, alt.tags)}</span>
                                {alt.description && <span className="alt-desc">{alt.description}</span>}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Right Inspector */}
          <aside className="studio-controls">
            {!selectedDiscoverItem ? (
              <div className="sidebar-empty">Click any endpoint row to inspect its schema, pricing, and agent notes.</div>
            ) : isInspecting ? (
              <div className="controls-body">
                <div className="skeleton-line skeleton-lg" />
                <div className="skeleton-line" />
                <div className="skeleton-line" />
                <div className="skeleton-line skeleton-sm" />
              </div>
            ) : (
              <>
                <div className="controls-header">
                  <div className="tool-runner-title-row">
                    <h3>{inspectData?.providerName || selectedDiscoverItem.providerName || selectedDiscoverItem.provider}</h3>
                    {inspectData?.method && <span className="openui-pill">{inspectData.method}</span>}
                  </div>
                  <p className="endpoint-mono">{selectedDiscoverItem.endpoint}</p>
                </div>

                <div className="controls-body">
                  {(inspectData?.summary || inspectData?.description || selectedDiscoverItem.description) && (
                    <p className="schema-desc">
                      {inspectData?.summary || inspectData?.description || selectedDiscoverItem.description}
                    </p>
                  )}

                  <div className="inspect-price-box">
                    <div className="meta-row">
                      <span>Price</span>
                      <strong>{estimatedLabel}</strong>
                    </div>
                    {inspectData?.docUrl && (
                      <a href={inspectData.docUrl} target="_blank" rel="noreferrer" className="doc-link">
                        View provider docs ↗
                      </a>
                    )}
                  </div>

                  {Array.isArray(inspectData?.notes) && inspectData.notes.length > 0 && (
                    <div className="notes-box">
                      <div className="schema-label">Notes &amp; Quirks</div>
                      <ul className="notes-list">
                        {inspectData.notes.map((note, idx) => (
                          <li key={idx}>{note}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="controls-footer">
                  <button type="button" className="btn-run controls-apply-btn" onClick={openRunScreen}>
                    Run this
                  </button>
                </div>
              </>
            )}
          </aside>
        </div>
      )}

      {/* Screen 3 — Run */}
      {screen === "run" && selectedDiscoverItem && (
        <div className="run-grid">
          {/* Left: Input Form */}
          <aside className="run-form-pane">
            <div className="controls-header">
              <div className="tool-runner-title-row">
                <button type="button" className="btn-ghost btn-compact" onClick={() => setScreen("compare")}>
                  ← Compare
                </button>
                <h3>{selectedDiscoverItem.providerName || selectedDiscoverItem.provider}</h3>
              </div>
              <p className="endpoint-mono">{selectedDiscoverItem.endpoint}</p>
            </div>

            <div className="controls-body">
              {pathFields.map((f) => (
                <div key={`path-${f.key}`} className="control-block">
                  <label className="schema-label">
                    {f.key} <span className="schema-type-badge">path</span>
                  </label>
                  {f.description && <p className="schema-desc">{f.description}</p>}
                  <input
                    type="text"
                    className="schema-input"
                    value={String(pathValues[f.key] ?? "")}
                    onChange={(e) => setPathValues((p) => ({ ...p, [f.key]: e.target.value }))}
                  />
                </div>
              ))}

              {queryFields.map((f) => (
                <div key={`query-${f.key}`} className="control-block">
                  <label className="schema-label">
                    {f.key} <span className="schema-type-badge">query</span>
                  </label>
                  {f.description && <p className="schema-desc">{f.description}</p>}
                  <input
                    type="text"
                    className="schema-input"
                    value={String(queryValues[f.key] ?? "")}
                    onChange={(e) => setQueryValues((p) => ({ ...p, [f.key]: e.target.value }))}
                  />
                </div>
              ))}

              {bodyFields.map((f) => (
                <div key={`body-${f.key}`} className="control-block">
                  <label className="schema-label">
                    {f.key} <span className="schema-type-badge">body</span>
                  </label>
                  {f.description && <p className="schema-desc">{f.description}</p>}
                  <input
                    type={f.type === "number" || f.type === "integer" ? "number" : "text"}
                    className="schema-input"
                    value={String(bodyValues[f.key] ?? "")}
                    onChange={(e) => setBodyValues((p) => ({ ...p, [f.key]: e.target.value }))}
                  />
                </div>
              ))}

              {pathFields.length === 0 && queryFields.length === 0 && bodyFields.length === 0 && (
                <div className="control-block">
                  <label className="schema-label">Request Input (JSON)</label>
                  <textarea
                    rows={5}
                    className="schema-textarea schema-mono"
                    value={rawJsonInput}
                    onChange={(e) => setRawJsonInput(e.target.value)}
                  />
                </div>
              )}

              <div className="control-block additional-info-block">
                <label htmlFor="monid-max-cost" className="schema-label">
                  maxCost ($)
                </label>
                <p className="schema-desc">The run is refused if the estimate exceeds this.</p>
                <input
                  id="monid-max-cost"
                  type="number"
                  step="0.0001"
                  className="schema-input"
                  value={maxCost}
                  onChange={(e) => setMaxCost(e.target.value)}
                />
              </div>
            </div>

            <div className="controls-footer">
              <button
                type="button"
                className="btn-run controls-apply-btn"
                disabled={isRunning}
                onClick={() => void handleExecuteRun()}
              >
                {isRunning ? "Running..." : "Run Endpoint"}
              </button>
            </div>
          </aside>

          {/* Right: Result Panel + Cost Meter */}
          <main className="output-pane">
            <div className="output-header">
              <div className="cost-meter">
                <div className="cost-chip">
                  <span>Est.</span>
                  <strong>{estimatedLabel}</strong>
                </div>
                <div className="cost-chip">
                  <span>Actual</span>
                  <strong>{actualChargeNum !== null ? formatUsd(actualChargeNum) : "—"}</strong>
                </div>
                <div className="cost-chip">
                  <span>Wallet</span>
                  <strong>
                    {walletBeforeRun !== null ? formatUsd(walletBeforeRun) : "—"} →{" "}
                    {walletBalanceNum !== null ? formatUsd(walletBalanceNum) : "—"}
                  </strong>
                </div>
              </div>

              <div className="view-toggle" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={resultTab === "ui"}
                  className={`view-toggle-btn ${resultTab === "ui" ? "view-toggle-active" : ""}`}
                  onClick={() => setResultTab("ui")}
                >
                  UI
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={resultTab === "json"}
                  className={`view-toggle-btn ${resultTab === "json" ? "view-toggle-active" : ""}`}
                  onClick={() => setResultTab("json")}
                >
                  JSON
                </button>
              </div>
            </div>

            <div className="output-body">
              {isRunning ? (
                <div className="state-card">
                  <div className="spinner" />
                  <h3>Running {selectedDiscoverItem.endpoint}...</h3>
                  <p>Executing live call via Monid.</p>
                </div>
              ) : !runResult ? (
                <div className="state-card">
                  <h3>Ready to Run</h3>
                  <p>Review your parameters and maxCost on the left, then click Run Endpoint.</p>
                </div>
              ) : resultTab === "json" ? (
                <pre className="raw-json-pre">{JSON.stringify(runResult, null, 2)}</pre>
              ) : runResult.status === "BLOCKED" ? (
                <div className="blocked-card">
                  <h3>Run Blocked</h3>
                  <p className="blocked-reason">{String(runResult.reason ?? "Blocked by policy.")}</p>
                  {Array.isArray(runResult.controls) && runResult.controls.length > 0 && (
                    <div className="tag-row">
                      {(runResult.controls as unknown[]).map((c, idx) => (
                        <span key={idx} className="monid-tag">
                          {typeof c === "string" ? c : JSON.stringify(c)}
                        </span>
                      ))}
                    </div>
                  )}
                  {String(runResult.reason ?? "").toLowerCase().includes("balance") ||
                  String(runResult.reason ?? "").toLowerCase().includes("wallet") ||
                  String(runResult.reason ?? "").toLowerCase().includes("fund") ? (
                    <a href="https://app.monid.ai" target="_blank" rel="noreferrer" className="btn-primary topup-cta">
                      Top up at app.monid.ai ↗
                    </a>
                  ) : null}
                </div>
              ) : runResult.status === "FAILED" || runResult.status === "TIMED_OUT" || runResult.status === "STOPPED" ? (
                <div className="blocked-card">
                  <h3>Run {String(runResult.status)}</h3>
                  <p className="blocked-reason">
                    {runResult.httpStatus ? `Provider HTTP status: ${String(runResult.httpStatus)}. ` : ""}
                    {runResult.reason ? String(runResult.reason) : "The endpoint did not complete."}
                  </p>
                </div>
              ) : (
                renderCompletedOutput(runResult.output)
              )}
            </div>
          </main>
        </div>
      )}
    </div>
  );
}
