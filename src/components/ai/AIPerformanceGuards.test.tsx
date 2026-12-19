import React, { Profiler } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import i18n from "../../i18n";
import { createDefaultProviderConfigs, useAIStore } from "../../stores/aiStore";
import { ChatPanel } from "./ChatPanel";
import { ConversationList } from "./ConversationList";

const markdownRenders = vi.hoisted(() => ({ count: 0 }));

if (typeof Element !== "undefined" && !Element.prototype.scrollTo) {
  Element.prototype.scrollTo = function scrollTo() {} as typeof Element.prototype.scrollTo;
}

vi.mock("react-markdown", async () => {
  const ReactModule = await import("react");
  return {
    default: (props: { children?: React.ReactNode }) => {
      markdownRenders.count += 1;
      return ReactModule.createElement(
        "div",
        { "data-markdown": "true" },
        props.children,
      );
    },
  };
});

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

function seedOpenAIConversation() {
  const messages = Array.from({ length: 6 }, (_, index) => ({
    role: (index % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    content: `Message number ${index}`,
    createdAt: 1_700_000_000_000 + index * 1000,
    ...(index % 2 === 1
      ? {
          model: "gpt-4o",
          providerId: "openai",
          modelId: "gpt-4o",
        }
      : {}),
  }));
  useAIStore.setState({
    provider: "openai",
    providerConfigs: {
      ...createDefaultProviderConfigs(),
      openai: { model: "gpt-4o" },
    },
    keyStatus: { openai: true },
    conversations: [
      {
        id: "active",
        title: "Guard conversation",
        messages,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_000_000_000,
      },
    ],
    activeConversationId: "active",
  });
}

describe("AI component render guards", () => {
  it("typing in the chat composer does not reprocess markdown history", () => {
    seedOpenAIConversation();
    let commits = 0;
    render(
      <MantineProvider env="test">
        <Profiler id="chat" onRender={() => (commits += 1)}>
          <ChatPanel onInsertCode={vi.fn()} />
        </Profiler>
      </MantineProvider>,
    );

    expect(markdownRenders.count).toBe(3);
    markdownRenders.count = 0;
    commits = 0;

    const textarea = screen.getByPlaceholderText(/ask anything/i);
    for (let i = 0; i < 5; i += 1) {
      fireEvent.change(textarea, {
        target: { value: "hello".slice(0, i + 1) },
      });
    }

    expect(commits).toBeGreaterThan(0);
    expect(markdownRenders.count).toBe(0);
  });

  it("unrelated store updates do not re-render the chat panel", () => {
    seedOpenAIConversation();
    let commits = 0;
    render(
      <MantineProvider env="test">
        <Profiler id="chat" onRender={() => (commits += 1)}>
          <ChatPanel onInsertCode={vi.fn()} />
        </Profiler>
      </MantineProvider>,
    );
    commits = 0;

    for (let i = 0; i < 3; i += 1) {
      act(() => {
        useAIStore.setState({
          usageDaily: {
            "2026-12-18::openai::gpt-4o": {
              requests: i,
              promptTokens: 1,
              completionTokens: 1,
              reasoningTokens: 0,
              cachedTokens: 0,
              totalTokens: 2,
              costUsd: 0,
              totalLatencyMs: 1,
            },
          },
        });
      });
    }

    expect(commits).toBe(0);
  });

  it("virtualizes conversation rows while searching and clearing", () => {
    const now = Date.now();
    useAIStore.setState({
      conversations: Array.from({ length: 300 }, (_, i) => ({
        id: `c${i}`,
        title: `Conversation number ${i} about topic ${i % 17}`,
        messages: [],
        createdAt: now - i * 60_000,
        updatedAt: now - i * 60_000,
      })),
      activeConversationId: "c0",
    });

    render(
      <MantineProvider env="test">
        <ConversationList />
      </MantineProvider>,
    );

    expect(screen.getAllByRole("listitem").length).toBeLessThan(25);
    expect(
      screen.getByText("Conversation number 0 about topic 0"),
    ).toBeInTheDocument();

    const input = screen.getByLabelText(/search conversations/i);
    fireEvent.change(input, { target: { value: "topic 3" } });
    expect(screen.getAllByRole("listitem").length).toBeLessThan(25);
    expect(
      screen.getByText("Conversation number 3 about topic 3"),
    ).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "" } });
    expect(screen.getAllByRole("listitem").length).toBeLessThan(25);
    expect(
      screen.getByText("Conversation number 0 about topic 0"),
    ).toBeInTheDocument();
  });
});
