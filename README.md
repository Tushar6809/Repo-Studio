# Repo Studio — Burn The Chat (OpenUI)

Turn any **GitHub repository**, **installed coding-agent skill**, or **remote MCP server** into a live, no-chat interactive control studio powered by **OpenUI**.

> **Rule Zero:** No chat input box anywhere. Every repo, skill, and tool renders as a visual control panel and live interface.

## Features

- **GitHub Repo → Studio:** Paste any GitHub repo URL (e.g. a skill, CLI, or UI library). Repo Studio reads `SKILL.md`, `README.md`, `package.json`, and the file tree, strips out boilerplate, and extracts labeled capability layers with symbols and color accents.
- **Installed Coding-Agent Skills:** Automatically discovers local skills in `.agents/skills`, `~/.agents/skills`, `~/.claude/skills`, `~/.codex/skills`, and `~/.gemini/config/skills` so you can turn any installed skill into a visual studio in one click.
- **Universal MCP Workspace:** Switch to **MCP** mode in the top bar to connect to any remote MCP server (Streamable HTTP or SSE fallback), inspect deterministic JSON Schema forms, and stream live OpenUI interfaces with `@CallMcpTool` and `@PrefillMcpTool` action loops.
- **Anthropomorphic UX:** Warm storybook palette paired with `StudioBuddy`, a reactive character companion whose eyes track your cursor and respond to `idle`, `thinking`, `happy`, and `error` states.

## Quick Start

```bash
cd openui-app
npm install
npx @openuidev/cli@latest generate-api-key   # claims your free THESYS_API_KEY in .env
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

> **Note:** `THESYS_API_KEY` lives in `openui-app/.env` (gitignored) and is only used on the server.

## Install as a Coding Agent Skill

Anyone using **Antigravity, Claude Code, Codex, OpenCode, Kiro, or Cursor** can install this repo's `SKILL.md` directly:

```bash
npx skills add Tushar6809/Repo-Studio
```

## Architecture

- `openui-app/src/components/RepoStudio.tsx` — 3-column Repo & Skill Studio (capability layers, live preview/OpenUI stage, control panel + Additional Info & Export)
- `openui-app/src/components/McpWorkspace.tsx` — Universal MCP Workspace with `SchemaForm`, OpenUI `<Renderer />`, `OpenUI | Raw JSON` toggle, and Recent Calls history
- `openui-app/src/components/StudioBuddy.tsx` — Reactive anthropomorphic character companion
- `openui-app/src/app/api/repo/analyze/route.ts` — GitHub & local skill distiller
- `openui-app/src/app/api/repo/apply/route.ts` — Live HTML/GSAP/SVG or OpenUI Lang generator
- `openui-app/src/app/api/mcp/*` & `openui-app/src/app/api/render/route.ts` — Universal MCP client & OpenUI streaming renderer
