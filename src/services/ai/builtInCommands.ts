export type BuiltInCommandId =
  | "new"
  | "clear"
  | "compact"
  | "model"
  | "settings"
  | "retry";

export interface BuiltInCommandDefinition {
  id: BuiltInCommandId;
  name: BuiltInCommandId;
  descriptionKey: string;
}

export const BUILT_IN_COMMANDS: BuiltInCommandDefinition[] = [
  {
    id: "new",
    name: "new",
    descriptionKey: "ai.composer.commands.new.description",
  },
  {
    id: "clear",
    name: "clear",
    descriptionKey: "ai.composer.commands.clear.description",
  },
  {
    id: "compact",
    name: "compact",
    descriptionKey: "ai.composer.commands.compact.description",
  },
  {
    id: "model",
    name: "model",
    descriptionKey: "ai.composer.commands.model.description",
  },
  {
    id: "settings",
    name: "settings",
    descriptionKey: "ai.composer.commands.settings.description",
  },
  {
    id: "retry",
    name: "retry",
    descriptionKey: "ai.composer.commands.retry.description",
  },
];

const BUILT_IN_IDS = new Set<string>(BUILT_IN_COMMANDS.map((command) => command.id));

export function isBuiltInCommandId(value: string): value is BuiltInCommandId {
  return BUILT_IN_IDS.has(value);
}
