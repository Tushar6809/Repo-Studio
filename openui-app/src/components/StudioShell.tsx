"use client";

import McpWorkspace from "@/components/McpWorkspace";
import RepoStudio from "@/components/RepoStudio";
import { useState } from "react";

export default function StudioShell() {
  const [mode, setMode] = useState<"repo" | "mcp">("repo");

  if (mode === "mcp") {
    return <McpWorkspace onSwitchMode={setMode} />;
  }

  return <RepoStudio onSwitchMode={setMode} />;
}
