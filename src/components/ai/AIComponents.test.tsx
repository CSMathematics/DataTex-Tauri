import React from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import i18n from "../../i18n";
import { createDefaultProviderConfigs, useAIStore } from "../../stores/aiStore";
import { resolveModelInfo } from "../../services/modelCatalog";
import { WorkLog } from "./WorkLog";
import { MessageItem } from "./MessageItem";
import { ChatComposer } from "./ChatComposer";
import { ConversationList } from "./ConversationList";
import { AgentEditor } from "./AgentEditor";
import { AISidebar } from "./AISidebar";
import { ConversationSummary } from "./ConversationSummary";

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <MantineProvider env="test">{ui}</MantineProvider>,
  );
}

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

afterEach(() => {
  cleanup();
  useAIStore.setState({
    conversations: [],
    activeConversationId: null,
    agents: [],
    provider: "mock",
    providerConfigs: createDefaultProviderConfigs(),
    keyStatus: {},
    sessionKeys: {},
    keychainAvailable: null,
    legacySecrets: null,
    generation: { effort: "auto", showReasoning: true },
    modelOverrides: {},
    usageDaily: {},
    compaction: { enabled: true, thresholdPercent: 80, keepRecentMessages: 6 },
    providerModels: {},
    recentModels: [],
    favoriteModels: [],
  });
});

