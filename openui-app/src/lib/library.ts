/** Entry point for `openui generate src/lib/library.ts --spec`, which writes both exports to `src/generated/spec.json`. */
import { library as baseLibrary, promptOptions } from "@openuidev/intelligent-ui-library";
import { defineAction } from "@openuidev/react-lang";
import { z } from "zod";

export const callMcpTool = defineAction({
  name: "CallMcpTool",
  description:
    "Immediately execute an MCP tool on the connected server. Use for safe read/refresh or simple one-click actions where all arguments are already known from the result.",
  params: z.object({
    toolName: z.string().describe("Exact MCP tool name from allTools."),
    argsJson: z.string().describe("JSON-encoded object of tool arguments, e.g. '{\"id\":\"123\"}'."),
  }),
});

export const prefillMcpTool = defineAction({
  name: "PrefillMcpTool",
  description:
    "Select an MCP tool in the left control panel and pre-fill its schema form with arguments so the user can review or edit before clicking Run. Use for destructive, multi-field, or user-editable write tools.",
  params: z.object({
    toolName: z.string().describe("Exact MCP tool name from allTools."),
    argsJson: z.string().describe("JSON-encoded object of initial tool arguments."),
  }),
});

export const library = baseLibrary.extend({
  actions: {
    add: [callMcpTool, prefillMcpTool],
  },
});

export { promptOptions };
