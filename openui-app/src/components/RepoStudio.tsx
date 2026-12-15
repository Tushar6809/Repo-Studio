"use client";

import type { RepoAnalysis, RepoCapability, RepoControl } from "@/app/api/repo/analyze/route";
import { StudioBuddy, type BuddyMood } from "@/components/StudioBuddy";
import { library } from "@/lib/library";
import type { LocalSkillSummary } from "@/lib/local-skills";
import { DEFAULT_MODEL, MODEL_OPTIONS } from "@/lib/models";
import { ThemeProvider } from "@openuidev/intelligent-ui-library";
import { Renderer } from "@openuidev/react-lang";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

interface RepoStudioProps {
  onSwitchMode: (mode: "repo" | "mcp" | "tools") => void;
}

function buildInitialConfig(analysis: RepoAnalysis): Record<string, Record<string, unknown>> {
  const config: Record<string, Record<string, unknown>> = {};
  for (const cap of analysis.capabilities) {
    const capVals: Record<string, unknown> = {};
    for (const ctrl of cap.controls) {
      capVals[ctrl.key] = ctrl.defaultValue;
    }
    config[cap.id] = capVals;
  }
  return config;
}

function extractCleanOutput(raw: string, isHtml: boolean): string {
  const trimmed = raw
    .trim()
    .replace(/^```[a-zA-Z]*\r?\n?/, "")
    .replace(/\r?\n?```$/, "")
    .trim();

  if (!isHtml) return trimmed;

  const docStart = trimmed.search(/<!doctype\s+html|<html[\s>]/i);
  const body = docStart >= 0 ? trimmed.slice(docStart) : trimmed;
  const htmlEnd = body.toLowerCase().lastIndexOf("</html>");
  if (htmlEnd >= 0) {
    return body.slice(0, htmlEnd + "</html>".length);
  }
  return body;
}

const COLOR_SWATCHES = [
  "#0f172a",
  "#2563eb",
  "#7c3aed",
  "#db2777",
  "#ea580c",
  "#16a34a",
  "#ffffff",
];

