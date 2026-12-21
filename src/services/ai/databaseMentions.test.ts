import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.hoisted(() => vi.fn());
const readTextFileMock = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({
  invoke: invokeMock,
}));
vi.mock("@tauri-apps/plugin-fs", () => ({
  readTextFile: readTextFileMock,
  exists: vi.fn(),
  mkdir: vi.fn(),
  writeTextFile: vi.fn(),
}));

import {
  buildModelContent,
  buildResourceAttachment,
  buildSkillAttachment,
  estimateAttachmentsTokens,
  filterDatabaseResources,
  invalidateDatabaseResourceIndex,
  loadDatabaseResources,
  readDatabaseResourceText,
  RESOURCE_ATTACHMENT_MAX_CHARS,
  RESOURCE_ATTACHMENTS_TOTAL_MAX_CHARS,
  searchDatabaseResourceContent,
} from "./databaseMentions";
import type { Resource } from "../../stores/databaseStore";
import { useDatabaseStore } from "../../stores/databaseStore";

const resources: Resource[] = [
  {
    id: "res-1",
    path: "/db/Documents/algebra-notes.tex",
    kind: "document",
    collection: "Documents",
    title: "Algebra Notes",
  },
  {
    id: "res-2",
    path: "/db/Bibliography/references.bib",
    kind: "bibliography",
    collection: "Bibliography",
    title: "References",
  },
  {
    id: "res-3",
    path: "/db/Tables/trig-table.tex",
    kind: "table",
    collection: "Tables",
    title: "Trigonometry Table",
  },
];

beforeEach(() => {
  invokeMock.mockReset();
  readTextFileMock.mockReset();
  invalidateDatabaseResourceIndex();
  useDatabaseStore.setState({
    collections: [{ name: "Documents", kind: "document", path: "/db/Documents" }],
  });
});

describe("filterDatabaseResources", () => {
  it("matches title, path and collection with title-first ordering", () => {
    expect(filterDatabaseResources(resources, "alg").map((item) => item.resourceId)).toEqual([
      "res-1",
    ]);
    expect(filterDatabaseResources(resources, "tables").map((item) => item.resourceId)).toEqual([
      "res-3",
    ]);
    expect(filterDatabaseResources(resources, "bib").map((item) => item.resourceId)).toEqual([
      "res-2",
    ]);
    expect(filterDatabaseResources(resources, "").map((item) => item.resourceId)).toEqual([
      "res-1",
      "res-2",
      "res-3",
    ]);
  });

  it("respects the limit", () => {
    expect(filterDatabaseResources(resources, "", 2)).toHaveLength(2);
  });
});

describe("loadDatabaseResources", () => {
  it("caches resources per collections and supports force refresh", async () => {
    invokeMock.mockResolvedValue(resources);
    const first = await loadDatabaseResources();
    const second = await loadDatabaseResources();
    expect(first).toBe(second);
    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith("get_resources_by_collections_cmd", {
      collections: ["Documents"],
    });

    await loadDatabaseResources(true);
    expect(invokeMock).toHaveBeenCalledTimes(2);

    invalidateDatabaseResourceIndex();
    await loadDatabaseResources();
    expect(invokeMock).toHaveBeenCalledTimes(3);
  });
});

describe("searchDatabaseResourceContent", () => {
  it("maps and deduplicates content matches", async () => {
    invokeMock.mockResolvedValue({
      matches: [
        {
          resource_id: "res-1",
          file_path: "/db/Documents/algebra-notes.tex",
          file_name: "algebra-notes.tex",
          line_number: 4,
          line_content: "blackboard bold",
        },
        {
          resource_id: "res-1",
          file_path: "/db/Documents/algebra-notes.tex",
          file_name: "algebra-notes.tex",
          line_number: 9,
          line_content: "duplicate",
        },
      ],
    });
    const matches = await searchDatabaseResourceContent("bold");
    expect(matches).toEqual([
      {
        resourceId: "res-1",
        title: "algebra-notes.tex",
        path: "/db/Documents/algebra-notes.tex",
        collection: "",
        kind: "",
        snippet: "L4: blackboard bold",
      },
    ]);
    expect(await searchDatabaseResourceContent("b")).toEqual([]);
  });
});

