import { monidFetch } from "@/lib/monid";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      provider?: string;
      endpoint?: string;
      maxCost?: number;
      input?: {
        body?: Record<string, unknown>;
        queryParams?: Record<string, unknown>;
        pathParams?: Record<string, unknown>;
      };
    };

    const provider = typeof body?.provider === "string" ? body.provider.trim() : "";
    const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : "";
    if (!provider || !endpoint) {
      return Response.json({ error: "provider and endpoint are required." }, { status: 400 });
    }

    const payload: Record<string, unknown> = {
      provider,
      endpoint,
      input: body.input ?? { body: {}, queryParams: {}, pathParams: {} },
      tag: "repo-studio-panel",
    };

    if (typeof body.maxCost === "number" && Number.isFinite(body.maxCost)) {
      payload.maxCost = body.maxCost;
    }

    const { ok, status, data } = await monidFetch("/v1/run", {
      method: "POST",
      body: JSON.stringify(payload),
    });

    return Response.json(data, { status: ok ? 200 : status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Run request failed.";
    return Response.json({ error: message }, { status: 502 });
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const runId = searchParams.get("runId")?.trim() ?? "";
    if (!runId) {
      return Response.json({ error: "runId is required." }, { status: 400 });
    }

    const { ok, status, data } = await monidFetch(`/v1/runs/${encodeURIComponent(runId)}`, {
      method: "GET",
    });

    return Response.json(data, { status: ok ? 200 : status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Poll run failed.";
    return Response.json({ error: message }, { status: 502 });
  }
}
