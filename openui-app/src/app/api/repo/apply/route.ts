import librarySpec from "@/generated/spec.json";
import { requiredEnv } from "@/lib/env";
import { fetchGitHubRepoContext } from "@/lib/github";
import { resolveRequestedModel } from "@/lib/models";
import { generateSystemPrompt, type LibrarySpec, type PromptOptions } from "@openuidev/lang-core";
import OpenAI from "openai";
import type { RepoAnalysis } from "../analyze/route";

export const runtime = "nodejs";
export const maxDuration = 180;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      analysis?: RepoAnalysis;
      configValues?: Record<string, Record<string, unknown>>;
      subject?: string;
      additionalInfo?: string;
      targetRepoUrl?: string;
      voiceoverMode?: "none" | "auto" | "custom";
      visuals?: Array<{ token: string; name: string }>;
      contextSnippet?: { skillMd?: string | null; readmeMd?: string | null };
      model?: unknown;
    };

    const analysis = body.analysis;
    if (!analysis) {
      return Response.json({ error: "analysis is required." }, { status: 400 });
    }

    const model = resolveRequestedModel(body.model);
    if (!model) {
      return Response.json({ error: "Requested model is not available." }, { status: 400 });
    }

    const gateway = new OpenAI({
      apiKey: requiredEnv("THESYS_API_KEY"),
      baseURL: "https://api.thesys.dev/v1",
      timeout: 180_000,
      maxRetries: 1,
    });

    const isHtmlPreview = analysis.outputKind === "html-preview";
    const visuals = Array.isArray(body.visuals) ? body.visuals : [];
    const voiceoverMode = body.voiceoverMode ?? "none";

    let targetRepoContext: {
      repo: string;
      description: string;
      readmeMd: string | null;
    } | null = null;
    if (typeof body.targetRepoUrl === "string" && body.targetRepoUrl.trim()) {
      try {
        const target = await fetchGitHubRepoContext(body.targetRepoUrl.trim());
        targetRepoContext = {
          repo: `${target.owner}/${target.repo}`,
          description: target.description,
          readmeMd: target.readmeContent?.slice(0, 6000) ?? null,
        };
      } catch {
        targetRepoContext = {
          repo: body.targetRepoUrl.trim(),
          description: "Target repository URL provided by user.",
          readmeMd: null,
        };
      }
    }

    let systemPrompt = "";
    if (isHtmlPreview) {
      systemPrompt = [
        "You are an expert motion-graphics and frontend generator executing a GitHub repository's skill.",
        "Output ONLY a complete, self-contained, single-file HTML5 document starting with <!DOCTYPE html> and ending with </html>.",
        "Do NOT wrap the HTML in markdown code fences (no ```html).",
        "Follow the repository's SKILL.md / README.md conventions and the user's exact control panel settings.",
        "If targetRepository is provided, combine the primary skill/engine's style and choreography with the targetRepository's actual product features, name, and value proposition.",
        "CRITICAL VIEWPORT & CENTERING RULES: Set `html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; display: flex; align-items: center; justify-content: center; }` so the stage is ALWAYS centered in the iframe.",
        "Never use unscaled fixed pixel dimensions like `width: 1920px; height: 1080px` that overflow or clip in a corner. Use `width: 100%; height: 100%;` (or a centered responsive container with `max-width: 100%; max-height: 100%; aspect-ratio: 16 / 9` or `9 / 16` matching the selected aspect ratio) and use percentage / `vmin` / `clamp()` units so all elements, cameras, and typography stay centered and fully visible at any window size.",
        "For motion/promo/explainer builds, use GSAP 3 from https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js (or pure CSS/SVG if SVG-only) with smooth, cinematic choreography and a clean Replay button in the bottom-right corner.",
        "PACING & DURATION: Build a full, multi-scene 20 to 40 second storyboard (4 to 6 distinct scenes with clear transitions, hold times of 3–5 seconds per scene so text is readable, and a strong finale). Never make a 1-second or 2-second loop.",
        voiceoverMode === "auto"
          ? "VOICEOVER REQUIRED: Include a concise, punchy voiceover narration script synced to the scene transitions using `window.speechSynthesis` (SpeechSynthesisUtterance) with a Play / Mute Voiceover button in the bottom corner."
          : "If background music / audio is enabled in the settings, include a subtle Web Audio API ambient synth / pulse toggle button in the corner (muted until clicked or played).",
        visuals.length > 0
          ? `ATTACHED VISUALS: The user attached ${visuals.length} image(s). Embed them prominently in the promo scenes using <img src="{{VISUAL_1}}" ... />, etc. (exact token strings: ${visuals.map((v) => `${v.token} (${v.name})`).join(", ")}) with clean framing, rounded corners, and ` +
            "`object-fit: contain`" +
            "."
          : "",
      ]
        .filter(Boolean)
        .join("\n");
    } else {
      const rawSpec = librarySpec as unknown as LibrarySpec & {
        promptOptions?: PromptOptions;
      };
      const { promptOptions: basePromptOptions, ...libraryOnly } = rawSpec;
      const mergedPromptOptions: PromptOptions = {
        ...basePromptOptions,
        additionalRules: [
          ...(basePromptOptions?.additionalRules ?? []),
          "You are rendering the applied output of a GitHub repository studio. Never output plain prose or raw JSON.",
          "Always output valid OpenUI Lang starting with the root component (Col).",
          "Show a crisp summary header, key configured parameters, actionable steps / commands, and clean Cards or Tables.",
        ],
      };
      systemPrompt = generateSystemPrompt({
        cloud: true,
        library: libraryOnly as LibrarySpec,
        promptOptions: mergedPromptOptions,
      });
    }

    const userPrompt = JSON.stringify(
      {
        repository: `${analysis.owner}/${analysis.repoName}`,
        targetRepository: targetRepoContext,
        subject: body.subject || analysis.defaultSubject,
        additionalInstructions: body.additionalInfo?.trim() || null,
        voiceoverMode,
        attachedVisuals: visuals,
        configuredSettings: body.configValues ?? {},
        skillGuidelines: body.contextSnippet?.skillMd ?? null,
        readmeGuidelines: body.contextSnippet?.readmeMd ?? null,
      },
      null,
      2,
    );

    const completion = await gateway.chat.completions.create({
      model,
      stream: true,
      reasoning_effort: "low",
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: isHtmlPreview
            ? `Generate the live, self-contained HTML deliverable using these exact studio settings:\n\n${userPrompt}`
            : `Generate the interactive OpenUI result for these exact studio settings:\n\n${userPrompt}`,
        },
      ],
    });

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          for await (const chunk of completion) {
            const text = chunk.choices[0]?.delta?.content;
            if (text) controller.enqueue(encoder.encode(text));
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Streaming error";
          controller.enqueue(encoder.encode(`\n<!-- Error: ${msg} -->`));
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
    const message = error instanceof Error ? error.message : "Failed to apply configuration.";
    return Response.json({ error: message }, { status: 500 });
  }
}