describe("WorkLog", () => {
  it("expands and collapses entries", () => {
    renderWithProviders(
      <WorkLog
        entries={[
          { kind: "thought", text: "Thinking about the layout" },
          { kind: "observation", text: "Read 3 files" },
        ]}
      />,
    );

    const toggle = screen.getByRole("button", { name: /work log/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Thinking about the layout")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Thinking about the layout")).toBeInTheDocument();
    expect(screen.getByText("Read 3 files")).toBeInTheDocument();
  });

  it("renders nothing for empty entries", () => {
    renderWithProviders(<WorkLog entries={[]} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("MessageItem", () => {
  it("renders error callout with retry action", () => {
    const onRetry = vi.fn();
    renderWithProviders(
      <MessageItem
        message={{ role: "assistant", content: "Network failed", isError: true }}
        index={2}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Network failed");
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders markdown code block with insert callback and delete action", () => {
    const onInsertCode = vi.fn();
    const onDelete = vi.fn();
    renderWithProviders(
      <MessageItem
        message={{
          role: "assistant",
          content: "```latex\n\\frac{1}{2}\n```",
          model: "gpt-4o",
        }}
        index={4}
        onInsertCode={onInsertCode}
        onDelete={onDelete}
      />,
    );

    expect(screen.getByText("LATEX")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /insert/i }));
    expect(onInsertCode).toHaveBeenCalledWith("\\frac{1}{2}");

    fireEvent.click(screen.getByRole("button", { name: /delete message/i }));
    expect(onDelete).toHaveBeenCalledWith(4);
  });
});

describe("ChatComposer", () => {
  const baseProps = {
    input: "Hello",
    onInputChange: vi.fn(),
    onSend: vi.fn(),
    loading: false,
    modelValue: "gpt-4o",
    modelOptions: [
      { group: "OpenAI", items: [{ value: "gpt-4o", label: "GPT-4o" }] },
    ],
    onModelChange: vi.fn(),
  };

  it("sends on Enter but inserts newline on Shift+Enter", () => {
    const onSend = vi.fn();
    renderWithProviders(<ChatComposer {...baseProps} onSend={onSend} />);

    const textarea = screen.getByPlaceholderText(/ask anything/i);
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();

    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("shows context meter and generation controls when provided", async () => {
    const modelInfo = resolveModelInfo("openai", "gpt-4o");
    renderWithProviders(
      <ChatComposer
        {...baseProps}
        contextUsage={{
          usedTokens: 12000,
          limitTokens: 128000,
          reservedTokens: 4096,
          remainingTokens: 111904,
          percent: 9.375,
          estimated: true,
          overLimit: false,
        }}
        generation={{ effort: "auto", showReasoning: true }}
        modelInfo={modelInfo}
        onGenerationChange={vi.fn()}
      />,
    );

    const contextButton = screen.getByRole("button", {
      name: /context window/i,
    });
    expect(contextButton).toHaveTextContent("12.0k / 128k");

    fireEvent.click(
      screen.getByRole("button", { name: /model and controls/i }),
    );
    fireEvent.click(
      await screen.findByRole("tab", { name: /effort & thinking/i }),
    );
    expect(await screen.findByText(/^effort$/i)).toBeInTheDocument();
    expect(screen.getByText(/show thinking in the work log/i)).toBeInTheDocument();
  });

  it("shows model-specific effort levels and allows selecting them", async () => {
    const onGenerationChange = vi.fn();
    const modelInfo = resolveModelInfo("openai", "gpt-5.2");
    renderWithProviders(
      <ChatComposer
        {...baseProps}
        modelValue="openai:gpt-5.2"
        generation={{ effort: "auto", showReasoning: true }}
        modelInfo={modelInfo}
        onGenerationChange={onGenerationChange}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /model and controls/i }),
    );
    fireEvent.click(
      await screen.findByRole("tab", { name: /effort & thinking/i }),
    );

    expect(
      screen.getByRole("radiogroup", { name: /^effort$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("radio", { name: /extra high/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("radio", { name: /minimal/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /extra high/i }));
    expect(onGenerationChange).toHaveBeenCalledWith({ effort: "xhigh" });
  });

  it("shows the effective clamped effort level for the selected model", async () => {
    const modelInfo = resolveModelInfo("openai", "gpt-5");
    renderWithProviders(
      <ChatComposer
        {...baseProps}
        modelValue="openai:gpt-5"
        generation={{ effort: "off", showReasoning: true }}
        modelInfo={modelInfo}
        onGenerationChange={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /model and controls/i }),
    );
    fireEvent.click(
      await screen.findByRole("tab", { name: /effort & thinking/i }),
    );

    expect(screen.getByRole("radio", { name: /auto/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(
      screen.queryByRole("radio", { name: /^off$/i }),
    ).not.toBeInTheDocument();
  });

  it("lets the user enable reasoning for unknown models from the effort tab", async () => {
    useAIStore.setState({
      provider: "custom",
      providerConfigs: {
        ...createDefaultProviderConfigs(),
        custom: { model: "my-model" },
      },
    });
    const modelInfo = resolveModelInfo("custom", "my-model");
    renderWithProviders(
      <ChatComposer
        {...baseProps}
        modelValue="custom:my-model"
        generation={{ effort: "auto", showReasoning: true }}
        modelInfo={modelInfo}
        onGenerationChange={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /model and controls/i }),
    );
    fireEvent.click(
      await screen.findByRole("tab", { name: /effort & thinking/i }),
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: /enable reasoning for this model/i,
      }),
    );
    expect(
      useAIStore.getState().modelOverrides["custom::my-model"],
    ).toMatchObject({ supportsReasoning: true });
  });

  it("lists connected provider models with context badges and favorites", async () => {
    const onModelChange = vi.fn();
    useAIStore.setState({
      provider: "openrouter",
      providerConfigs: {
        ...createDefaultProviderConfigs(),
        openrouter: { model: "deepseek/deepseek-v4.1-flash-1017" },
      },
      keyStatus: { openrouter: true },
      providerModels: {
        openrouter: {
          fetchedAt: Date.now(),
          models: [
            {
              id: "deepseek/deepseek-v4.1-flash-1017",
              name: "DeepSeek: DeepSeek V4.1 Flash 1017",
              contextWindow: 1_048_576,
              supportsReasoning: true,
            },
            {
              id: "nvidia/nemotron-3-ultra-550b-a55b:free",
              name: "NVIDIA: Nemotron 3 Ultra (free)",
              contextWindow: 1_000_000,
            },
          ],
        },
      },
    });
    renderWithProviders(
      <ChatComposer
        {...baseProps}
        modelValue="openrouter:deepseek/deepseek-v4.1-flash-1017"
        onModelChange={onModelChange}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: /model and controls/i }),
    );
    expect(
      screen.getByPlaceholderText(/search models/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /models/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    const deepseekRow = await screen.findByRole("button", {
      name: /deepseek v4\.1 flash 1017, 1M/i,
    });
    expect(deepseekRow).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /add deepseek v4\.1 flash 1017 to favorites/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /nemotron 3 ultra \(free\), 1M/i,
      }),
    );
    expect(onModelChange).toHaveBeenCalledWith(
      "openrouter:nvidia/nemotron-3-ultra-550b-a55b:free",
    );
  });

  it("exposes a manual summarize action in the context popover", () => {
    const onCompact = vi.fn();
    renderWithProviders(
      <ChatComposer
        {...baseProps}
        contextUsage={{
          usedTokens: 90000,
          limitTokens: 128000,
          reservedTokens: 4096,
          remainingTokens: 33904,
          percent: 70.3,
          estimated: false,
          overLimit: false,
        }}
        onCompact={onCompact}
        canCompact
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /context window/i }));
    const summarize = screen.getByRole("button", {
      name: /summarize conversation/i,
    });
    fireEvent.click(summarize);
    expect(onCompact).toHaveBeenCalledTimes(1);
  });

  it("disables send when input is empty or loading", () => {
    const { rerender } = renderWithProviders(
      <ChatComposer {...baseProps} input="   " />,
    );
    expect(screen.getByRole("button", { name: /^send/i })).toBeDisabled();

    rerender(
      <MantineProvider env="test">
        <ChatComposer {...baseProps} loading />
      </MantineProvider>,
    );
    expect(screen.getByRole("button", { name: /^send/i })).toBeDisabled();
  });

  it("shows the effort level chip and opens/closes the effort tab", () => {
    const modelInfo = resolveModelInfo("openai", "gpt-5.2");
    renderWithProviders(
      <ChatComposer
        {...baseProps}
        modelValue="openai:gpt-5.2"
        generation={{ effort: "high", showReasoning: true }}
        modelInfo={modelInfo}
        onGenerationChange={vi.fn()}
      />,
    );

    const effortChip = screen.getByRole("button", { name: /effort: high/i });
    expect(effortChip).toHaveTextContent("High");

    fireEvent.click(effortChip);
    expect(
      screen.getByRole("tab", { name: /effort & thinking/i }),
    ).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("radio", { name: /^high$/i })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    fireEvent.click(effortChip);
    expect(
      screen.queryByRole("tab", { name: /effort & thinking/i }),
    ).not.toBeInTheDocument();
  });

  it("closes the model picker when the model button is clicked again", () => {
    renderWithProviders(<ChatComposer {...baseProps} />);
    const modelButton = screen.getByRole("button", {
      name: /model and controls/i,
    });

    fireEvent.mouseDown(modelButton);
    fireEvent.mouseUp(modelButton);
    fireEvent.click(modelButton);
    expect(screen.getByPlaceholderText(/search models/i)).toBeInTheDocument();

    fireEvent.mouseDown(modelButton);
    fireEvent.mouseUp(modelButton);
    fireEvent.click(modelButton);
    expect(
      screen.queryByPlaceholderText(/search models/i),
    ).not.toBeInTheDocument();
  });

  it("expands and collapses provider groups in the model picker", () => {
    useAIStore.setState({
      provider: "openai",
      providerConfigs: {
        ...createDefaultProviderConfigs(),
        openai: { model: "gpt-4o" },
        groq: { model: "llama-3.3-70b-versatile" },
      },
      keyStatus: { openai: true, groq: true },
      providerModels: {
        openai: {
          fetchedAt: Date.now(),
          models: [
            { id: "gpt-4o", name: "GPT-4o" },
            { id: "gpt-4.1", name: "GPT-4.1" },
          ],
        },
        groq: {
          fetchedAt: Date.now(),
          models: [{ id: "llama-3.3-70b-versatile", name: "Llama 3.3 70B" }],
        },
      },
    });
    renderWithProviders(
      <ChatComposer {...baseProps} modelValue="openai:gpt-4o" />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: /model and controls/i }),
    );

    expect(screen.getByText("GPT-4.1")).toBeInTheDocument();
    expect(screen.getByText("Llama 3.3 70B")).toBeInTheDocument();

    const openAiToggle = screen.getByRole("button", { name: /^OpenAI/ });
    expect(openAiToggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(openAiToggle);
    expect(openAiToggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("GPT-4.1")).not.toBeInTheDocument();
    expect(screen.getByText("Llama 3.3 70B")).toBeInTheDocument();

    fireEvent.click(openAiToggle);
    expect(openAiToggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("GPT-4.1")).toBeInTheDocument();
  });
});

describe("ConversationList", () => {
  const now = Date.now();
  const seed = () => {
    useAIStore.setState({
      conversations: [
        {
          id: "c1",
          title: "Algebra notes",
          messages: [{ role: "user", content: "hi" }],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "c2",
          title: "Geometry figures",
          messages: [],
          createdAt: now - 86400000 * 2,
          updatedAt: now - 86400000 * 2,
        },
      ],
      activeConversationId: "c1",
    });
  };

  it("filters conversations by search query", () => {
    seed();
    renderWithProviders(<ConversationList />);

    expect(screen.getByText("Algebra notes")).toBeInTheDocument();
    expect(screen.getByText("Geometry figures")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/search conversations/i), {
      target: { value: "geo" },
    });
    expect(screen.queryByText("Algebra notes")).not.toBeInTheDocument();
    expect(screen.getByText("Geometry figures")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/search conversations/i), {
      target: { value: "zzz" },
    });
    expect(screen.getByText(/no matching conversations/i)).toBeInTheDocument();
  });

  it("renames a conversation inline", async () => {
    seed();
    renderWithProviders(<ConversationList />);

    const renameButtons = screen.getAllByRole("button", {
      name: /rename conversation/i,
    });
    fireEvent.click(renameButtons[0]);

    const input = await screen.findByRole("textbox", {
      name: /rename conversation/i,
    });
    fireEvent.change(input, { target: { value: "Calculus notes" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => {
      expect(useAIStore.getState().conversations[0].title).toBe("Calculus notes");
    });
    expect(screen.getByText("Calculus notes")).toBeInTheDocument();
  });

  it("asks for confirmation before deleting", async () => {
    seed();
    renderWithProviders(<ConversationList />);

    fireEvent.click(
      screen.getAllByRole("button", { name: /delete conversation/i })[0],
    );
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Algebra notes");
    expect(useAIStore.getState().conversations).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: /^delete$/i }));
    await waitFor(() => {
      expect(useAIStore.getState().conversations).toHaveLength(1);
    });
    expect(screen.queryByText("Algebra notes")).not.toBeInTheDocument();
  });
});

