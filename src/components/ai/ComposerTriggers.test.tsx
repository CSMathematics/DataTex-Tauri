import React, { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import i18n from "../../i18n";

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

import { ChatComposer } from "./ChatComposer";
import { MessageItem } from "./MessageItem";
import { SkillsCommandsSettings } from "./settings/SkillsCommandsSettings";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useProjectStore } from "../../stores/projectStore";
import { resetAIAssetsStoreForTests } from "../../stores/aiAssetsStore";
import type { SkillDefinition } from "../../services/ai/aiAssets";
import type { BuiltInCommandId } from "../../services/ai/builtInCommands";
import type {
  DatabaseSuggestion,
  DraftAttachment,
} from "../../services/ai/databaseMentions";

const resources = [
  {
    id: "res-1",
    path: "/db/Documents/algebra-notes.tex",
    kind: "document",
    collection: "Documents",
    title: "Algebra Notes",
  },
  {
    id: "res-2",
    path: "/db/Tables/trig-table.tex",
    kind: "table",
    collection: "Tables",
    title: "Trigonometry Table",
  },
];

const assetFiles = [
  {
    path: "/project/.agents/skills/table-builder/SKILL.md",
    scope: "project",
    sourceRoot: "/project",
    kind: "skill",
    raw: "---\ndescription: Build LaTeX tables\n---\nBuild tables carefully.",
  },
  {
    path: "/project/.agents/commands/explain.md",
    scope: "project",
    sourceRoot: "/project",
    kind: "command",
    raw: "---\ndescription: Explain a concept\nargument-hint: '[concept]'\n---\nExplain $ARGUMENTS clearly.",
  },
  {
    path: "/project/.agents/commands/summarize.md",
    scope: "project",
    sourceRoot: "/project",
    kind: "command",
    raw: "---\ndescription: Summarize text\n---\nSummarize the following text.",
  },
];

function renderWithProviders(ui: React.ReactElement) {
  return render(<MantineProvider env="test">{ui}</MantineProvider>);
}

interface HarnessProps {
  initialInput?: string;
  onSend?: () => void;
  onSelectResource?: (suggestion: DatabaseSuggestion) => void;
  onAttachSkill?: (skill: SkillDefinition) => void;
  onRunBuiltInCommand?: (id: BuiltInCommandId) => void;
  onRemoveAttachment?: (key: string) => void;
  pendingAttachments?: DraftAttachment[];
}

const ComposerHarness: React.FC<HarnessProps> = ({
  initialInput = "",
  onSend = () => {},
  ...props
}) => {
  const [value, setValue] = useState(initialInput);
  return (
    <ChatComposer
      input={value}
      onInputChange={setValue}
      onSend={onSend}
      loading={false}
      modelValue="mock:"
      modelOptions={[]}
      onModelChange={() => {}}
      onSelectResource={props.onSelectResource}
      onAttachSkill={props.onAttachSkill}
      onRunBuiltInCommand={props.onRunBuiltInCommand}
      onRemoveAttachment={props.onRemoveAttachment}
      pendingAttachments={props.pendingAttachments}
    />
  );
};

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  invokeMock.mockReset();
  readTextFileMock.mockReset();
  invokeMock.mockImplementation((command: string) => {
    if (command === "get_resources_by_collections_cmd") {
      return Promise.resolve(resources);
    }
    if (command === "search_database_files") {
      return Promise.resolve({ matches: [] });
    }
    if (command === "list_ai_asset_files_cmd") {
      return Promise.resolve({
        files: assetFiles,
        globalRoot: "/home/user/.config/datatex",
        projectRoots: ["/project"],
      });
    }
    return Promise.resolve(null);
  });
  readTextFileMock.mockResolvedValue("\\documentclass{article}");
  resetAIAssetsStoreForTests();
  useDatabaseStore.setState({
    collections: [
      { name: "Documents", kind: "document", path: "/db/Documents" },
      { name: "Tables", kind: "table", path: "/db/Tables" },
    ],
  });
  useProjectStore.setState({
    rootPath: "/project",
    projectRoots: ["/project"],
    projectData: [],
    loadingFiles: false,
  });
});

afterEach(() => {
  cleanup();
  resetAIAssetsStoreForTests();
});

