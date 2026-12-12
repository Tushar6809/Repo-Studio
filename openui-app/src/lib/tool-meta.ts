import type { McpToolInfo } from "@/lib/mcp";

export interface ToolVisual {
  symbol: string;
  color: string;
  bg: string;
  category: string;
}

const RULES: Array<{ test: RegExp; visual: ToolVisual }> = [
  {
    test: /\b(search|find|query|lookup|grep|filter)\b/i,
    visual: { symbol: "🔍", color: "#2563eb", bg: "#eff6ff", category: "Search" },
  },
  {
    test: /\b(delete|remove|destroy|drop|purge|archive)\b/i,
    visual: { symbol: "🗑️", color: "#dc2626", bg: "#fef2f2", category: "Delete" },
  },
  {
    test: /\b(update|edit|patch|modify|set|assign|rename|configure)\b/i,
    visual: { symbol: "✏️", color: "#d97706", bg: "#fffbeb", category: "Edit" },
  },
  {
    test: /\b(create|add|new|insert|post|publish|submit|open)\b/i,
    visual: { symbol: "✨", color: "#16a34a", bg: "#f0fdf4", category: "Create" },
  },
  {
    test: /\b(doc|docs|documentation|readme|wiki|guide|manual|explain)\b/i,
    visual: { symbol: "📖", color: "#7c3aed", bg: "#f5f3ff", category: "Docs" },
  },
  {
    test: /\b(code|repo|git|branch|commit|pr|pull|issue|diff|file|ast)\b/i,
    visual: { symbol: "💻", color: "#0284c7", bg: "#f0f9ff", category: "Code" },
  },
  {
    test: /\b(db|sql|table|row|record|schema|analytics|metric|stat)\b/i,
    visual: { symbol: "🗄️", color: "#0d9488", bg: "#f0fdfa", category: "Data" },
  },
  {
    test: /\b(user|member|team|org|auth|token|permission|role)\b/i,
    visual: { symbol: "👤", color: "#4f46e5", bg: "#eef2ff", category: "Account" },
  },
  {
    test: /\b(fetch|get|read|list|view|show|inspect|describe)\b/i,
    visual: { symbol: "📄", color: "#475569", bg: "#f1f5f9", category: "Read" },
  },
];

const DEFAULT_VISUAL: ToolVisual = {
  symbol: "⚡",
  color: "#6366f1",
  bg: "#eef2ff",
  category: "Tool",
};

export function getToolVisual(tool: Pick<McpToolInfo, "name" | "description">): ToolVisual {
  const hay = `${tool.name.replace(/[_-]+/g, " ")} ${tool.description ?? ""}`;
  for (const rule of RULES) {
    if (rule.test.test(hay)) {
      return rule.visual;
    }
  }
  return DEFAULT_VISUAL;
}
