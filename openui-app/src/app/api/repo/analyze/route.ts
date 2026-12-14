import { requiredEnv } from "@/lib/env";
import { fetchGitHubRepoContext } from "@/lib/github";
import { readLocalSkillContext } from "@/lib/local-skills";
import { resolveRequestedModel } from "@/lib/models";
import OpenAI from "openai";

export const runtime = "nodejs";
export const maxDuration = 180;

export interface RepoControl {
  key: string;
  label: string;
  type: "enum" | "boolean" | "number" | "text" | "color";
  description?: string;
  options?: string[];
  min?: number;
  max?: number;
  defaultValue: string | number | boolean;
}

export interface RepoCapability {
  id: string;
  label: string;
  symbol: string;
  color: string;
  summary: string;
  controls: RepoControl[];
}

export interface RepoAnalysis {
  repoName: string;
  owner: string;
  url: string;
  readiness: "skill" | "cli" | "library" | "app" | "low-signal";
  readinessLabel: string;
  readinessReason: string;
  repoSummary: string;
  outputKind: "html-preview" | "openui-spec";
  defaultSubject: string;
  capabilities: RepoCapability[];
  rawContextSummary: {
    hasSkillMd: boolean;
    hasReadme: boolean;
    language: string | null;
    stars: number;
    fileCount: number;
  };
}

