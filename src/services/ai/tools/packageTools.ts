import { useTabsStore } from "../../../stores/useTabsStore";
import { hasAppCommand, executeAppCommand } from "../../appCommandRegistry";
import {
  analyzeLatexPackages,
  applyPackageTextEdits,
  planAddPackage,
  planApplyBuilderConfiguration,
  planGeneratedBlock,
  planMovePackage,
  planRemovePackage,
  type PackageEditPlan,
} from "../../packageStudioService";
import type { AITool } from "../toolTypes";
import {
  buildLineDiff,
  failResult,
  normalizeFsPath,
  okResult,
  readTextIfExists,
  requestApproval,
  truncateText,
} from "../toolUtils";

interface EditableDocument {
  tabId?: string;
  path?: string;
  content: string;
}

async function getActiveDocument(): Promise<EditableDocument | null> {
  if (hasAppCommand("ai:get-active-document")) {
    const doc = await executeAppCommand<{
      tabId?: string;
      path?: string;
      content?: string;
      type?: string;
    }>("ai:get-active-document").catch(() => null);
    if (doc && typeof doc.content === "string") {
      return { tabId: doc.tabId, path: doc.path, content: doc.content };
    }
  }
  const state = useTabsStore.getState();
  const tab = state.tabs.find((candidate) => candidate.id === state.activeTabId);
  if (!tab || tab.type !== "editor") return null;
  return { tabId: tab.id, path: tab.id, content: tab.content ?? "" };
}

async function resolveDocument(args: {
  path?: string;
  source?: string;
}): Promise<EditableDocument | null> {
  if (typeof args.source === "string") {
    const active = await getActiveDocument();
    return {
      tabId: active?.tabId,
      path: args.path ? normalizeFsPath(args.path) : active?.path,
      content: args.source,
    };
  }
  const active = await getActiveDocument();
  if (!args.path) return active;
  const normalized = normalizeFsPath(args.path);
  if (active?.path && normalizeFsPath(active.path) === normalized) return active;
  const tabs = useTabsStore.getState();
  const tab = tabs.tabs.find(
    (candidate) =>
      candidate.type === "editor" &&
      normalizeFsPath(candidate.id) === normalized,
  );
  if (tab) {
    return { tabId: tab.id, path: tab.id, content: tab.content ?? "" };
  }
  const disk = await readTextIfExists(normalized);
  if (!disk.exists) return null;
  return { tabId: normalized, path: normalized, content: disk.content };
}

async function replaceDocumentContent(
  doc: EditableDocument,
  nextContent: string,
  expectedSource: string,
): Promise<boolean> {
  if (hasAppCommand("ai:replace-document-content")) {
    const result = await executeAppCommand<{ applied?: boolean }>(
      "ai:replace-document-content",
      {
        tabId: doc.tabId,
        path: doc.path,
        content: nextContent,
        expectedSource,
      },
    );
    return result?.applied !== false;
  }
  const tabs = useTabsStore.getState();
  const id = doc.tabId ?? doc.path;
  if (!id) return false;
  if (tabs.hasTab(id)) {
    tabs.updateTabContent(id, nextContent);
    tabs.markDirty(id, true);
    tabs.setActiveTab(id);
    return true;
  }
  tabs.openTab({
    id,
    title: id.split(/[/\\]/).pop() || id,
    type: "editor",
    content: nextContent,
    isDirty: true,
    language: "latex",
  });
  return true;
}

