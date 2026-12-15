import { monidFetch } from "@/lib/monid";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      provider?: string;
      endpoint?: string;
    };

    const provider = typeof body?.provider === "string" ? body.provider.trim() : "";
    const endpoint = typeof body?.endpoint === "string" ? body.endpoint.trim() : "";
    if (!provider || !endpoint) {
      return Response.json({ error: "provider and endpoint are required." }, { status: 400 });
    }

    const { ok, status, data } = await monidFetch("/v1/inspect", {
      method: "POST",
      body: JSON.stringify({ provider, endpoint }),
    });

    return Response.json(data, { status: ok ? 200 : status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Inspect request failed.";
    return Response.json({ error: message }, { status: 502 });
  }
}
