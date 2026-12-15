# Repo Studio — Burn The Chat (Track 02: Application)

**Track:** Application (Slow Burn) · **Bonus entered:** Best Use of Monid

Turn any **GitHub repository**, **installed coding-agent skill**, or **remote MCP server** into a live, no-chat interactive studio. **OpenUI** renders the interface. Nothing is a wall of chat text.

> **Rule Zero:** no chat input box anywhere.

**Demo video:** <ADD YOUR LOOM OR YOUTUBE LINK HERE>

## Three engines

| Engine | What it does | How OpenUI is used |
|---|---|---|
| **Repo Studio** | Paste a GitHub URL, or pick a local coding-agent skill. An LLM extracts 4 to 7 capability layers with typed controls, you adjust them, then Apply. | Streams **OpenUI Lang** and renders it with `<Renderer />` |
| **MCP Studio** | Connects to any remote MCP server over Streamable HTTP with SSE fallback, lists its tools, and renders the catalog plus every tool result. | Every result is OpenUI Lang, with generated `@CallMcpTool` and `@PrefillMcpTool` buttons wired back to the live server |
| **Tools (Monid)** | Ask for a capability, compare the live endpoints Monid finds, run one, watch what it costs. | Comparison board, schema form, cost meter |

## Monid: priced tool calls instead of a chat reply

Monid's discovery returns a *set* of endpoints for one job, each with its own price, health and latency. Choosing between them is a comparison, which is the one thing a chat reply is worst at and an interface is best at. So the panel makes Monid's pricing the interface.

- **Ask** — describe the job in plain English.
- **Compare** — a board of candidate endpoints sorted cheapest first, each with the price as a human string, a health dot, p50 and p95 latency, and tags. The cheapest healthy option is badged as the suggestion. Clicking a row inspects the full schema, price object and the provider's notes.
- **Run** — a form built from the inspect response, a `maxCost` guard defaulted to the inspected price, and the run is refused if the estimate exceeds it. The cost meter shows estimate, actual charge, and wallet balance before and after.

Entered for the **Best Use of Monid** bonus. Monid is wired into the product, not mentioned in a caption.

## Quick start

```bash
cd openui-app
npm install
cp .env.example .env      # fill in the keys below
npm run dev
```

Then open http://localhost:3000.

| Key | Required | Where it comes from |
|---|---|---|
| `THESYS_API_KEY` | yes | `npx @openuidev/cli@latest generate-api-key` |
| `MONID_API_KEY` | yes, for the Tools panel | app.monid.ai |
| `GITHUB_TOKEN` | optional | raises the GitHub API rate limit for repo analysis |

All three are server-side only and never reach the client bundle.

## Install as a coding-agent skill

```bash
npx skills add Tushar6809/Repo-Studio
```

Works in Claude Code, Codex, Cursor, Kiro, OpenCode and Antigravity.

## Architecture

- `openui-app/src/components/StudioShell.tsx` — switches between the three engines
- `openui-app/src/components/RepoStudio.tsx` — capability layers, OpenUI stage, control panel
- `openui-app/src/components/McpWorkspace.tsx` — MCP client, `SchemaForm`, OpenUI `<Renderer />`, OpenUI / Raw JSON toggle
- `openui-app/src/components/ToolsPanel.tsx` — Monid Ask / Compare / Run
- `openui-app/src/lib/monid.ts` — Monid client: discover, inspect, run, wallet
- `openui-app/src/app/api/monid/{discover,inspect,run,wallet}/route.ts` — the four Monid routes
- `openui-app/src/app/api/repo/{analyze,apply}/route.ts` — repo and skill distiller, OpenUI Lang generator
- `openui-app/src/app/api/mcp/*` and `openui-app/src/app/api/render/route.ts` — MCP client and the OpenUI streaming renderer

## License

[MIT](LICENSE)
