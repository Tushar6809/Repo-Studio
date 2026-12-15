import { monidFetch } from "@/lib/monid";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      query?: string;
      limit?: number;
      includeUnavailable?: boolean;
    };

    const query = typeof body?.query === "string" ? body.query.trim() : "";
    if (!query) {
      return Response.json({ error: "Query is required." }, { status: 400 });
    }

    const limit =
      typeof body.limit === "number" && body.limit >= 1 && body.limit <= 20
        ? Math.floor(body.limit)
        : 6;

    const { ok, status, data } = await monidFetch("/v1/discover", {
      method: "POST",
      body: JSON.stringify({
        query,
        limit,
        includeUnavailable: Boolean(body.includeUnavailable),
      }),
    });

    return Response.json(data, { status: ok ? 200 : status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Discover request failed.";
    return Response.json({ error: message }, { status: 502 });
  }
}
