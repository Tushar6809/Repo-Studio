import { withMcpClient } from "@/lib/mcp";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      url?: string;
      headers?: Record<string, string>;
      toolName?: string;
      args?: Record<string, unknown>;
    };

    const url = typeof body?.url === "string" ? body.url.trim() : "";
    const toolName = typeof body?.toolName === "string" ? body.toolName.trim() : "";

    if (!url) {
      return Response.json({ error: "MCP server URL is required." }, { status: 400 });
    }
    if (!toolName) {
      return Response.json({ error: "toolName is required." }, { status: 400 });
    }

    const args =
      body.args && typeof body.args === "object" && !Array.isArray(body.args) ? body.args : {};

    const result = await withMcpClient({ url, headers: body.headers }, async (client) => {
      return client.callTool({ name: toolName, arguments: args });
    });

    return Response.json({ result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "MCP tool call failed.";
    return Response.json({ error: message }, { status: 502 });
  }
}