const ANALYZE_SYSTEM_PROMPT = `You are a product distiller that turns a GitHub repository into a clean, no-chat, visual control studio.

Read the repository's SKILL.md, README.md, package.json, and file list.
Strip out all unnecessary developer boilerplate (install steps, gitignore, lint, tests, internal file names) and extract ONLY what a user can actually configure and generate with this repo.

Return ONLY valid JSON matching this exact TypeScript shape:
{
  "readiness": "skill" | "cli" | "library" | "app" | "low-signal",
  "readinessLabel": string, // short 2-3 word badge, e.g. "Skill Detected", "CLI Tool", "UI Library", "Docs Only"
  "readinessReason": string, // 1 honest sentence explaining whether this repo exposes real configurable workflows or is low-signal/docs-only
  "repoSummary": string, // 1-2 crisp sentences describing what the repo does for the user
  "outputKind": "html-preview" | "openui-spec", // use "html-preview" if the repo produces visual web/motion/video/SVG/UI deliverables; otherwise "openui-spec"
  "defaultSubject": string, // a concrete example prompt/subject for the Apply button, e.g. "Launch promo for Acme AI"
  "capabilities": [
    {
      "id": string, // kebab-case
      "label": string, // short 1-3 word human label, e.g. "Format", "Background Music", "Typography", "Aspect Ratio", "Motion Style"
      "symbol": string, // single emoji icon that fits the capability, e.g. "🎬", "🎵", "🔤", "📐", "🎨", "✨", "⚡"
      "color": string, // distinct hex color from ["#2563eb", "#7c3aed", "#d97706", "#16a34a", "#0284c7", "#db2777", "#0d9488"]
      "summary": string, // 1 short line explaining what this layer controls
      "controls": [
        {
          "key": string,
          "label": string,
          "type": "enum" | "boolean" | "number" | "text" | "color",
          "description": string,
          "options": string[], // required if type === "enum" (2-5 concise options)
          "min": number, // required if type === "number"
          "max": number, // required if type === "number"
          "defaultValue": string | number | boolean
        }
      ]
    }
  ]
}

Rules:
- For actionable repos (skills, creative tools, UI libs, CLIs), create 4 to 7 clean capability layers in "capabilities", each with 1 to 4 crisp controls (prefer "enum" segmented pills, "boolean" toggles, "number" sliders, and "color" swatches over long text boxes).
- If the repo is empty, pure personal notes, or has NO clear user-facing workflows ("low-signal"), be honest: set readiness to "low-signal", explain why in readinessReason, and provide 2-3 exploratory capabilities (e.g. "Overview", "Architecture", "Quick Start") so the user still gets a clean breakdown without fake sliders.`;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      repoUrl?: string;
      localSkillId?: string;
      model?: unknown;
    };

    const repoUrl = typeof body?.repoUrl === "string" ? body.repoUrl.trim() : "";
    const localSkillId = typeof body?.localSkillId === "string" ? body.localSkillId.trim() : "";

    if (!repoUrl && !localSkillId) {
      return Response.json(
        { error: "GitHub repository URL or localSkillId is required." },
        { status: 400 },
      );
    }

    const model = resolveRequestedModel(body.model);
    if (!model) {
      return Response.json({ error: "Requested model is not available." }, { status: 400 });
    }

    const localSkill = localSkillId ? await readLocalSkillContext(localSkillId) : null;
    const ctx = localSkill ? null : await fetchGitHubRepoContext(repoUrl);

    const gateway = new OpenAI({
      apiKey: requiredEnv("THESYS_API_KEY"),
      baseURL: "https://api.thesys.dev/v1",
      timeout: 180_000,
      maxRetries: 1,
    });

    const userContextPayload = localSkill
      ? {
          repo: `local-skill/${localSkill.name}`,
          description: localSkill.description,
          language: "Skill",
          topics: ["coding-agent-skill", localSkill.source],
          filesSample: localSkill.files.slice(0, 50),
          skillMd: localSkill.skillContent.slice(0, 16000),
          readmeMd: null,
          packageJson: null,
        }
      : {
          repo: `${ctx!.owner}/${ctx!.repo}`,
          description: ctx!.description,
          language: ctx!.language,
          topics: ctx!.topics,
          filesSample: ctx!.files.slice(0, 50),
          skillMd: ctx!.skillContent?.slice(0, 16000) ?? null,
          readmeMd: ctx!.readmeContent?.slice(0, 8000) ?? null,
          packageJson: ctx!.packageJsonContent?.slice(0, 3000) ?? null,
        };

    const completionStream = await gateway.chat.completions.create({
      model,
      stream: true,
      reasoning_effort: "low",
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: ANALYZE_SYSTEM_PROMPT },
        {
          role: "user",
          content: JSON.stringify(userContextPayload),
        },
      ],
    });

    let rawJson = "";
    for await (const chunk of completionStream) {
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) rawJson += delta;
    }
    if (!rawJson.trim()) rawJson = "{}";
    const parsed = JSON.parse(rawJson) as Partial<RepoAnalysis>;

    const analysis: RepoAnalysis = {
      repoName: localSkill ? localSkill.name : ctx!.repo,
      owner: localSkill ? `${localSkill.source}-skill` : ctx!.owner,
      url: localSkill ? `skill://${localSkill.id}` : ctx!.url,
      readiness: parsed.readiness ?? (localSkill ? "skill" : "library"),
      readinessLabel: parsed.readinessLabel ?? (localSkill ? "Local Skill" : "Repo Analyzed"),
      readinessReason: parsed.readinessReason ?? "Extracted key capabilities.",
      repoSummary:
        parsed.repoSummary ??
        (localSkill ? localSkill.description : ctx!.description) ??
        "",
      outputKind: parsed.outputKind === "html-preview" ? "html-preview" : "openui-spec",
      defaultSubject:
        parsed.defaultSubject ?? `Build with ${localSkill ? localSkill.name : ctx!.repo}`,
      capabilities: Array.isArray(parsed.capabilities) ? parsed.capabilities : [],
      rawContextSummary: {
        hasSkillMd: localSkill ? true : Boolean(ctx!.skillContent),
        hasReadme: localSkill ? false : Boolean(ctx!.readmeContent),
        language: localSkill ? "Skill" : ctx!.language,
        stars: localSkill ? 0 : ctx!.stars,
        fileCount: localSkill ? localSkill.files.length : ctx!.files.length,
      },
    };

    return Response.json({
      analysis,
      contextSnippet: {
        skillMd: (localSkill ? localSkill.skillContent : ctx!.skillContent)?.slice(0, 8000) ?? null,
        readmeMd: localSkill ? null : ctx!.readmeContent?.slice(0, 4000) ?? null,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to analyze GitHub repository.";
    return Response.json({ error: message }, { status: 502 });
  }
}
