"use client";

import { SchemaForm, buildInitialFormValues } from "@/components/SchemaForm";
import { StudioBuddy, type BuddyMood } from "@/components/StudioBuddy";
import { library } from "@/lib/library";
import type { McpToolInfo } from "@/lib/mcp";
import { DEFAULT_MODEL, MODEL_OPTIONS } from "@/lib/models";
import { getToolVisual } from "@/lib/tool-meta";
import { ThemeProvider } from "@openuidev/intelligent-ui-library";
import { Renderer } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

type ConnectionStatus = "disconnected" | "connecting" | "connected" | "error";
type ViewMode = "openui" | "json";

interface CallHistoryItem {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  rawResult: unknown;
  openuiOutput: string;
  timestamp: number;
}

interface ToastState {
  id: number;
  kind: "success" | "info" | "error";
  title: string;
  detail?: string;
}

function cleanArgsForCall(
  tool: McpToolInfo,
  rawValues: Record<string, unknown>,
): Record<string, unknown> {
  const properties = tool.inputSchema?.properties ?? {};
  const required = new Set(tool.inputSchema?.required ?? []);
  const cleaned: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(rawValues)) {
    const prop = properties[key];
    const isReq = required.has(key);
    if (val === "" && !isReq && prop?.default === undefined) {
      continue;
    }
    cleaned[key] = val;
  }
  return cleaned;
}

