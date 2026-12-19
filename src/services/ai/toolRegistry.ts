import type { AITool, AIToolDefinition, AIToolResult } from "./toolTypes";
import { contextTools } from "./tools/contextTools";
import { fileTools } from "./tools/fileTools";
import { metadataTools } from "./tools/metadataTools";
import { bibliographyTools } from "./tools/bibliographyTools";
import { packageTools } from "./tools/packageTools";
import { settingsTemplateTools } from "./tools/settingsTemplateTools";
import { uiTools } from "./tools/uiTools";
import { failResult, parseJsonArgs, truncateText } from "./toolUtils";

const allTools: AITool[] = [
  ...contextTools,
  ...fileTools,
  ...metadataTools,
  ...bibliographyTools,
  ...packageTools,
  ...settingsTemplateTools,
  ...uiTools,
];

const toolsByName = new Map<string, AITool>(
  allTools.map((tool) => [tool.name, tool]),
);

export function getAgentTools(): AITool[] {
  return allTools;
}

export function getAgentToolDefinitions(): AIToolDefinition[] {
  return allTools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
  }));
}

export async function executeAgentTool(
  name: string,
  rawArgs: unknown,
): Promise<AIToolResult> {
  const tool = toolsByName.get(name);
  if (!tool) {
    return failResult(`Unknown tool '${name}'.`);
  }
  let args: Record<string, unknown>;
  try {
    args = parseJsonArgs(rawArgs);
  } catch (error) {
    return failResult(`Invalid JSON arguments for '${name}'.`, error);
  }
  const required = Array.isArray((tool.parameters as any)?.required)
    ? ((tool.parameters as any).required as string[])
    : [];
  const missing = required.filter(
    (key) => args[key] === undefined || args[key] === null,
  );
  if (missing.length > 0) {
    return failResult(
      `Missing required argument(s) for '${name}': ${missing.join(", ")}.`,
    );
  }
  try {
    return await tool.execute(args);
  } catch (error) {
    return failResult(`Tool '${name}' failed.`, error);
  }
}

export function serializeToolResultForModel(result: AIToolResult): string {
  const payload = {
    ok: result.ok,
    rejected: result.rejected,
    message: result.message,
    ...(result.data !== undefined ? { data: result.data } : {}),
    ...(result.error !== undefined ? { error: result.error } : {}),
  };
  return truncateText(JSON.stringify(payload), 30000);
}