export default function RepoStudio({ onSwitchMode }: RepoStudioProps) {
  const [repoUrl, setRepoUrl] = useState("");
  const [selectedModel, setSelectedModel] = useState(DEFAULT_MODEL);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<RepoAnalysis | null>(null);
  const [contextSnippet, setContextSnippet] = useState<{
    skillMd?: string | null;
    readmeMd?: string | null;
  } | null>(null);
  const [selectedCapId, setSelectedCapId] = useState<string | null>(null);
  const [configValues, setConfigValues] = useState<Record<string, Record<string, unknown>>>({});
  const [subject, setSubject] = useState("");
  const [additionalInfo, setAdditionalInfo] = useState("");
  const [targetRepoUrl, setTargetRepoUrl] = useState("");
  const [voiceoverMode, setVoiceoverMode] = useState<"none" | "auto" | "custom">("none");
  const [voiceoverAudioUrl, setVoiceoverAudioUrl] = useState<string | null>(null);
  const [voiceoverFileName, setVoiceoverFileName] = useState<string | null>(null);
  const [visuals, setVisuals] = useState<Array<{ token: string; name: string; dataUrl: string }>>(
    [],
  );

  const [generatedOutput, setGeneratedOutput] = useState("");
  const [stageTab, setStageTab] = useState<"preview" | "code">("preview");
  const [copied, setCopied] = useState(false);
  const [isRecording, setIsRecording] = useState(false);

  const [localSkills, setLocalSkills] = useState<LocalSkillSummary[]>([]);
  const [skillSearch, setSkillSearch] = useState("");
  const [showSkillsDrawer, setShowSkillsDrawer] = useState(false);

  const applyAbortRef = useRef<AbortController | null>(null);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    fetch("/api/skills/local")
      .then((res) => res.json())
      .then((data: { skills?: LocalSkillSummary[] }) => {
        if (Array.isArray(data.skills)) {
          setLocalSkills(data.skills);
        }
      })
      .catch(() => {
        // Ignore local skill scan errors
      });
  }, []);

  const filteredLocalSkills = useMemo(() => {
    const q = skillSearch.trim().toLowerCase();
    if (!q) return localSkills;
    return localSkills.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.source.toLowerCase().includes(q),
    );
  }, [localSkills, skillSearch]);

  const selectedCap: RepoCapability | null = useMemo(() => {
    if (!analysis) return null;
    return analysis.capabilities.find((c) => c.id === selectedCapId) ?? analysis.capabilities[0] ?? null;
  }, [analysis, selectedCapId]);

  const handleAnalyze = async (
    e?: React.FormEvent,
    overrideUrl?: string,
    localSkillId?: string,
  ) => {
    e?.preventDefault();
    const targetUrl = (overrideUrl ?? repoUrl).trim();
    if (!targetUrl && !localSkillId) {
      setErrorBanner("Paste a GitHub repository URL or pick an installed skill.");
      return;
    }

    setErrorBanner(null);
    setIsAnalyzing(true);
    setGeneratedOutput("");
    setShowSkillsDrawer(false);

    try {
      const res = await fetch("/api/repo/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repoUrl: localSkillId ? undefined : targetUrl,
          localSkillId,
          model: selectedModel,
        }),
      });
      const data = (await res.json()) as {
        analysis?: RepoAnalysis;
        contextSnippet?: { skillMd?: string | null; readmeMd?: string | null };
        error?: string;
      };

      if (!res.ok || !data.analysis) {
        throw new Error(data.error || `Failed to analyze repo (${res.status})`);
      }

      setAnalysis(data.analysis);
      setContextSnippet(data.contextSnippet ?? null);
      setConfigValues(buildInitialConfig(data.analysis));
      setSelectedCapId(data.analysis.capabilities[0]?.id ?? null);
      setSubject(data.analysis.defaultSubject || "");
      setStageTab("preview");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to analyze repository.";
      setErrorBanner(msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const updateControlValue = useCallback(
    (capId: string, key: string, value: unknown) => {
      setConfigValues((prev) => ({
        ...prev,
        [capId]: {
          ...(prev[capId] ?? {}),
          [key]: value,
        },
      }));
    },
    [],
  );

  const handleApply = async () => {
    if (!analysis) return;
    applyAbortRef.current?.abort();
    const controller = new AbortController();
    applyAbortRef.current = controller;

    setErrorBanner(null);
    setIsApplying(true);
    setGeneratedOutput("");
    setStageTab("preview");

    try {
      const res = await fetch("/api/repo/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          analysis,
          configValues,
          subject,
          additionalInfo,
          targetRepoUrl: targetRepoUrl.trim() || undefined,
          voiceoverMode,
          visuals: visuals.map((v) => ({ token: v.token, name: v.name })),
          contextSnippet,
          model: selectedModel,
        }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Apply failed (${res.status})`);
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error("Empty response stream from /api/repo/apply");

      const decoder = new TextDecoder();
      let accumulated = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        accumulated += decoder.decode(value, { stream: true });
        setGeneratedOutput(accumulated);
      }
      accumulated += decoder.decode();
      setGeneratedOutput(accumulated);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      const msg = err instanceof Error ? err.message : "Failed to apply settings.";
      setErrorBanner(msg);
    } finally {
      setIsApplying(false);
    }
  };

  const cleanOutput = useMemo(() => {
    let out = extractCleanOutput(generatedOutput, analysis?.outputKind === "html-preview");
    for (const v of visuals) {
      out = out.split(v.token).join(v.dataUrl);
    }
    return out;
  }, [generatedOutput, analysis?.outputKind, visuals]);

  const handleVisualUpload = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== "string") return;
        setVisuals((prev) => {
          const nextIndex = prev.length + 1;
          return [
            ...prev,
            {
              token: `{{VISUAL_${nextIndex}}}`,
              name: file.name,
              dataUrl: reader.result as string,
            },
          ];
        });
      };
      reader.readAsDataURL(file);
    });
  };

  const handleVoiceoverUpload = (file: File | null) => {
    if (!file) return;
    if (voiceoverAudioUrl) URL.revokeObjectURL(voiceoverAudioUrl);
    const url = URL.createObjectURL(file);
    setVoiceoverAudioUrl(url);
    setVoiceoverFileName(file.name);
    setVoiceoverMode("custom");
  };

  const handleExport = () => {
    if (!cleanOutput) return;
    const isHtml = analysis?.outputKind === "html-preview";
    const blob = new Blob([cleanOutput], {
      type: isHtml ? "text/html;charset=utf-8" : "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${analysis?.repoName ?? "openui"}-${isHtml ? "output.html" : "openui.txt"}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async () => {
    if (!cleanOutput) return;
    await navigator.clipboard.writeText(cleanOutput);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleToggleRecordVideo = async () => {
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setErrorBanner("Screen recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: false,
      });

      const chunks: BlobPart[] = [];
      const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setIsRecording(false);
        mediaRecorderRef.current = null;
        if (chunks.length === 0) return;
        const blob = new Blob(chunks, { type: "video/webm" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${analysis?.repoName ?? "promo"}-recording.webm`;
        a.click();
        URL.revokeObjectURL(url);
      };

      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (recorder.state !== "inactive") recorder.stop();
      });

      if (previewWrapRef.current?.requestFullscreen) {
        try {
          await previewWrapRef.current.requestFullscreen();
        } catch {
          // Ignore fullscreen denial; recording still works
        }
      }

      recorder.start(250);
      setIsRecording(true);
    } catch (err) {
      if (err instanceof Error && err.name === "NotAllowedError") return;
      setErrorBanner("Could not start video recording.");
    }
  };

  const renderControl = (cap: RepoCapability, ctrl: RepoControl) => {
    const val = configValues[cap.id]?.[ctrl.key] ?? ctrl.defaultValue;

    if (ctrl.type === "enum" && Array.isArray(ctrl.options) && ctrl.options.length > 0) {
      return (
        <div className="seg-group" role="group" aria-label={ctrl.label}>
          {ctrl.options.map((opt) => {
            const active = String(val) === opt;
            return (
              <button
                key={opt}
                type="button"
                className={`seg-btn ${active ? "seg-btn-active" : ""}`}
                onClick={() => updateControlValue(cap.id, ctrl.key, opt)}
              >
                {opt}
              </button>
            );
          })}
        </div>
      );
    }

    if (ctrl.type === "boolean") {
      const checked = Boolean(val);
      return (
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          className={`toggle-switch ${checked ? "toggle-switch-on" : ""}`}
          onClick={() => updateControlValue(cap.id, ctrl.key, !checked)}
        >
          <span className="toggle-thumb" />
          <span className="toggle-text">{checked ? "On" : "Off"}</span>
        </button>
      );
    }

    if (ctrl.type === "number") {
      const min = typeof ctrl.min === "number" ? ctrl.min : 0;
      const max = typeof ctrl.max === "number" ? ctrl.max : 100;
      const numVal = typeof val === "number" ? val : min;
      return (
        <div className="slider-row">
          <input
            type="range"
            min={min}
            max={max}
            className="schema-slider"
            value={numVal}
            onChange={(e) => updateControlValue(cap.id, ctrl.key, Number(e.target.value))}
          />
          <input
            type="number"
            min={min}
            max={max}
            className="slider-value-input"
            value={numVal}
            onChange={(e) => updateControlValue(cap.id, ctrl.key, Number(e.target.value))}
          />
        </div>
      );
    }

    if (ctrl.type === "color") {
      return (
        <div className="color-row">
          <div className="color-swatches">
            {COLOR_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                className={`color-swatch ${String(val).toLowerCase() === hex ? "color-swatch-active" : ""}`}
                style={{ background: hex }}
                onClick={() => updateControlValue(cap.id, ctrl.key, hex)}
                aria-label={`Select color ${hex}`}
              />
            ))}
          </div>
          <input
            type="text"
            className="schema-input schema-mono"
            value={String(val ?? "")}
            onChange={(e) => updateControlValue(cap.id, ctrl.key, e.target.value)}
          />
        </div>
      );
    }

    return (
      <input
        type="text"
        className="schema-input"
        value={String(val ?? "")}
        onChange={(e) => updateControlValue(cap.id, ctrl.key, e.target.value)}
      />
    );
  };

  const buddyMood: BuddyMood = errorBanner
    ? "error"
    : isAnalyzing || isApplying
      ? "thinking"
      : cleanOutput || analysis
        ? "happy"
        : "idle";

  return (
    <div className="mcp-app">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-brand">
          <StudioBuddy mood={buddyMood} size="sm" />
          <span className="brand-title">Repo Studio</span>
          <div className="mode-switch" role="tablist" aria-label="Workspace Mode">
            <button
              type="button"
              role="tab"
              aria-selected={true}
              className="mode-btn mode-btn-active"
            >
              GitHub Repo
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={false}
              className="mode-btn"
              onClick={() => onSwitchMode("mcp")}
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
        </div>

        <form className="connect-form" onSubmit={(e) => void handleAnalyze(e)}>
          <div className="url-input-wrap">
            <input
              type="text"
              className="url-input"
              placeholder="https://github.com/owner/repo"
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              aria-label="GitHub Repository URL"
            />
          </div>
          <button type="submit" className="btn-primary" disabled={isAnalyzing}>
            {isAnalyzing ? "Reading..." : "Analyze"}
          </button>

          {localSkills.length > 0 && (
            <button
              type="button"
              className={`btn-ghost ${showSkillsDrawer ? "btn-ghost-active" : ""}`}
              onClick={() => setShowSkillsDrawer((v) => !v)}
              disabled={isAnalyzing}
            >
              Skills ({localSkills.length})
            </button>
          )}
        </form>

        <div className="topbar-right">
          {analysis && (
            <div
              className={`status-pill ${
                analysis.readiness === "low-signal" ? "status-connecting" : "status-connected"
              }`}
              title={analysis.readinessReason}
            >
              <span className="status-indicator" />
              <span>{analysis.readinessLabel}</span>
            </div>
          )}

          <select
            className="model-select"
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            aria-label="OpenUI Model"
          >
            {MODEL_OPTIONS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} {m.badge ? `(${m.badge})` : ""}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn-primary"
            disabled={!cleanOutput}
            onClick={handleExport}
          >
            Export
          </button>
        </div>
      </header>

      {showSkillsDrawer && localSkills.length > 0 && (
        <div className="skills-drawer">
          <div className="skills-drawer-top">
            <strong>Installed Coding Agent Skills ({filteredLocalSkills.length})</strong>
            <input
              type="search"
              className="skills-search"
              placeholder="Filter installed skills..."
              value={skillSearch}
              onChange={(e) => setSkillSearch(e.target.value)}
            />
          </div>
          <div className="skills-drawer-grid">
            {filteredLocalSkills.map((skill) => (
              <button
                key={skill.id}
                type="button"
                className="skill-card-btn"
                onClick={() => {
                  setRepoUrl(`skill://${skill.name}`);
                  void handleAnalyze(undefined, undefined, skill.id);
                }}
              >
                <div className="skill-card-head">
                  <span className="skill-card-name">{skill.name}</span>
                  <span className="skill-source-badge">{skill.source}</span>
                </div>
                {skill.description && (
                  <p className="skill-card-desc">{skill.description}</p>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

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

      {/* Main 3-Column Studio */}
      {!analysis ? (
        <main className="studio-onboarding">
          <div className="onboarding-stack">
            <div className="state-card state-card-wide">
              <div className="state-buddy">
                <StudioBuddy mood={buddyMood} size="lg" />
              </div>
              <h3>Turn Any GitHub Repo or Skill into a No-Chat Control Studio</h3>
              <p>
                Paste any GitHub repository URL above or pick an installed coding-agent skill below.
                We strip out the boilerplate, extract every real capability into a labeled sidebar
                with symbols, and let OpenUI draw the controls — zero chat box.
              </p>
            </div>

            {localSkills.length > 0 && (
              <section className="local-skills-section">
                <div className="local-skills-header">
                  <h4>Installed Coding Agent Skills ({localSkills.length})</h4>
                  <input
                    type="search"
                    className="skills-search"
                    placeholder="Search installed skills..."
                    value={skillSearch}
                    onChange={(e) => setSkillSearch(e.target.value)}
                  />
                </div>
                <div className="local-skills-grid">
                  {filteredLocalSkills.map((skill) => (
                    <button
                      key={skill.id}
                      type="button"
                      disabled={isAnalyzing}
                      className="skill-card-btn"
                      onClick={() => {
                        setRepoUrl(`skill://${skill.name}`);
                        void handleAnalyze(undefined, undefined, skill.id);
                      }}
                    >
                      <div className="skill-card-head">
                        <span className="skill-card-name">{skill.name}</span>
                        <span className="skill-source-badge">{skill.source}</span>
                      </div>
                      {skill.description && (
                        <p className="skill-card-desc">{skill.description}</p>
                      )}
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        </main>
      ) : (
        <div className="studio-grid">
          {/* Left Column: Labeled Capability Layers */}
          <aside className="studio-sidebar">
            <div className="sidebar-section-header">
              <h2>{analysis.repoName}</h2>
              <span className="count-chip">{analysis.capabilities.length}</span>
            </div>

            <div className="studio-layer-list" role="listbox" aria-label="Repo Capabilities">
              {analysis.capabilities.map((cap) => {
                const active = selectedCap?.id === cap.id;
                return (
                  <button
                    key={cap.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    style={{ "--tool-accent": cap.color } as CSSProperties}
                    className={`studio-layer-item ${active ? "studio-layer-active" : ""}`}
                    onClick={() => setSelectedCapId(cap.id)}
                  >
                    <span className="tool-accent-bar" />
                    <span className="layer-symbol" aria-hidden="true">
                      {cap.symbol}
                    </span>
                    <span className="layer-label">{cap.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="studio-repo-meta">
              <div className="meta-row">
                <span>Readiness</span>
                <strong>{analysis.readinessLabel}</strong>
              </div>
              <p className="meta-reason">{analysis.readinessReason}</p>
            </div>
          </aside>

          {/* Center Stage: Live Preview / OpenUI / Code */}
          <section className="studio-stage">
            <div className="stage-toolbar">
              <div className="stage-inputs-row">
                <div className="stage-subject-wrap">
                  <label htmlFor="studio-subject" className="stage-subject-label">
                    Subject
                  </label>
                  <input
                    id="studio-subject"
                    type="text"
                    className="stage-subject-input"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder={analysis.defaultSubject}
                  />
                </div>

                <div className="stage-subject-wrap">
                  <label htmlFor="studio-mix-repo" className="stage-subject-label">
                    Mix Repo
                  </label>
                  <input
                    id="studio-mix-repo"
                    type="text"
                    className="stage-subject-input"
                    value={targetRepoUrl}
                    onChange={(e) => setTargetRepoUrl(e.target.value)}
                    placeholder="Optional 2nd GitHub repo URL..."
                  />
                </div>
              </div>

              <div className="stage-actions">
                {isApplying && (
                  <span className="streaming-badge">
                    <span className="streaming-dot" />
                    Building...
                  </span>
                )}
                {cleanOutput && analysis.outputKind === "html-preview" && (
                  <button
                    type="button"
                    className={`btn-ghost btn-compact ${isRecording ? "btn-recording" : ""}`}
                    onClick={() => void handleToggleRecordVideo()}
                    title="Record the full preview as a .webm video (without audio)"
                  >
                    {isRecording ? "⏹ Stop & Save Video" : "⏺ Record Video"}
                  </button>
                )}
                <div className="view-toggle" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={stageTab === "preview"}
                    className={`view-toggle-btn ${stageTab === "preview" ? "view-toggle-active" : ""}`}
                    onClick={() => setStageTab("preview")}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={stageTab === "code"}
                    className={`view-toggle-btn ${stageTab === "code" ? "view-toggle-active" : ""}`}
                    onClick={() => setStageTab("code")}
                  >
                    Code
                  </button>
                </div>
              </div>
            </div>

            {/* Media & Voiceover Strip */}
            <div className="stage-media-bar">
              <div className="media-group">
                <span className="media-label">Voiceover:</span>
                <div className="seg-group seg-group-compact" role="group" aria-label="Voiceover Mode">
                  <button
                    type="button"
                    className={`seg-btn ${voiceoverMode === "none" ? "seg-btn-active" : ""}`}
                    onClick={() => setVoiceoverMode("none")}
                  >
                    Off
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${voiceoverMode === "auto" ? "seg-btn-active" : ""}`}
                    onClick={() => setVoiceoverMode("auto")}
                  >
                    AI Voice
                  </button>
                  <label className={`seg-btn ${voiceoverMode === "custom" ? "seg-btn-active" : ""}`}>
                    <input
                      type="file"
                      accept="audio/*"
                      className="sr-only"
                      onChange={(e) => handleVoiceoverUpload(e.target.files?.[0] ?? null)}
                    />
                    {voiceoverFileName ? `Audio: ${voiceoverFileName}` : "Upload Audio"}
                  </label>
                </div>
              </div>

              <div className="media-group">
                <label className="btn-ghost btn-compact upload-pill">
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="sr-only"
                    onChange={(e) => handleVisualUpload(e.target.files)}
                  />
                  + Visuals {visuals.length > 0 ? `(${visuals.length})` : ""}
                </label>

                {visuals.map((v) => (
                  <span key={v.token} className="visual-chip" title={v.name}>
                    <span>🖼️ {v.name}</span>
                    <button
                      type="button"
                      className="visual-chip-remove"
                      onClick={() =>
                        setVisuals((prev) => prev.filter((item) => item.token !== v.token))
                      }
                      aria-label={`Remove ${v.name}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>

            {voiceoverMode === "custom" && voiceoverAudioUrl && (
              <div className="voiceover-player-bar">
                <span className="media-label">🎙️ {voiceoverFileName}</span>
                <audio controls src={voiceoverAudioUrl} className="voiceover-audio" />
              </div>
            )}

            <div className="stage-canvas">
              {!cleanOutput && !isApplying ? (
                <div className="state-card">
                  <div className="state-icon">🎛️</div>
                  <h3>{analysis.owner}/{analysis.repoName}</h3>
                  <p>{analysis.repoSummary}</p>
                  <p className="stage-hint">
                    Pick any layer on the left, adjust its controls on the right, and click{" "}
                    <strong>Apply &amp; Generate</strong>.
                  </p>
                  <button type="button" className="btn-run stage-cta" onClick={() => void handleApply()}>
                    Apply &amp; Generate
                  </button>
                </div>
              ) : stageTab === "code" ? (
                <div className="code-stage">
                  <div className="code-stage-bar">
                    <span>{analysis.outputKind === "html-preview" ? "HTML / GSAP Output" : "OpenUI Lang"}</span>
                    <button type="button" className="btn-ghost btn-compact" onClick={() => void handleCopy()}>
                      {copied ? "Copied!" : "Copy Code"}
                    </button>
                  </div>
                  <pre className="raw-json-pre">{cleanOutput}</pre>
                </div>
              ) : analysis.outputKind === "html-preview" ? (
                <div ref={previewWrapRef} className="preview-frame-wrap">
                  <iframe
                    title="Live Repo Studio Preview"
                    className="preview-iframe"
                    sandbox="allow-scripts"
                    srcDoc={cleanOutput}
                  />
                </div>
              ) : (
                <div className="openui-canvas">
                  <ThemeProvider mode="light">
                    <Renderer
                      response={cleanOutput}
                      library={library}
                      isStreaming={isApplying}
                    />
                  </ThemeProvider>
                </div>
              )}
            </div>
          </section>

          {/* Right Column: OPENUI Control Panel */}
          <aside className="studio-controls">
            {selectedCap ? (
              <>
                <div className="controls-header">
                  <div className="tool-runner-title-row">
                    <span className="layer-symbol" aria-hidden="true">
                      {selectedCap.symbol}
                    </span>
                    <h3>{selectedCap.label}</h3>
                    <span className="openui-pill">OPENUI</span>
                  </div>
                  <p className="controls-subtitle">{selectedCap.summary}</p>
                </div>

                <div className="controls-body">
                  {selectedCap.controls.map((ctrl) => (
                    <div key={ctrl.key} className="control-block">
                      <div className="control-label-row">
                        <label className="schema-label">{ctrl.label}</label>
                      </div>
                      {ctrl.description && <p className="schema-desc">{ctrl.description}</p>}
                      {renderControl(selectedCap, ctrl)}
                    </div>
                  ))}

                  <div className="control-block additional-info-block">
                    <label htmlFor="additional-info" className="schema-label">
                      Additional Info &amp; Instructions
                    </label>
                    <p className="schema-desc">
                      Optional extra instructions, brand notes, or constraints to apply.
                    </p>
                    <textarea
                      id="additional-info"
                      rows={3}
                      className="schema-textarea"
                      placeholder="e.g. Use our brand tagline, keep pacing fast, export for mobile..."
                      value={additionalInfo}
                      onChange={(e) => setAdditionalInfo(e.target.value)}
                    />
                  </div>
                </div>

                <div className="controls-footer">
                  <button
                    type="button"
                    className="btn-run controls-apply-btn"
                    disabled={isApplying}
                    onClick={() => void handleApply()}
                  >
                    {isApplying ? "Generating..." : "Apply & Generate"}
                  </button>
                </div>
              </>
            ) : (
              <div className="sidebar-empty">Select a layer on the left to edit its controls.</div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