export default function McpWorkspace({
  onSwitchMode,
}: {
  onSwitchMode?: (mode: "repo" | "mcp" | "tools") => void;
}) {
  // Connection state
  const [serverUrl, setServerUrl] = useState("");
  const [showAuth, setShowAuth] = useState(false);
  const [bearerToken, setBearerToken] = useState("");
  const [customHeaderName, setCustomHeaderName] = useState("");
  const [customHeaderValue, setCustomHeaderValue] = useState("");
  const [status, setStatus] = useState<ConnectionStatus>("disconnected");
  const [selectedModel, setSelectedModel] = useState(DEFAULT_MODEL);

  // Tools & deterministic form state
  const [tools, setTools] = useState<McpToolInfo[]>([]);
  const [toolSearch, setToolSearch] = useState("");
  const [selectedToolName, setSelectedToolName] = useState<string | null>(null);
  const [formValues, setFormValues] = useState<Record<string, unknown>>({});
  const [sidebarHighlight, setSidebarHighlight] = useState(false);

  // Execution & OpenUI rendering state
  const [isCallingTool, setIsCallingTool] = useState(false);
  const [isRendering, setIsRendering] = useState(false);
  const [rawResult, setRawResult] = useState<unknown>(null);
  const [openuiOutput, setOpenuiOutput] = useState<string>("");
  const [activeResultTool, setActiveResultTool] = useState<string | null>(null);
  const [activeResultArgs, setActiveResultArgs] = useState<Record<string, unknown>>({});
  const [viewMode, setViewMode] = useState<ViewMode>("openui");
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Recent Calls history strip
  const [history, setHistory] = useState<CallHistoryItem[]>([]);
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);

  // Toast notification
  const [toast, setToast] = useState<ToastState | null>(null);
  const renderAbortRef = useRef<AbortController | null>(null);

  const showToast = useCallback(
    (kind: ToastState["kind"], title: string, detail?: string) => {
      const id = Date.now();
      setToast({ id, kind, title, detail });
      setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, 4500);
    },
    [],
  );

  const buildHeaders = useCallback((): Record<string, string> | undefined => {
    const headers: Record<string, string> = {};
    if (bearerToken.trim()) {
      const token = bearerToken.trim();
      headers["Authorization"] = token.toLowerCase().startsWith("bearer ")
        ? token
        : `Bearer ${token}`;
    }
    if (customHeaderName.trim() && customHeaderValue.trim()) {
      headers[customHeaderName.trim()] = customHeaderValue.trim();
    }
    return Object.keys(headers).length > 0 ? headers : undefined;
  }, [bearerToken, customHeaderName, customHeaderValue]);

  const selectedTool = useMemo(
    () => tools.find((t) => t.name === selectedToolName) ?? null,
    [tools, selectedToolName],
  );

  const filteredTools = useMemo(() => {
    const q = toolSearch.trim().toLowerCase();
    if (!q) return tools;
    return tools.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.description ?? "").toLowerCase().includes(q),
    );
  }, [tools, toolSearch]);

  const selectTool = useCallback((tool: McpToolInfo, prefill?: Record<string, unknown>) => {
    setSelectedToolName(tool.name);
    const base = buildInitialFormValues(tool);
    setFormValues(prefill ? { ...base, ...prefill } : base);
  }, []);

  const streamCatalogBanners = useCallback(
    async (loadedTools: McpToolInfo[]) => {
      if (loadedTools.length === 0) return;
      renderAbortRef.current?.abort();
      const controller = new AbortController();
      renderAbortRef.current = controller;

      setIsRendering(true);
      setOpenuiOutput("");
      setActiveResultTool("Tool Catalog");
      setRawResult({ tools: loadedTools });

      try {
        const res = await fetch("/api/render", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            mode: "catalog",
            allTools: loadedTools,
            model: selectedModel,
          }),
        });

        if (!res.ok) return;
        const reader = res.body?.getReader();
        if (!reader) return;

        const decoder = new TextDecoder();
        let accumulated = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          accumulated += decoder.decode(value, { stream: true });
          setOpenuiOutput(accumulated);
        }
        accumulated += decoder.decode();
        setOpenuiOutput(accumulated);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
      } finally {
        setIsRendering(false);
      }
    },
    [selectedModel],
  );

  const handleConnect = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const url = serverUrl.trim();
    if (!url) {
      setErrorBanner("Enter an MCP server URL to connect.");
      return;
    }

    setErrorBanner(null);
    setStatus("connecting");

    try {
      const res = await fetch("/api/mcp/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, headers: buildHeaders() }),
      });
      const data = (await res.json()) as { tools?: McpToolInfo[]; error?: string };

      if (!res.ok) {
        throw new Error(data.error || `Connection failed (${res.status})`);
      }

      const nextTools = data.tools ?? [];
      setTools(nextTools);
      setStatus("connected");
      if (nextTools.length > 0) {
        selectTool(nextTools[0]);
        void streamCatalogBanners(nextTools);
      } else {
        setSelectedToolName(null);
        setFormValues({});
      }
      showToast("success", "Connected to MCP server", `${nextTools.length} tools loaded`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to connect to MCP server";
      setStatus("error");
      setErrorBanner(msg);
    }
  };

  const streamOpenUiRender = useCallback(
    async (
      toolName: string,
      args: Record<string, unknown>,
      resultPayload: unknown,
    ): Promise<string> => {
      renderAbortRef.current?.abort();
      const controller = new AbortController();
      renderAbortRef.current = controller;

      setIsRendering(true);
      setOpenuiOutput("");

      try {
        const res = await fetch("/api/render", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            toolName,
            args,
            rawResult: resultPayload,
            allTools: tools,
            model: selectedModel,
          }),
        });

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || `Render failed (${res.status})`);
        }

        const reader = res.body?.getReader();
        if (!reader) {
          throw new Error("Empty response stream from /api/render");
        }

        const decoder = new TextDecoder();
        let accumulated = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          accumulated += decoder.decode(value, { stream: true });
          setOpenuiOutput(accumulated);
        }

        accumulated += decoder.decode();
        setOpenuiOutput(accumulated);
        return accumulated;
      } finally {
        setIsRendering(false);
      }
    },
    [selectedModel, tools],
  );

  const executeToolAndRender = useCallback(
    async (toolName: string, args: Record<string, unknown>) => {
      setErrorBanner(null);
      setIsCallingTool(true);
      setActiveResultTool(toolName);
      setActiveResultArgs(args);

      try {
        const res = await fetch("/api/mcp/call", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: serverUrl.trim(),
            headers: buildHeaders(),
            toolName,
            args,
          }),
        });
        const data = (await res.json()) as { result?: unknown; error?: string };
        if (!res.ok) {
          throw new Error(data.error || `Tool call failed (${res.status})`);
        }

        const resultPayload = data.result ?? null;
        setRawResult(resultPayload);
        setIsCallingTool(false);

        const rendered = await streamOpenUiRender(toolName, args, resultPayload);
        const itemId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const entry: CallHistoryItem = {
          id: itemId,
          toolName,
          args,
          rawResult: resultPayload,
          openuiOutput: rendered,
          timestamp: Date.now(),
        };
        setHistory((prev) => [entry, ...prev].slice(0, 8));
        setActiveHistoryId(itemId);
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        const msg = err instanceof Error ? err.message : "Tool execution failed";
        setErrorBanner(msg);
      } finally {
        setIsCallingTool(false);
      }
    },
    [buildHeaders, serverUrl, streamOpenUiRender],
  );

  const handleRunSelectedTool = () => {
    if (!selectedTool) return;
    const cleaned = cleanArgsForCall(selectedTool, formValues);
    void executeToolAndRender(selectedTool.name, cleaned);
  };

  // Close the loop: handle custom OpenUI actions from <Renderer />
  const handleOpenUiAction = useCallback(
    async (event: { type?: string; params?: Record<string, unknown> }) => {
      if (!event?.type) return;

      if (event.type === "PrefillMcpTool") {
        const targetName = String(event.params?.toolName ?? "");
        const argsJson = String(event.params?.argsJson ?? "{}");
        const targetTool = tools.find((t) => t.name === targetName);

        if (!targetTool) {
          showToast("error", "Tool not found", `No tool named "${targetName}" on this server.`);
          return;
        }

        let parsedArgs: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(argsJson);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            parsedArgs = parsed as Record<string, unknown>;
          }
        } catch {
          // Fallback to empty prefill
        }

        selectTool(targetTool, parsedArgs);
        setSidebarHighlight(true);
        setTimeout(() => setSidebarHighlight(false), 1400);
        showToast("info", `Pre-filled ${targetName}`, "Review arguments on the left and click Run Tool.");
        return;
      }

      if (event.type === "CallMcpTool") {
        const targetName = String(event.params?.toolName ?? "");
        const argsJson = String(event.params?.argsJson ?? "{}");
        if (!targetName) return;

        let parsedArgs: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(argsJson);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            parsedArgs = parsed as Record<string, unknown>;
          }
        } catch {
          parsedArgs = {};
        }

        showToast("info", `Running ${targetName}...`);
        try {
          const res = await fetch("/api/mcp/call", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              url: serverUrl.trim(),
              headers: buildHeaders(),
              toolName: targetName,
              args: parsedArgs,
            }),
          });
          const data = (await res.json()) as { result?: unknown; error?: string };
          if (!res.ok) {
            throw new Error(data.error || `Action "${targetName}" failed`);
          }

          showToast("success", `${targetName} succeeded`, "Refreshing current view...");
          if (activeResultTool) {
            await executeToolAndRender(activeResultTool, activeResultArgs);
          } else {
            setRawResult(data.result ?? null);
            await streamOpenUiRender(targetName, parsedArgs, data.result ?? null);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Action failed";
          showToast("error", `${targetName} failed`, msg);
          setErrorBanner(msg);
        }
      }
    },
    [
      activeResultArgs,
      activeResultTool,
      buildHeaders,
      executeToolAndRender,
      selectTool,
      serverUrl,
      showToast,
      streamOpenUiRender,
      tools,
    ],
  );

  const restoreHistoryItem = (item: CallHistoryItem) => {
    renderAbortRef.current?.abort();
    setIsRendering(false);
    setActiveHistoryId(item.id);
    setActiveResultTool(item.toolName);
    setActiveResultArgs(item.args);
    setRawResult(item.rawResult);
    setOpenuiOutput(item.openuiOutput);
    setErrorBanner(null);
  };

  useEffect(() => {
    return () => {
      renderAbortRef.current?.abort();
    };
  }, []);

  const statusLabel =
    status === "connected"
      ? `Connected · ${tools.length} ${tools.length === 1 ? "tool" : "tools"}`
      : status === "connecting"
        ? "Connecting..."
        : status === "error"
          ? "Connection error"
          : "Disconnected";

  const buddyMood: BuddyMood = errorBanner || status === "error"
    ? "error"
    : status === "connecting" || isCallingTool || isRendering
      ? "thinking"
      : status === "connected"
        ? "happy"
        : "idle";

  return (
    <div className="mcp-app">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-brand">
          <StudioBuddy mood={buddyMood} size="sm" />
          <span className="brand-title">MCP Studio</span>
          {onSwitchMode ? (
            <div className="mode-switch" role="tablist" aria-label="Workspace Mode">
              <button
                type="button"
                role="tab"
                aria-selected={false}
                className="mode-btn"
                onClick={() => onSwitchMode("repo")}
              >
                GitHub Repo
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={true}
                className="mode-btn mode-btn-active"
              >
                MCP
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={false}
                className="mode-btn"
                onClick={() => onSwitchMode("tools")}
              >
                Tools
              </button>
            </div>
          ) : (
            <span className="brand-badge">OpenUI</span>
          )}
        </div>

        <form className="connect-form" onSubmit={handleConnect}>
          <div className="url-input-wrap">
            <input
              type="url"
              className="url-input"
              placeholder="https://mcp-server.example.com/mcp"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              aria-label="MCP Server URL"
            />
          </div>

          <button
            type="button"
            className={`btn-ghost ${showAuth ? "btn-ghost-active" : ""}`}
            onClick={() => setShowAuth((v) => !v)}
          >
            Auth
          </button>

          <button
            type="submit"
            className="btn-primary"
            disabled={status === "connecting"}
          >
            {status === "connecting" ? "Connecting..." : status === "connected" ? "Reconnect" : "Connect"}
          </button>
        </form>

        <div className="topbar-right">
          <div className={`status-pill status-${status}`}>
            <span className="status-indicator" />
            <span>{statusLabel}</span>
          </div>

          <select
            className="model-select"
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            aria-label="OpenUI Render Model"
          >
            {MODEL_OPTIONS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} {m.badge ? `(${m.badge})` : ""}
              </option>
            ))}
          </select>
        </div>
      </header>

      {/* Collapsible Auth Drawer */}
      {showAuth && (
        <div className="auth-bar">
          <div className="auth-field">
            <label htmlFor="bearer-token">Bearer Token</label>
            <input
              id="bearer-token"
              type="password"
              className="auth-input"
              placeholder="Optional Bearer token..."
              value={bearerToken}
              onChange={(e) => setBearerToken(e.target.value)}
            />
          </div>
          <div className="auth-field">
            <label htmlFor="custom-header-name">Custom Header</label>
            <input
              id="custom-header-name"
              type="text"
              className="auth-input"
              placeholder="e.g. X-API-Key"
              value={customHeaderName}
              onChange={(e) => setCustomHeaderName(e.target.value)}
            />
          </div>
          <div className="auth-field">
            <label htmlFor="custom-header-val">Header Value</label>
            <input
              id="custom-header-val"
              type="password"
              className="auth-input"
              placeholder="Optional header value..."
              value={customHeaderValue}
              onChange={(e) => setCustomHeaderValue(e.target.value)}
            />
          </div>
        </div>
      )}

      {/* Main Two-Pane Workspace */}
      <div className="workspace-grid">
        {/* Left Sidebar: Deterministic Control Panel */}
        <aside className={`sidebar ${sidebarHighlight ? "sidebar-highlight" : ""}`}>
          <div className="sidebar-section-header">
            <h2>Tools</h2>
            {tools.length > 0 && <span className="count-chip">{tools.length}</span>}
          </div>

          {tools.length === 0 ? (
            <div className="sidebar-empty">
              {status === "connected"
                ? "This server returned 0 tools."
                : "Connect to an MCP server above to load its tools and schemas."}
            </div>
          ) : (
            <>
              <input
                type="search"
                className="tool-search"
                placeholder="Search tools..."
                value={toolSearch}
                onChange={(e) => setToolSearch(e.target.value)}
                aria-label="Search MCP tools"
              />

              <div className="tool-list" role="listbox" aria-label="MCP Tools">
                {filteredTools.map((tool) => {
                  const active = tool.name === selectedToolName;
                  const visual = getToolVisual(tool);
                  return (
                    <button
                      key={tool.name}
                      type="button"
                      role="option"
                      aria-selected={active}
                      style={{ "--tool-accent": visual.color } as CSSProperties}
                      className={`tool-item ${active ? "tool-item-active" : ""}`}
                      onClick={() => selectTool(tool)}
                    >
                      <span className="tool-accent-bar" />
                      <span
                        className="tool-symbol"
                        style={{ background: visual.bg, color: visual.color }}
                        aria-hidden="true"
                      >
                        {visual.symbol}
                      </span>
                      <span className="tool-item-body">
                        <span className="tool-item-top">
                          <span className="tool-item-name">{tool.name}</span>
                          <span className="tool-item-cat" style={{ color: visual.color }}>
                            {visual.category}
                          </span>
                        </span>
                        {tool.description && (
                          <span className="tool-item-desc">{tool.description}</span>
                        )}
                      </span>
                    </button>
                  );
                })}
                {filteredTools.length === 0 && (
                  <div className="tool-list-empty">No tools match &ldquo;{toolSearch}&rdquo;</div>
                )}
              </div>

              {selectedTool && (
                <div className="tool-runner">
                  <div className="tool-runner-header">
                    <div className="tool-runner-title-row">
                      <span
                        className="tool-symbol"
                        style={{
                          background: getToolVisual(selectedTool).bg,
                          color: getToolVisual(selectedTool).color,
                        }}
                        aria-hidden="true"
                      >
                        {getToolVisual(selectedTool).symbol}
                      </span>
                      <h3>{selectedTool.name}</h3>
                      <span className="openui-pill">OPENUI</span>
                    </div>
                    {selectedTool.description && <p>{selectedTool.description}</p>}
                  </div>

                  <div className="tool-runner-form">
                    <SchemaForm
                      tool={selectedTool}
                      values={formValues}
                      onChange={setFormValues}
                      disabled={isCallingTool}
                    />
                  </div>

                  <button
                    type="button"
                    className="btn-run"
                    disabled={isCallingTool || status !== "connected"}
                    onClick={handleRunSelectedTool}
                  >
                    {isCallingTool ? "Running Tool..." : "Run Tool"}
                  </button>
                </div>
              )}
            </>
          )}
        </aside>

        {/* Right Pane: Generative OpenUI Output */}
        <main className="output-pane">
          <div className="output-header">
            <div className="output-header-left">
              {history.length > 0 ? (
                <div className="history-strip" aria-label="Recent calls">
                  <span className="history-label">Recent:</span>
                  {history.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`history-chip ${
                        activeHistoryId === item.id ? "history-chip-active" : ""
                      }`}
                      onClick={() => restoreHistoryItem(item)}
                      title={`Restore ${item.toolName}`}
                    >
                      {item.toolName}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="output-title">
                  {activeResultTool ? `Output · ${activeResultTool}` : "Live Interface"}
                </span>
              )}
            </div>

            <div className="output-header-right">
              {status === "connected" && tools.length > 0 && (
                <button
                  type="button"
                  className="btn-ghost btn-compact"
                  onClick={() => void streamCatalogBanners(tools)}
                  title="Re-generate clickable OpenUI banners for all tools"
                >
                  All Tool Banners
                </button>
              )}

              {isRendering && (
                <span className="streaming-badge">
                  <span className="streaming-dot" />
                  Drawing UI...
                </span>
              )}

              <div className="view-toggle" role="tablist" aria-label="Output View Mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "openui"}
                  className={`view-toggle-btn ${viewMode === "openui" ? "view-toggle-active" : ""}`}
                  onClick={() => setViewMode("openui")}
                >
                  OpenUI
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "json"}
                  className={`view-toggle-btn ${viewMode === "json" ? "view-toggle-active" : ""}`}
                  onClick={() => setViewMode("json")}
                >
                  Raw JSON
                </button>
              </div>
            </div>
          </div>

          {errorBanner && (
            <div className="error-banner" role="alert">
              <div className="error-banner-text">
                <strong>Error:</strong> {errorBanner}
              </div>
              <button
                type="button"
                className="error-dismiss"
                onClick={() => setErrorBanner(null)}
                aria-label="Dismiss error"
              >
                ×
              </button>
            </div>
          )}

          <div className="output-body">
            {isCallingTool ? (
              <div className="state-card">
                <div className="spinner" />
                <h3>Executing {activeResultTool}...</h3>
                <p>Waiting for response from MCP server.</p>
              </div>
            ) : !activeResultTool && !openuiOutput && rawResult === null ? (
              status !== "connected" ? (
                <div className="state-card">
                  <div className="state-icon">⚡</div>
                  <h3>Universal MCP Workspace</h3>
                  <p>
                    Enter any remote MCP server URL (Streamable HTTP or SSE) in the top bar and
                    click <strong>Connect</strong>. No chat box — every tool schema renders as a
                    deterministic control panel, and every result renders live with OpenUI.
                  </p>
                </div>
              ) : (
                <div className="state-card">
                  <div className="state-icon">🎛️</div>
                  <h3>Ready to Execute</h3>
                  <p>
                    Pick any of the <strong>{tools.length}</strong> tools in the left panel, fill in
                    its parameters, and click <strong>Run Tool</strong> to generate an interactive
                    OpenUI interface.
                  </p>
                </div>
              )
            ) : viewMode === "json" ? (
              <pre className="raw-json-pre">
                {JSON.stringify(rawResult, null, 2)}
              </pre>
            ) : (
              <div className="openui-canvas">
                <ThemeProvider mode="light">
                  <Renderer
                    response={openuiOutput}
                    library={library}
                    isStreaming={isRendering}
                    onAction={handleOpenUiAction}
                  />
                </ThemeProvider>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Toast Notification */}
      {toast && (
        <div className={`toast toast-${toast.kind}`} role="status">
          <div className="toast-title">{toast.title}</div>
          {toast.detail && <div className="toast-detail">{toast.detail}</div>}
        </div>
      )}
    </div>
  );
}
