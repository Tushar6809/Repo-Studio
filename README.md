# Repo Studio — Burn The Chat (Track 02: Application)

**Burn The Chat Track:** Application (Slow Burn)

Turn any **GitHub repository**, **installed coding-agent skill**, or **remote MCP server** into a live, no-chat interactive studio — with **OpenUI** rendering live interfaces instead of plain chat text.

> **Rule Zero:** No chat input box anywhere.

## How OpenUI Is Used

- **MCP Studio (`McpWorkspace`):** Streams **OpenUI Lang** from OpenUI Gateway (`https://api.thesys.dev/v1`) and renders every MCP tool result live with `<Renderer />` (`@openuidev/react-lang`), complete with custom `@CallMcpTool` and `@PrefillMcpTool` action buttons wired back to the MCP server.
- **Repo Studio (`RepoStudio`):** Distills any GitHub repo or local coding-agent skill into labeled capability layers (left sidebar) and React-driven controls (right panel). When you click **Apply & Generate**, **OpenUI (`<Renderer />`)** renders the interactive output in the center stage for CLI, library, and docs repos (and a live sandboxed HTML/GSAP preview for visual/motion skills).

## Features

- **GitHub Repo → Studio:** Paste any GitHub repo URL. Repo Studio reads `SKILL.md`, `README.md`, `package.json`, and the file tree, strips out boilerplate, and extracts labeled capability layers with symbols and color accents.
- **Installed Coding-Agent Skills:** Automatically scans `.agents/skills`, `~/.agents/skills`, `~/.claude/skills`, `~/.codex/skills`, and `~/.gemini/config/skills` so you can open any installed skill in one click.
- **Universal MCP Workspace:** Connect to any remote MCP server (Streamable HTTP or SSE fallback), inspect deterministic JSON Schema forms (`SchemaForm`), and flip between **OpenUI** and **Raw JSON** views.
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

Anyone using **Antigravity, Claude Code, Codex, OpenCode, Kiro, or Cursor** can install this repo's `SKILL.md`:

```bash
npx skills add Tushar6809/Repo-Studio
```

## Architecture

- `openui-app/src/components/RepoStudio.tsx` — 3-column Repo & Skill Studio (capability layers, live OpenUI/preview stage, control panel + Additional Info & Export)
- `openui-app/src/components/McpWorkspace.tsx` — Universal MCP Workspace with `SchemaForm`, OpenUI `<Renderer />`, `OpenUI | Raw JSON` toggle, and Recent Calls history
- `openui-app/src/components/StudioBuddy.tsx` — Reactive anthropomorphic character companion
- `openui-app/src/app/api/repo/analyze/route.ts` — GitHub & local skill distiller
- `openui-app/src/app/api/repo/apply/route.ts` — OpenUI Lang / live HTML/GSAP generator
- `openui-app/src/app/api/mcp/*` & `openui-app/src/app/api/render/route.ts` — Universal MCP client & OpenUI streaming renderer

## License

[MIT](LICENSE)
