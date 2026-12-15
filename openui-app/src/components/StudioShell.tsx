"use client";

import McpWorkspace from "@/components/McpWorkspace";
import RepoStudio from "@/components/RepoStudio";
import ToolsPanel from "@/components/ToolsPanel";
import { useState } from "react";

export type StudioMode = "repo" | "mcp" | "tools";

export default function StudioShell() {
  const [mode, setMode] = useState<StudioMode>("repo");

  if (mode === "mcp") {
    return <McpWorkspace onSwitchMode={setMode} />;
  }

  if (mode === "tools") {
    return <ToolsPanel onSwitchMode={setMode} />;
  }

  return <RepoStudio onSwitchMode={setMode} />;
}
