import {
  executeAppCommand,
  hasAppCommand,
} from "../../appCommandRegistry";
import type { AITool } from "../toolTypes";
import {
  failResult,
  okResult,
  requestApproval,
  truncateText,
} from "../toolUtils";

async function callAppAction<T = unknown>(
  action: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if (!hasAppCommand(action)) {
    throw new Error(`App action '${action}' is not available in this context.`);
  }
  return executeAppCommand<T>(action, args);
}

async function getStoicheiaSource(): Promise<string> {
  const result = await callAppAction<{ source?: string }>("stoicheia:get-source");
  return result?.source ?? "";
}

export const uiTools: AITool[] = [
  {
    name: "open_stoicheia",
    description:
      "Open the Stoicheia Graphics Studio inside Package Studio for the active LaTeX document.",
    parameters: { type: "object", properties: {} },
    risk: "navigate",
    execute: async () => {
      if (!hasAppCommand("ai:open-view")) {
        return failResult("Package Studio navigation is not available in this context.");
      }
      await executeAppCommand("ai:open-view", {
        view: "package-studio",
        builderId: "graphics-studio",
      });
      return okResult(
        "Opened Graphics Studio (Stoicheia). Use stoicheia_control to inspect or adjust it; the user must still apply/save changes.",
      );
    },
  },
  {
    name: "workspace_layout",
    description:
      "Inspect and control the editor/PDF/solution workspace layout: get, preset, toggle_pane, reveal_pane, maximize_pane, rotate, resize, swap, save, remove, apply_layout. Layout changes are view-only and immediate.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "get",
            "preset",
            "toggle_pane",
            "reveal_pane",
            "maximize_pane",
            "rotate",
            "resize",
            "swap",
            "save",
            "remove",
            "apply_layout",
          ],
        },
        preset: { type: "string", description: "Preset name from get, e.g. right/left/bottom/top/code/reading" },
        pane: { type: "string", description: "Pane id: source, pdf, solution, solutionPdf" },
        fallback: { type: "string", description: "Optional fallback pane for toggle_pane" },
        path: { type: "string", description: "Split path for resize (empty string for root)" },
        ratio: { type: "number", description: "Split ratio 0.1-0.9" },
        a: { type: "string", description: "First pane for swap" },
        b: { type: "string", description: "Second pane for swap" },
        name: { type: "string", description: "Saved layout name" },
        layout: { type: "object", description: "Layout object for apply_layout" },
      },
      required: ["action"],
    },
    risk: "navigate",
    execute: async (args) => {
      const action = String(args?.action ?? "");
      try {
        if (action === "get") {
          const state = await callAppAction("ai:workspace-get-state");
          return okResult("Workspace layout state loaded.", state);
        }
        if (action === "preset") {
          const result = await callAppAction("ai:workspace-apply-preset", {
            preset: String(args?.preset ?? ""),
          });
          return okResult(`Applied workspace preset '${args?.preset}'.`, result);
        }
        if (action === "toggle_pane") {
          const result = await callAppAction("ai:workspace-toggle-pane", {
            pane: String(args?.pane ?? ""),
            fallback: typeof args?.fallback === "string" ? args.fallback : undefined,
          });
          return okResult(`Toggled pane '${args?.pane}'.`, result);
        }
        if (action === "reveal_pane") {
          const result = await callAppAction("ai:workspace-reveal-pane", {
            pane: String(args?.pane ?? ""),
          });
          return okResult(`Revealed pane '${args?.pane}'.`, result);
        }
        if (action === "maximize_pane") {
          const result = await callAppAction("ai:workspace-maximize-pane", {
            pane: String(args?.pane ?? ""),
          });
          return okResult(`Toggled maximize for pane '${args?.pane}'.`, result);
        }
        if (action === "rotate") {
          const result = await callAppAction("ai:workspace-rotate-split");
          return okResult("Rotated workspace split.", result);
        }
        if (action === "resize") {
          const result = await callAppAction("ai:workspace-resize-split", {
            path: typeof args?.path === "string" ? args.path : "",
            ratio: Number(args?.ratio),
          });
          return okResult("Resized workspace split.", result);
        }
        if (action === "swap") {
          const result = await callAppAction("ai:workspace-swap-panes", {
            a: String(args?.a ?? ""),
            b: String(args?.b ?? ""),
          });
          return okResult("Swapped workspace panes.", result);
        }
        if (action === "save") {
          const result = await callAppAction("ai:workspace-save-layout", {
            name: String(args?.name ?? ""),
          });
          return okResult(`Saved workspace layout '${args?.name}'.`, result);
        }
        if (action === "remove") {
          const result = await callAppAction("ai:workspace-remove-layout", {
            name: String(args?.name ?? ""),
          });
          return okResult(`Removed saved layout '${args?.name}'.`, result);
        }
        if (action === "apply_layout") {
          const result = await callAppAction("ai:workspace-apply-layout", {
            layout: args?.layout,
          });
          return okResult("Applied workspace layout.", result);
        }
        return failResult(`Unknown workspace_layout action '${action}'.`);
      } catch (error) {
        return failResult(`workspace_layout failed: ${String(error)}`, error);
      }
    },
  },
  {
    name: "stoicheia_control",
    description:
      "Read and control the Stoicheia Graphics Studio inside Package Studio: get_state, get_source, set_tool, set_zoom, set_snap_to_grid, set_preview_mode, set_setting, fit_view, undo, redo, insert_command, set_source, apply, save, save_as, export_svg. Requires Stoicheia to be open (open_stoicheia). Data-changing actions (undo/redo/insert/set_source/apply/save/export) require approval.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "get_state",
            "get_source",
            "set_tool",
            "set_zoom",
            "set_snap_to_grid",
            "set_preview_mode",
            "set_setting",
            "fit_view",
            "undo",
            "redo",
            "insert_command",
            "set_source",
            "apply",
            "save",
            "save_as",
            "export_svg",
          ],
        },
        tool: { type: "string" },
        zoom: { type: "number" },
        enabled: { type: "boolean" },
        mode: { type: "string" },
        key: { type: "string" },
        value: {},
        command: { type: "string" },
        source: { type: "string" },
      },
      required: ["action"],
    },
    risk: "navigate",
    execute: async (args) => {
      const action = String(args?.action ?? "");
      if (!hasAppCommand("stoicheia:get-state")) {
        return failResult(
          "Stoicheia Graphics Studio is not open. Open a LaTeX document in an editor tab, then call open_stoicheia or open_package_studio with builderId graphics-studio.",
        );
      }
      try {
        if (action === "get_state") {
          return okResult(
            "Stoicheia state loaded.",
            await callAppAction("stoicheia:get-state"),
          );
        }
        if (action === "get_source") {
          const result = await callAppAction<{ source?: string }>("stoicheia:get-source");
          return okResult("Stoicheia source loaded.", {
            ...result,
            source: truncateText(result?.source ?? "", 30000),
          });
        }
        if (action === "set_tool") {
          return okResult(
            `Set Stoicheia tool to '${args?.tool}'.`,
            await callAppAction("stoicheia:set-tool", { tool: String(args?.tool ?? "") }),
          );
        }
        if (action === "set_zoom") {
          return okResult(
            `Set Stoicheia zoom to ${args?.zoom}.`,
            await callAppAction("stoicheia:set-zoom", { zoom: Number(args?.zoom) }),
          );
        }
        if (action === "set_snap_to_grid") {
          return okResult(
            `Set snap-to-grid to ${Boolean(args?.enabled)}.`,
            await callAppAction("stoicheia:set-snap-to-grid", {
              enabled: args?.enabled,
            }),
          );
        }
        if (action === "set_preview_mode") {
          return okResult(
            `Set preview mode to '${args?.mode}'.`,
            await callAppAction("stoicheia:set-preview-mode", { mode: args?.mode }),
          );
        }
        if (action === "set_setting") {
          return okResult(
            `Updated Stoicheia setting '${args?.key}'.`,
            await callAppAction("stoicheia:set-setting", {
              key: String(args?.key ?? ""),
              value: args?.value,
            }),
          );
        }
        if (action === "fit_view") {
          return okResult(
            "Fitted Stoicheia view to content.",
            await callAppAction("stoicheia:fit-view"),
          );
        }

        // Data-changing actions below require approval.
        const state =
          action === "insert_command" ||
          action === "set_source" ||
          action === "undo" ||
          action === "redo"
            ? ((await callAppAction("stoicheia:get-state")) as Record<string, unknown>)
            : null;
        if (action === "undo" || action === "redo") {
          const approved = await requestApproval({
            tool: "stoicheia_control",
            title: `Approve Stoicheia ${action}`,
            summary: `${action === "undo" ? "Undo" : "Redo"} the last change in the Stoicheia working source.`,
            details: [{ label: "Scribble", value: `canUndo=${state?.canUndo ?? "?"}` }],
          });
          if (!approved) return failResult("User rejected the Stoicheia change.", undefined, true);
          return okResult(
            `${action === "undo" ? "Undid" : "Redid"} Stoicheia change.`,
            await callAppAction(`stoicheia:${action}`),
          );
        }
        if (action === "insert_command") {
          const command = String(args?.command ?? "").trim();
          if (!command) return failResult("command is required.");
          const approved = await requestApproval({
            tool: "stoicheia_control",
            title: "Approve TikZ command insertion",
            summary: "Insert a command into the Stoicheia working source.",
            details: [
              { label: "Command", value: truncateText(command, 2000) },
              { label: "Source length", value: String(state?.sourceLength ?? "?") },
            ],
          });
          if (!approved) return failResult("User rejected the insertion.", undefined, true);
          return okResult(
            "Inserted TikZ command.",
            await callAppAction("stoicheia:insert-command", { command }),
          );
        }
        if (action === "set_source") {
          if (typeof args?.source !== "string") {
            return failResult("source string is required.");
          }
          const before = await getStoicheiaSource();
          const approved = await requestApproval({
            tool: "stoicheia_control",
            title: "Approve Stoicheia source change",
            summary: "Replace the Stoicheia working source.",
            details: [
              { label: "Characters", value: String(args.source.length) },
            ],
            diff: {
              path: "stoicheia working source",
              before,
              after: args.source,
            },
          });
          if (!approved) return failResult("User rejected the source change.", undefined, true);
          return okResult(
            "Updated Stoicheia source.",
            await callAppAction("stoicheia:set-source", {
              source: args.source,
            }),
          );
        }
        if (action === "apply") {
          const approved = await requestApproval({
            tool: "stoicheia_control",
            title: "Approve applying Stoicheia changes",
            summary: "Send the current Stoicheia drawing back to the host document review.",
          });
          if (!approved) return failResult("User rejected applying Stoicheia changes.", undefined, true);
          return okResult(
            "Requested Stoicheia apply to host document.",
            await callAppAction("stoicheia:apply", {
              source: typeof args?.source === "string" ? args.source : undefined,
            }),
          );
        }
        if (action === "save" || action === "save_as") {
          const approved = await requestApproval({
            tool: "stoicheia_control",
            title: `Approve Stoicheia ${action === "save" ? "save" : "save as"}`,
            summary: `${action === "save" ? "Save" : "Save as"} the current Stoicheia working document.`,
          });
          if (!approved) return failResult("User rejected saving.", undefined, true);
          return okResult(
            `Requested Stoicheia ${action}.`,
            await callAppAction(
              action === "save" ? "stoicheia:save" : "stoicheia:save-as",
            ),
          );
        }
        if (action === "export_svg") {
          const approved = await requestApproval({
            tool: "stoicheia_control",
            title: "Approve SVG export",
            summary: "Export the current Stoicheia drawing as SVG.",
          });
          if (!approved) return failResult("User rejected SVG export.", undefined, true);
          return okResult(
            "Requested Stoicheia SVG export.",
            await callAppAction("stoicheia:export-svg"),
          );
        }
        return failResult(`Unknown stoicheia_control action '${action}'.`);
      } catch (error) {
        return failResult(`stoicheia_control failed: ${String(error)}`, error);
      }
    },
  },
];