describe("attachment builders", () => {
  it("truncates resource content per file and by remaining budget", () => {
    const long = "x".repeat(RESOURCE_ATTACHMENT_MAX_CHARS + 50);
    const attachment = buildResourceAttachment(
      {
        resourceId: "res-1",
        title: "Algebra Notes",
        path: "/db/Documents/algebra-notes.tex",
        collection: "Documents",
        kind: "document",
      },
      long,
      0,
    );
    expect(attachment.content).toHaveLength(RESOURCE_ATTACHMENT_MAX_CHARS);
    expect(attachment.truncated).toBe(true);
    expect(attachment.totalChars).toBe(long.length);

    const remainingBudget = buildResourceAttachment(
      {
        resourceId: "res-1",
        title: "Algebra Notes",
        path: "/db/Documents/algebra-notes.tex",
        collection: "Documents",
        kind: "document",
      },
      "abcdefghij",
      RESOURCE_ATTACHMENTS_TOTAL_MAX_CHARS - 4,
    );
    expect(remainingBudget.content).toBe("abcd");
    expect(remainingBudget.truncated).toBe(true);

    expect(() =>
      buildResourceAttachment(
        {
          resourceId: "res-1",
          title: "Algebra Notes",
          path: "/db/Documents/algebra-notes.tex",
          collection: "Documents",
          kind: "document",
        },
        "abc",
        RESOURCE_ATTACHMENTS_TOTAL_MAX_CHARS,
      ),
    ).toThrow("budget");
  });

  it("truncates skill bodies and enforces the skill budget", () => {
    const attachment = buildSkillAttachment(
      {
        id: "skill",
        name: "Skill",
        description: "Desc",
        body: "a".repeat(13_000),
        source: "project",
        path: "/p/.agents/skills/skill/SKILL.md",
      },
      0,
    );
    expect(attachment.body).toHaveLength(12_000);
    expect(attachment.truncated).toBe(true);
    expect(() =>
      buildSkillAttachment(
        {
          id: "skill",
          name: "Skill",
          description: "Desc",
          body: "abc",
          source: "project",
          path: "/p/.agents/skills/skill/SKILL.md",
        },
        24_000,
      ),
    ).toThrow("skill-budget");
  });

  it("rejects binary resources", async () => {
    readTextFileMock.mockResolvedValue("abc\u0000def");
    await expect(
      readDatabaseResourceText("/db/Documents/file.tex"),
    ).rejects.toThrow("binary");
  });
});

describe("buildModelContent", () => {
  it("returns plain content when no attachments exist", () => {
    expect(buildModelContent({ content: "Hello" })).toBe("Hello");
  });

  it("places skills before database files and keeps the user text last", () => {
    const content = buildModelContent({
      content: "Answer this",
      attachments: [
        {
          kind: "resource",
          resourceId: "res-1",
          title: 'Notes "<v1>"',
          path: "/db/Documents/a.tex",
          collection: "Documents",
          resourceKind: "document",
          content: "file body",
          truncated: true,
          totalChars: 500,
        },
        {
          kind: "skill",
          id: "table-builder",
          name: "Table builder",
          body: "skill body",
          source: "project",
          path: "/p/.agents/skills/table-builder/SKILL.md",
        },
      ],
    });
    expect(content).toContain("[Loaded skills]");
    expect(content).toContain('<skill name="Table builder" id="table-builder">');
    expect(content).toContain("[Attached database files]");
    expect(content).toContain('title="Notes &quot;&lt;v1&gt;&quot;"');
    expect(content).toContain('truncated="true"');
    expect(content.indexOf("[Loaded skills]")).toBeLessThan(
      content.indexOf("[Attached database files]"),
    );
    expect(content.endsWith("\n\nAnswer this")).toBe(true);
    const tokens = estimateAttachmentsTokens([
      {
        kind: "skill",
        id: "table-builder",
        name: "Table builder",
        body: "skill body",
        source: "project",
      },
    ]);
    expect(tokens).toBeGreaterThan(0);
  });
});
