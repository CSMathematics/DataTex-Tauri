import { useAIStore, Message } from "../stores/aiStore";
import { buildRuntimeProviderConfig } from "./providerService";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { notifications } from "@mantine/notifications";

export interface AIProvider {
  id: string;
  name: string;
  chat(messages: Message[]): Promise<string>;
  explainError(log: string): Promise<string>;
  getEmbedding(text: string): Promise<number[]>;
  getModels?(): Promise<string[]>;
}

export const aiProxy = {
  // Deprecated client-side chat, now effectively a wrapper for backend agent
  async chat(
    history: Message[],
    onStream: (chunk: string) => void,
  ): Promise<string> {
    const store = useAIStore.getState();
    const config = buildRuntimeProviderConfig(store.provider);

    let fullResponse = "";
    const listeners: (() => void)[] = [];
    let cleanupDone = false;

    const teardown = () => {
      if (cleanupDone) return;
      cleanupDone = true;
      listeners.forEach((unlisten) => unlisten());
    };

    return new Promise(async (resolve, reject) => {
      try {
        // Setup Listeners
        listeners.push(
          await listen("agent-response", (event: any) => {
            fullResponse += event.payload;
            onStream(event.payload);
          }),
        );

        listeners.push(
          await listen("agent-finished", () => {
            teardown();
            resolve(fullResponse);
          }),
        );

        listeners.push(
          await listen("agent-error", (event: any) => {
            console.error("[Event] agent-error:", event.payload);
            teardown();
            notifications.show({
              title: "Agent Error",
              message: event.payload,
              color: "red",
            });
            reject(new Error(event.payload));
          }),
        );

        listeners.push(
          await listen("agent-proposal", async (event: any) => {
            // ... existing proposal logic ...
            const { path, new_content } = event.payload;

            // 1. Read existing file content
            let old_content = "";
            import("@tauri-apps/plugin-fs").then(async (fs) => {
              try {
                old_content = await fs.readTextFile(path);
              } catch (e) {
                old_content = ""; // New file?
              }

              const { useTabsStore } = await import("../stores/useTabsStore");
              useTabsStore.getState().openTab({
                id: `diff-${path}`, // Unique ID for diff
                title: `Diff: ${path.split("/").pop()}`,
                type: "diff-view",
                diffData: {
                  original: old_content,
                  modified: new_content,
                  originalPath: path,
                },
              });

              notifications.show({
                title: "Review Changes",
                message: "Agent proposed edits. Review in the new Diff tab.",
                color: "blue",
              });
            });
          }),
        );

        // Map frontend messages to backend AgentMessage format
        const chatHistory = history.map((msg) => ({
          role: msg.role,
          content: msg.content,
          tool_calls: null,
          tool_call_id: null,
        }));

        // Start Agent
        await invoke("start_agent_cmd", {
          chatHistory: chatHistory,
          config: config,
        });
      } catch (e: any) {
        console.error("[AIProxy] Invoke failed:", e);
        teardown();
        reject(e);
      }
    });
  },

  async getEmbedding(_text: string): Promise<number[]> {
    return [];
  },
};

// Compatibility Shim for legacy components
export const currentProvider = {
  getModels: async (): Promise<string[]> => {
    const providerId = useAIStore.getState().provider;
    try {
      const { listProviderModels } = await import("./providerService");
      return await listProviderModels(providerId);
    } catch {
      const { getProviderDefinition } = await import("./aiProviders");
      return getProviderDefinition(providerId)?.suggestedModels ?? [];
    }
  },
  chat: async (messages: Message[]): Promise<string> => {
    return await aiProxy.chat(messages, (_chunk) => {});
  },
};
