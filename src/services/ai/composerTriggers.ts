import type { PromptCommandDefinition, SkillDefinition } from "./aiAssets";
import { expandPromptCommand } from "./aiAssets";
import {
  isBuiltInCommandId,
  type BuiltInCommandId,
} from "./builtInCommands";

export type ComposerTrigger =
  | { type: "mention"; query: string; start: number; end: number }
  | { type: "slash"; query: string; start: number; end: number };

/**
 * Detects an active @mention or /slash token at the caret.
 * Mentions can start at the beginning or after whitespace and end at the next
 * whitespace. Slash commands only trigger while editing at the end of the
 * draft, starting with a leading "/".
 */
export function findComposerTrigger(
  input: string,
  caret: number,
): ComposerTrigger | null {
  const safeCaret = Math.max(0, Math.min(caret, input.length));
  const before = input.slice(0, safeCaret);

  const mention = /(^|\s)@([^\s@]*)$/.exec(before);
  if (mention) {
    const query = mention[2];
    const start = before.length - query.length - 1;
    return { type: "mention", query, start, end: safeCaret };
  }

  if (safeCaret === input.length) {
    const slash = /^\s*\/([^\s/]*)$/.exec(before);
    if (slash) {
      const start = before.indexOf("/");
      return { type: "slash", query: slash[1], start, end: safeCaret };
    }
  }

  return null;
}

export function replaceTriggerRange(
  input: string,
  trigger: { start: number; end: number },
  replacement: string,
): { text: string; caret: number } {
  const text =
    input.slice(0, trigger.start) + replacement + input.slice(trigger.end);
  return { text, caret: trigger.start + replacement.length };
}

export interface ParsedSlashInput {
  name: string;
  args: string;
}

export function parseSlashInput(input: string): ParsedSlashInput | null {
  const match = /^\s*\/([^\s/]+)(?:\s+([\s\S]*))?$/.exec(input);
  if (!match) return null;
  return {
    name: match[1],
    args: (match[2] ?? "").trim(),
  };
}

export type SlashInputResolution =
  | { type: "builtin"; id: BuiltInCommandId }
  | { type: "command"; text: string }
  | { type: "skill"; skill: SkillDefinition; text: string }
  | { type: "plain"; text: string };

export function resolveSlashInput(
  input: string,
  catalog: {
    skills: SkillDefinition[];
    commands: PromptCommandDefinition[];
  },
): SlashInputResolution {
  const parsed = parseSlashInput(input);
  if (!parsed) return { type: "plain", text: input };
  const name = parsed.name.toLowerCase();
  if (isBuiltInCommandId(name)) {
    return { type: "builtin", id: name };
  }
  const command = catalog.commands.find((candidate) => candidate.id === name);
  if (command) {
    return { type: "command", text: expandPromptCommand(command, parsed.args) };
  }
  const skill = catalog.skills.find((candidate) => candidate.id === name);
  if (skill) {
    return { type: "skill", skill, text: parsed.args };
  }
  return { type: "plain", text: input };
}
