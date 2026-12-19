export type AIToolRisk = "read" | "navigate" | "mutate";

export interface AIToolResult {
  ok: boolean;
  message: string;
  data?: unknown;
  error?: string;
  rejected?: boolean;
}

export interface AITool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  risk: AIToolRisk;
  execute: (args: any) => Promise<AIToolResult>;
}

export interface AIToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}