describe("ChatComposer @ mentions", () => {
  it("filters database files, supports keyboard navigation and selects a resource", async () => {
    const onSelectResource = vi.fn();
    renderWithProviders(
      <ComposerHarness initialInput="@" onSelectResource={onSelectResource} />,
    );

    expect(await screen.findByText("Algebra Notes")).toBeInTheDocument();
    expect(screen.getByText("Trigonometry Table")).toBeInTheDocument();
    const textarea = screen.getByPlaceholderText(/ask anything/i);
    fireEvent.keyDown(textarea, { key: "ArrowDown" });
    fireEvent.keyDown(textarea, { key: "Enter" });

    await waitFor(() =>
      expect(onSelectResource).toHaveBeenCalledWith(
        expect.objectContaining({ resourceId: "res-2" }),
      ),
    );
    expect(textarea).toHaveValue("");
  });

  it("closes the mention popup after whitespace", async () => {
    renderWithProviders(<ComposerHarness initialInput="@alg " />);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});

describe("ChatComposer / commands and skills", () => {
  it("inserts argument text for prompt commands with $ARGUMENTS", async () => {
    const onSend = vi.fn();
    renderWithProviders(
      <ComposerHarness initialInput="/exp" onSend={onSend} />,
    );
    expect(await screen.findByText("/explain")).toBeInTheDocument();
    const textarea = screen.getByPlaceholderText(/ask anything/i);
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() => expect(textarea).toHaveValue("/explain "));
    expect(onSend).not.toHaveBeenCalled();
  });

  it("expands prompt commands without arguments into the composer", async () => {
    renderWithProviders(<ComposerHarness initialInput="/summ" />);
    expect(await screen.findByText("/summarize")).toBeInTheDocument();
    const textarea = screen.getByPlaceholderText(/ask anything/i);
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() =>
      expect(textarea).toHaveValue("Summarize the following text."),
    );
  });

  it("runs built-in commands immediately", async () => {
    const onRunBuiltInCommand = vi.fn();
    const onSend = vi.fn();
    renderWithProviders(
      <ComposerHarness
        initialInput="/cle"
        onRunBuiltInCommand={onRunBuiltInCommand}
        onSend={onSend}
      />,
    );
    expect(await screen.findByText("/clear")).toBeInTheDocument();
    const textarea = screen.getByPlaceholderText(/ask anything/i);
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() =>
      expect(onRunBuiltInCommand).toHaveBeenCalledWith("clear"),
    );
    expect(textarea).toHaveValue("");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("attaches skills as chips and clears the trigger", async () => {
    const onAttachSkill = vi.fn();
    renderWithProviders(
      <ComposerHarness initialInput="/table" onAttachSkill={onAttachSkill} />,
    );
    expect(await screen.findByText("Build LaTeX tables")).toBeInTheDocument();
    const textarea = screen.getByPlaceholderText(/ask anything/i);
    fireEvent.keyDown(textarea, { key: "Enter" });
    await waitFor(() =>
      expect(onAttachSkill).toHaveBeenCalledWith(
        expect.objectContaining({ id: "table-builder" }),
      ),
    );
    expect(textarea).toHaveValue("");
  });

  it("closes the slash menu with Escape and sends on the next Enter", async () => {
    const onSend = vi.fn();
    renderWithProviders(
      <ComposerHarness initialInput="/" onSend={onSend} />,
    );
    await screen.findByRole("listbox");
    const textarea = screen.getByPlaceholderText(/ask anything/i);
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});

describe("SkillsCommandsSettings", () => {
  it("lists discovered skills, custom commands and built-in commands", async () => {
    renderWithProviders(<SkillsCommandsSettings />);
    expect(await screen.findByText("/explain")).toBeInTheDocument();
    expect(screen.getByText("/summarize")).toBeInTheDocument();
    expect(screen.getByText("Build LaTeX tables")).toBeInTheDocument();
    expect(screen.getByText("/clear")).toBeInTheDocument();
    expect(
      screen.getByText("/home/user/.config/datatex"),
    ).toBeInTheDocument();
  });
});

describe("Alignment chips and message attachments", () => {
  it("renders pending attachment chips and removes them", () => {
    const onRemoveAttachment = vi.fn();
    const pendingAttachments: DraftAttachment[] = [
      {
        key: "resource:res-1",
        kind: "resource",
        status: "ready",
        label: "Algebra Notes",
        meta: "Documents · /db/Documents/algebra-notes.tex",
        attachment: {
          kind: "resource",
          resourceId: "res-1",
          title: "Algebra Notes",
          path: "/db/Documents/algebra-notes.tex",
          collection: "Documents",
          resourceKind: "document",
          content: "body",
        },
      },
      {
        key: "skill:table-builder",
        kind: "skill",
        status: "ready",
        label: "Table builder",
        attachment: {
          kind: "skill",
          id: "table-builder",
          name: "Table builder",
          body: "Build tables.",
          source: "project",
        },
      },
    ];
    renderWithProviders(
      <ComposerHarness
        pendingAttachments={pendingAttachments}
        onRemoveAttachment={onRemoveAttachment}
      />,
    );
    expect(screen.getByText("Algebra Notes")).toBeInTheDocument();
    expect(screen.getByText("Table builder")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Remove Algebra Notes" }),
    );
    expect(onRemoveAttachment).toHaveBeenCalledWith("resource:res-1");
  });

  it("shows attachment chips on sent user messages", () => {
    renderWithProviders(
      <MessageItem
        index={0}
        message={{
          role: "user",
          content: "Check this",
          attachments: [
            {
              kind: "resource",
              resourceId: "res-1",
              title: "Algebra Notes",
              path: "/db/Documents/algebra-notes.tex",
              collection: "Documents",
              resourceKind: "document",
              content: "body",
            },
            {
              kind: "skill",
              id: "table-builder",
              name: "Table builder",
              body: "Build tables.",
              source: "project",
            },
          ],
        }}
      />,
    );
    expect(screen.getByText("Check this")).toBeInTheDocument();
    expect(screen.getByText("Algebra Notes")).toBeInTheDocument();
    expect(screen.getByText("/table-builder")).toBeInTheDocument();
  });
});
