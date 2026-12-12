import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export interface McpConnectionConfig {
  url: string;
  headers?: Record<string, string>;
}

export interface McpToolSchemaProperty {
  type?: string | string[];
  description?: string;
  enum?: unknown[];
  default?: unknown;
  items?: unknown;
  properties?: Record<string, McpToolSchemaProperty>;
  required?: string[];
  format?: string;
  minimum?: number;
  maximum?: number;
}

export interface McpToolInfo {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: {
    type?: string;
    properties?: Record<string, McpToolSchemaProperty>;
    required?: string[];
    [key: string]: unknown;
  };
}

function normalizeHeaders(headers?: Record<string, string>): Record<string, string> | undefined {
  if (!headers) return undefined;
  const cleaned: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const k = key.trim();
    const v = value.trim();
    if (k && v) cleaned[k] = v;
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function createClient(): Client {
  return new Client(
    { name: "openui-mcp-workspace", version: "0.1.0" },
    { capabilities: {} },
  );
}

/**
 * Connects to a remote MCP server (trying Streamable HTTP first, then falling
 * back to SSE), executes `fn(client)`, and always closes the client.
 */
export async function withMcpClient<T>(
  config: McpConnectionConfig,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(config.url.trim());
  } catch {
    throw new Error(`Invalid MCP server URL: "${config.url}"`);
  }

  const headers = normalizeHeaders(config.headers);
  const requestInit: RequestInit | undefined = headers ? { headers } : undefined;

  let client = createClient();
  let connected = false;

  try {
    const streamableTransport = new StreamableHTTPClientTransport(parsedUrl, {
      requestInit,
    });
    await client.connect(streamableTransport);
    connected = true;
  } catch (streamableError) {
    try {
      await client.close();
    } catch {
      // Ignore cleanup errors from failed transport attempt
    }

    client = createClient();
    try {
      const sseTransport = new SSEClientTransport(parsedUrl, {
        requestInit,
      });
      await client.connect(sseTransport);
      connected = true;
    } catch (sseError) {
      try {
        await client.close();
      } catch {
        // Ignore cleanup errors
      }
      const streamableMsg =
        streamableError instanceof Error ? streamableError.message : String(streamableError);
      const sseMsg = sseError instanceof Error ? sseError.message : String(sseError);
      if (streamableMsg.includes("<!DOCTYPE") || streamableMsg.includes("<html")) {
        throw new Error(
          "This URL returned an HTML webpage instead of an MCP server endpoint. Use a live MCP server URL (Streamable HTTP or SSE) — e.g. for a GitHub repo, try https://gitmcp.io/<owner>/<repo>.",
        );
      }
      throw new Error(
        `Failed to connect via Streamable HTTP (${streamableMsg.slice(0, 220)}) or SSE (${sseMsg.slice(0, 220)})`,
      );
    }
  }

  try {
    if (!connected) {
      throw new Error("MCP client failed to establish connection");
    }
    return await fn(client);
  } finally {
    try {
      await client.close();
    } catch {
      // Ignore close errors
    }
  }
}
