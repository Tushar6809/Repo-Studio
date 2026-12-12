---
name: repo-studio
description: "Launch and customize Repo Studio, a no-chat OpenUI workspace that turns any GitHub repository, installed coding-agent skill, or remote MCP server into an interactive control studio."
---

# Repo Studio (OpenUI)

Use this skill when the user wants to run, customize, or connect **Repo Studio** (inside `openui-app/`) as a visual, no-chat interface for GitHub repos, local coding-agent skills, or MCP servers.

## Setup

1. Install dependencies in `openui-app`:
   ```bash
   cd openui-app
   npm install
   ```
2. Ask the user to mint their free OpenUI Gateway key in their own terminal (never ask for or echo key values):
   ```bash
   cd openui-app
   npx @openuidev/cli@latest generate-api-key
   ```
3. Start the studio:
   ```bash
   cd openui-app
   npm run dev
   ```
4. Open `http://localhost:3000`.

## Modes

- **GitHub Repo Mode:** Paste any `https://github.com/<owner>/<repo>` URL or click an installed skill from the **Skills** list to distill its capabilities into a 3-column OpenUI control studio.
- **MCP Mode:** Switch to **MCP** in the top bar to connect to any Streamable HTTP or SSE MCP server URL and render tool outputs live with `@openuidev/react-lang`.