describe("AgentEditor", () => {
  it("validates required name before saving", async () => {
    const onClose = vi.fn();
    renderWithProviders(<AgentEditor opened onClose={onClose} />);

    const saveButton = screen.getByRole("button", { name: /save agent/i });
    expect(saveButton).toBeDisabled();

    const nameInput = screen.getByPlaceholderText(/e\.g\., geometry expert/i);
    fireEvent.change(nameInput, { target: { value: "   " } });
    fireEvent.blur(nameInput);
    expect(await screen.findByText(/name is required/i)).toBeInTheDocument();
    expect(saveButton).toBeDisabled();

    fireEvent.change(nameInput, { target: { value: "Proofreader" } });
    fireEvent.click(saveButton);

    expect(onClose).toHaveBeenCalled();
    const agents = useAIStore.getState().agents;
    expect(agents).toHaveLength(1);
    expect(agents[0].name).toBe("Proofreader");
  });
});

describe("ConversationSummary", () => {
  it("expands a compacted conversation summary", () => {
    const summary =
      "The user is preparing a LaTeX table with tabularx and needs fixed column widths and a caption.";
    renderWithProviders(
      <ConversationSummary summary={summary} coveredMessages={4} />,
    );

    const toggle = screen.getByRole("button", {
      name: /summary of earlier conversation/i,
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText(/4 messages compacted/i)).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(summary)).toBeInTheDocument();
  });
});

