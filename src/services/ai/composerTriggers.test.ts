import { describe, expect, it } from "vitest";
import type { PromptCommandDefinition, SkillDefinition } from "./aiAssets";
import {
  findComposerTrigger,
  parseSlashInput,
  replaceTriggerRange,
  resolveSlashInput,
} from "./composerTriggers";

const skill: SkillDefinition = {
  id: "table-builder",
  name: "Table builder",
  description: "Builds tables",
  body: "Build a LaTeX table.",
  source: "project",
  path: "/project/.agents/skills/table-builder/SKILL.md",
};

const command: PromptCommandDefinition = {
  id: "explain",
  name: "explain",
  description: "Explain something",
  argumentHint: "[concept]",
  template: "Explain $ARGUMENTS in detail.",
  source: "project",
  path: "/project/.agents/commands/explain.md",
};

describe("findComposerTrigger", () => {
  it("detects @ mentions at the start and after whitespace", () => {
    expect(findComposerTrigger("@", 1)).toEqual({
      type: "mention",
      query: "",
      start: 0,
      end: 1,
    });
    expect(findComposerTrigger("check @alg", 10)).toEqual({
      type: "mention",
      query: "alg",
      start: 6,
      end: 10,
    });
  });

  it("does not treat emails as mentions and closes after whitespace", () => {
    expect(findComposerTrigger("user@example.com", 16)).toBeNull();
    expect(findComposerTrigger("@alg ", 5)).toBeNull();
  });

  it("detects slash triggers only at the start of the draft", () => {
    expect(findComposerTrigger("/exp", 4)).toEqual({
      type: "slash",
      query: "exp",
      start: 0,
      end: 4,
    });
    expect(findComposerTrigger("  /exp", 6)).toEqual({
      type: "slash",
      query: "exp",
      start: 2,
      end: 6,
    });
    expect(findComposerTrigger("hello /exp", 10)).toBeNull();
    expect(findComposerTrigger("/explain something", 18)).toBeNull();
    expect(findComposerTrigger("/exp", 2)).toBeNull();
  });
});

describe("replaceTriggerRange", () => {
  it("replaces only the trigger token", () => {
    expect(
      replaceTriggerRange("check @alg now", { start: 6, end: 10 }, ""),
    ).toEqual({ text: "check  now", caret: 6 });
    expect(
      replaceTriggerRange("/exp", { start: 0, end: 4 }, "/explain "),
    ).toEqual({ text: "/explain ", caret: 9 });
  });
});

describe("slash input parsing and resolution", () => {
  const catalog = { skills: [skill], commands: [command] };

  it("parses the command name and arguments", () => {
    expect(parseSlashInput("/explain integrals")).toEqual({
      name: "explain",
      args: "integrals",
    });
    expect(parseSlashInput("  /new")).toEqual({ name: "new", args: "" });
    expect(parseSlashInput("no slash")).toBeNull();
  });

  it("resolves built-in commands", () => {
    expect(resolveSlashInput("/clear", catalog)).toEqual({
      type: "builtin",
      id: "clear",
    });
    expect(resolveSlashInput("/model extra", catalog)).toEqual({
      type: "builtin",
      id: "model",
    });
  });

  it("expands custom commands with $ARGUMENTS", () => {
    expect(resolveSlashInput("/explain integrals", catalog)).toEqual({
      type: "command",
      text: "Explain integrals in detail.",
    });
  });

  it("resolves skills with trailing message text", () => {
    expect(resolveSlashInput("/table-builder make a grid", catalog)).toEqual({
      type: "skill",
      skill,
      text: "make a grid",
    });
    expect(resolveSlashInput("/table-builder", catalog)).toEqual({
      type: "skill",
      skill,
      text: "",
    });
  });

  it("returns unknown slash commands as plain text", () => {
    expect(resolveSlashInput("/unknown args", catalog)).toEqual({
      type: "plain",
      text: "/unknown args",
    });
  });
});