export const packageTools: AITool[] = [
  {
    name: "analyze_packages",
    description:
      "Analyze LaTeX package declarations, load order and diagnostics for the active document, a document path, or provided source.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Optional file path; defaults to active document" },
        source: { type: "string", description: "Optional LaTeX source; defaults to active document" },
      },
    },
    risk: "read",
    execute: async (args) => {
      const doc = await resolveDocument({
        path: typeof args?.path === "string" ? args.path : undefined,
        source: typeof args?.source === "string" ? args.source : undefined,
      });
      if (!doc) return failResult("No active editor document or readable path.");
      const analysis = await analyzeLatexPackages(doc.content, Date.now());
      return okResult(
        `Analyzed packages in ${doc.path ?? "active document"}.`,
        {
          path: doc.path,
          packages: analysis.packages,
          documentClass: analysis.documentClass,
          declarationCount: analysis.declarations.length,
          declarations: analysis.declarations,
          diagnostics: analysis.diagnostics,
        },
      );
    },
  },
  {
    name: "apply_package_change",
    description:
      "Plan and (after user approval) apply a Package Studio change to a LaTeX document: add/remove/move a package, insert a generated block, or apply a builder configuration. Uses Package Studio's Rust planner, shows a diff and writes edits to the editor tab.",
    parameters: {
      type: "object",
      properties: {
        mode: {
          type: "string",
          enum: ["add", "remove", "move", "generated_block", "apply_builder_configuration"],
        },
        path: { type: "string", description: "Optional file path; defaults to active document" },
        packageId: { type: "string" },
        options: { type: "array", items: { type: "string" } },
        updateExisting: { type: "boolean" },
        target: { type: "string", description: "For move: latePreamble | afterPackage | package id" },
        afterPackageId: { type: "string" },
        blockId: { type: "string" },
        code: { type: "string" },
        configuration: { type: "object", description: "BuilderConfigurationDraft for apply_builder_configuration" },
      },
      required: ["mode"],
    },
    risk: "mutate",
    execute: async (args) => {
      const doc = await resolveDocument({
        path: typeof args?.path === "string" ? args.path : undefined,
      });
      if (!doc) return failResult("No active editor document or readable path.");
      const source = doc.content;
      const revision = Date.now();
      const mode = String(args?.mode ?? "");
      let plan: PackageEditPlan;
      try {
        if (mode === "add") {
          if (!args?.packageId) return failResult("packageId is required for add.");
          plan = await planAddPackage({
            source,
            revision,
            packageId: String(args.packageId),
            options: Array.isArray(args.options)
              ? args.options.map((item: unknown) => String(item))
              : [],
            updateExisting: Boolean(args.updateExisting),
          });
        } else if (mode === "remove") {
          if (!args?.packageId) return failResult("packageId is required for remove.");
          plan = await planRemovePackage({
            source,
            revision,
            packageId: String(args.packageId),
          });
        } else if (mode === "move") {
          if (!args?.packageId || !args?.target) {
            return failResult("packageId and target are required for move.");
          }
          plan = await planMovePackage({
            source,
            revision,
            packageId: String(args.packageId),
            target: String(args.target),
            afterPackageId:
              typeof args.afterPackageId === "string" ? args.afterPackageId : null,
          });
        } else if (mode === "generated_block") {
          if (!args?.blockId || typeof args.code !== "string") {
            return failResult("blockId and code are required for generated_block.");
          }
          plan = await planGeneratedBlock({
            source,
            revision,
            blockId: String(args.blockId),
            code: args.code,
          });
        } else if (mode === "apply_builder_configuration") {
          if (!args?.configuration || typeof args.configuration !== "object") {
            return failResult("configuration object is required.");
          }
          plan = await planApplyBuilderConfiguration({
            ...(args.configuration as Record<string, unknown>),
            source,
            revision,
          } as any);
        } else {
          return failResult(`Unknown package change mode '${mode}'.`);
        }
      } catch (error) {
        return failResult("Package Studio planning failed.", error);
      }

      if (!plan.edits.length) {
        return okResult(plan.summary || plan.title || "No source edits were required.", {
          title: plan.title,
          summary: plan.summary,
          edits: 0,
          diagnostics: plan.diagnostics,
        });
      }

      const nextSource = applyPackageTextEdits(source, plan.edits);
      const approved = await requestApproval({
        tool: "apply_package_change",
        title: plan.title || "Approve Package Studio change",
        summary: `${plan.summary || mode} (${plan.edits.length} edit(s))`,
        details: [
          { label: "Target", value: doc.path ?? "active document" },
          { label: "Edits", value: String(plan.edits.length) },
          {
            label: "Diagnostics",
            value:
              plan.diagnostics.length > 0
                ? truncateText(
                    plan.diagnostics
                      .map(
                        (diagnostic) =>
                          `${diagnostic.severity}: ${diagnostic.message}`,
                      )
                      .join("\n"),
                    2000,
                  )
                : "(none)",
          },
        ],
        diff: {
          path: doc.path ?? "active document",
          before: source,
          after: nextSource,
        },
      });
      if (!approved) {
        return failResult("User rejected the Package Studio change.", undefined, true);
      }

      const current = await resolveDocument({ path: doc.path });
      if (!current || current.content !== source) {
        return failResult(
          "The document changed after the plan was created. Re-run the package change.",
        );
      }
      const applied = await replaceDocumentContent(
        doc,
        nextSource,
        source,
      );
      if (!applied) {
        return failResult("The target document could not be updated.");
      }
      return okResult(
        `Applied package plan '${plan.title || mode}' (${plan.edits.length} edit(s)).`,
        {
          path: doc.path,
          edits: plan.edits.length,
          diagnostics: plan.diagnostics,
          preview: truncateText(buildLineDiff(source, nextSource, 80), 6000),
        },
      );
    },
  },
];
