import { withMcpClient } from "@/lib/mcp";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      url?: string;
      headers?: Record<string, string>;
    };

    const url = typeof body?.url === "string" ? body.url.trim() : "";
    if (!url) {
      return Response.json({ error: "MCP server URL is required." }, { status: 400 });
    }

    const result = await withMcpClient({ url, headers: body.headers }, async (client) => {
      return client.listTools();
    });

    return Response.json({ tools: result.tools ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to connect to MCP server.";
    return Response.json({ error: message }, { status: 502 });
  }
}