describe("AISidebar settings", () => {
  it("opens the settings menu and browses provider details", async () => {
    renderWithProviders(
      <AISidebar onInsertCode={vi.fn()} onClose={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /ai settings/i }));

    expect(
      screen.getByPlaceholderText(/search settings and providers/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^providers/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^agents/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^privacy & data/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^providers/i }));
    expect(
      screen.getByPlaceholderText(/search providers/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Anthropic" }));

    expect(await screen.findByLabelText(/^api key$/i)).toBeInTheDocument();
    expect(screen.getAllByText(/no key/i).length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/^model$/i)).toHaveValue(
      "claude-sonnet-4-20250514",
    );
  });

  it("creates a new conversation from the header", async () => {
    renderWithProviders(
      <AISidebar onInsertCode={vi.fn()} onClose={vi.fn()} />,
    );

    await waitFor(() =>
      expect(useAIStore.getState().conversations.length).toBeGreaterThanOrEqual(1),
    );
    const beforeCount = useAIStore.getState().conversations.length;
    const beforeActive = useAIStore.getState().activeConversationId;

    const newChatButtons = screen.getAllByRole("button", {
      name: /new chat/i,
    });
    fireEvent.click(newChatButtons[0]);

    await waitFor(() =>
      expect(useAIStore.getState().conversations.length).toBe(beforeCount + 1),
    );
    expect(useAIStore.getState().activeConversationId).not.toBe(beforeActive);
    expect(
      useAIStore.getState().conversations.find(
        (conversation) =>
          conversation.id === useAIStore.getState().activeConversationId,
      )?.messages,
    ).toEqual([]);
  });

  it("opens model behavior and usage statistics from the settings menu", async () => {
    renderWithProviders(
      <AISidebar onInsertCode={vi.fn()} onClose={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /ai settings/i }));
    fireEvent.click(
      screen.getByRole("button", { name: /^model & behavior/i }),
    );
    expect(
      await screen.findByText(/generation defaults/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/context & auto-compaction/i)).toBeInTheDocument();
    expect(screen.getByText(/model metadata override/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^back$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^usage & stats/i }));
    expect(await screen.findByText(/usage statistics/i)).toBeInTheDocument();
    expect(screen.getByText(/account & balance/i)).toBeInTheDocument();
  });

  it("validates and saves a custom OpenAI-compatible provider", async () => {
    renderWithProviders(
      <AISidebar onInsertCode={vi.fn()} onClose={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /ai settings/i }));
    fireEvent.change(
      screen.getByPlaceholderText(/search settings and providers/i),
      { target: { value: "custom" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: /custom provider: any openai-compatible/i }),
    );

    fireEvent.click(screen.getByRole("button", { name: /save & activate/i }));
    expect(
      await screen.findByText(/enter a provider name/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/enter a base url/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/provider name/i), {
      target: { value: "Local gateway" },
    });
    fireEvent.change(screen.getByLabelText(/base url/i), {
      target: { value: "http://localhost:1234/v1/" },
    });
    fireEvent.change(screen.getByLabelText(/^model$/i), {
      target: { value: "qwen2.5-coder" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save & activate/i }));

    expect(
      await screen.findByText(/provider saved and activated/i),
    ).toBeInTheDocument();
    expect(useAIStore.getState().provider).toBe("custom");
    expect(useAIStore.getState().providerConfigs.custom).toEqual({
      model: "qwen2.5-coder",
      baseUrl: "http://localhost:1234/v1",
      customName: "Local gateway",
    });
  });

  it("finds a provider from settings search and saves it in session fallback", async () => {
    renderWithProviders(
      <AISidebar onInsertCode={vi.fn()} onClose={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /ai settings/i }));
    fireEvent.change(
      screen.getByPlaceholderText(/search settings and providers/i),
      { target: { value: "anthropic" } },
    );

    fireEvent.click(screen.getByRole("button", { name: /anthropic: claude models/i }));
    const keyInput = await screen.findByLabelText(/^api key$/i);
    fireEvent.change(keyInput, { target: { value: "sk-ant-test" } });
    fireEvent.click(screen.getByRole("button", { name: /save & activate/i }));

    expect(
      await screen.findByText(/os keychain is unavailable/i),
    ).toBeInTheDocument();
    expect(useAIStore.getState().provider).toBe("anthropic");
    expect(useAIStore.getState().sessionKeys.anthropic).toBe("sk-ant-test");
    expect(useAIStore.getState().keyStatus.anthropic).toBe(true);
    expect(useAIStore.getState().providerConfigs.anthropic.model).toBe(
      "claude-sonnet-4-20250514",
    );
    expect((await screen.findAllByText(/3 models loaded/i)).length).toBeGreaterThan(0);
  });
});
