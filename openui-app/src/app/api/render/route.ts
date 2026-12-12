import librarySpec from "@/generated/spec.json";
import { requiredEnv } from "@/lib/env";
import { resolveRequestedModel } from "@/lib/models";
import { generateSystemPrompt, type LibrarySpec, type PromptOptions } from "@openuidev/lang-core";
import OpenAI from "openai";

export const runtime = "nodejs";

interface ToolSummary {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

const MCP_RENDER_RULES = [
  "You are an autonomous UI renderer for MCP (Model Context Protocol) tool outputs. Never output plain prose or raw JSON dumps.",
  "Always output valid OpenUI Lang starting with the root component (Col).",
  "Analyze rawResult and pick the best-fit visual structure:",
  "- Tabular arrays or lists of records -> Table (with sortable columns) or structured List / Grid of Cards.",
  "- Issues, PRs, repos, users, or items -> Grid of Cards with Tags/Badges, status indicators, and key metadata.",
  "- Chronological events, logs, or steps -> Timeline or ordered list.",
  "- Summaries or metrics -> Row/Grid of stat Cards paired with key details.",
  "Inspect allTools to discover related read, detail, update, assign, or delete tools on this MCP server.",
  "Include interactive Button components for relevant follow-up actions:",
  "- Use @CallMcpTool(toolName, argsJson) for safe read/view/refresh or immediate one-click actions where all arguments are already known from rawResult.",
  "- Use @PrefillMcpTool(toolName, argsJson) for destructive, multi-field, or user-editable write actions so the user can review/edit arguments in the control panel before running.",
  "Pass exact IDs and values from rawResult inside argsJson as a valid JSON string.",
];

const MCP_CATALOG_RULES = [
  "You are an autonomous UI renderer for an MCP server's tool catalog. Never output plain prose or raw JSON.",
  "Always output valid OpenUI Lang starting with the root component (Col).",
  "Read allTools and organize them into small, scannable, clickable banners (Cards in a Grid) grouped by purpose (e.g. Search, Docs, Read, Write/Edit).",
  "Each tool banner should include: a clear title, a short 1-line summary of what it does, a category Tag/Badge, and a Button labeled 'Open Editor' (or 'Configure') wired to @PrefillMcpTool(toolName, argsJson) with sensible starter argsJson (e.g. '{}' or example keys from its inputSchema).",
  "For zero-argument read tools, you may also include a secondary 'Run Now' Button wired to @CallMcpTool(toolName, '{}').",
  "Keep each banner compact and crisp so the user can scan the whole MCP server at a glance and click any banner to edit and run that tool.",
];

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      mode?: "result" | "catalog";
      toolName?: string;
      args?: Record<string, unknown>;
      rawResult?: unknown;
      allTools?: ToolSummary[];
      model?: unknown;
    };

    const mode = body?.mode === "catalog" ? "catalog" : "result";
    const toolName = typeof body?.toolName === "string" ? body.toolName.trim() : "";
    if (mode === "result" && !toolName) {
      return Response.json({ error: "toolName is required" }, { status: 400 });
    }

    const model = resolveRequestedModel(body.model);
    if (!model) {
      return Response.json({ error: "Requested model is not available" }, { status: 400 });
    }

    const rawSpec = librarySpec as unknown as LibrarySpec & {
      promptOptions?: PromptOptions;
    };
    const { promptOptions: basePromptOptions, ...libraryOnly } = rawSpec;

    const mergedPromptOptions: PromptOptions = {
      ...basePromptOptions,
      additionalRules: [
        ...(basePromptOptions?.additionalRules ?? []),
        ...(mode === "catalog" ? MCP_CATALOG_RULES : MCP_RENDER_RULES),
      ],
    };

    const systemPrompt = generateSystemPrompt({
      cloud: true,
      library: libraryOnly as LibrarySpec,
      promptOptions: mergedPromptOptions,
    });

    const compactTools = Array.isArray(body.allTools)
      ? body.allTools.map((t) => ({
          name: t.name,
          description: t.description ?? "",
          inputSchema: t.inputSchema ?? null,
        }))
      : [];

    const userPayload =
      mode === "catalog"
        ? JSON.stringify({ allTools: compactTools }, null, 2)
        : JSON.stringify(
            {
              executedTool: toolName,
              arguments: body.args ?? {},
              rawResult: body.rawResult ?? null,
              allTools: compactTools,
            },
            null,
            2,
          );

    const userPrompt =
      mode === "catalog"
        ? `Read all tools on this MCP server and render compact, clickable OpenUI banners so the user can click any tool to open and edit it:\n\n${userPayload}`
        : `Render an interactive OpenUI interface for this MCP tool execution:\n\n${userPayload}`;

    const gateway = new OpenAI({
      apiKey: requiredEnv("THESYS_API_KEY"),
      baseURL: "https://api.thesys.dev/v1",
    });

    const completion = await gateway.chat.completions.create({
      model,
      stream: true,
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: userPrompt,
        },
      ],
    });

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          for await (const chunk of completion) {
            const text = chunk.choices[0]?.delta?.content;
            if (text) {
              controller.enqueue(encoder.encode(text));
            }
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Streaming error";
          controller.enqueue(encoder.encode(`\n\n// Error: ${msg}`));
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to render OpenUI output";
    return Response.json({ error: message }, { status: 500 });
  }
}
