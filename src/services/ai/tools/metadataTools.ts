import { invoke } from "@tauri-apps/api/core";
import { useDatabaseStore, type Resource } from "../../../stores/databaseStore";
import { useTagStore } from "../../../stores/tagStore";
import type { AITool } from "../toolTypes";
import { resolveResourceByIdOrPath } from "./contextTools";
import {
  failResult,
  okResult,
  refreshDatabaseState,
  requestApproval,
  safeInvoke,
  truncateText,
} from "../toolUtils";

const TYPED_KINDS = new Set([
  "file",
  "document",
  "table",
  "figure",
  "command",
  "package",
  "preamble",
  "class",
]);

async function loadResourceForId(id: string): Promise<Resource | null> {
  return resolveResourceByIdOrPath({ resourceId: id });
}

export const metadataTools: AITool[] = [
  {
    name: "get_resource_metadata",
    description:
      "Read a resource's typed metadata (or legacy JSON metadata for unsupported kinds) along with the resource record.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        path: { type: "string" },
      },
    },
    risk: "read",
    execute: async (args) => {
      const resource = await resolveResourceByIdOrPath(args ?? {});
      if (!resource) return failResult("Resource not found.");
      let typedMetadata: unknown = null;
      let typedError: string | undefined;
      if (TYPED_KINDS.has(resource.kind)) {
        try {
          typedMetadata = await invoke("load_typed_metadata_cmd", {
            resourceId: resource.id,
            resourceType: resource.kind,
          });
        } catch (error) {
          typedError = String(error);
        }
      }
      return okResult(`Loaded metadata for ${resource.title || resource.path}.`, {
        resource: {
          id: resource.id,
          path: resource.path,
          title: resource.title,
          kind: resource.kind,
          collection: resource.collection,
        },
        typedMetadata,
        legacyMetadata: resource.metadata ?? null,
        typedError,
      });
    },
  },
  {
    name: "update_resource_metadata",
    description:
      "Update a resource's metadata. Uses typed metadata tables for typed resource kinds and falls back to legacy JSON metadata otherwise. Requires approval.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        metadata: { type: "object", description: "Complete metadata object to store" },
      },
      required: ["resourceId", "metadata"],
    },
    risk: "mutate",
    execute: async (args) => {
      const resource = await loadResourceForId(String(args?.resourceId ?? ""));
      if (!resource) return failResult("Resource not found.");
      const metadata =
        args?.metadata && typeof args.metadata === "object" ? args.metadata : null;
      if (!metadata) return failResult("metadata object is required.");
      const usesTyped = TYPED_KINDS.has(resource.kind);
      const approved = await requestApproval({
        tool: "update_resource_metadata",
        title: "Approve metadata update",
        summary: `Update metadata for '${resource.title || resource.path}' (${resource.kind}).`,
        details: [
          { label: "Resource", value: `${resource.title ?? resource.path} [${resource.id}]` },
          { label: "Storage", value: usesTyped ? "typed metadata" : "legacy JSON metadata" },
          {
            label: "Previous metadata",
            value: truncateText(JSON.stringify(resource.metadata ?? {}, null, 2), 2500),
          },
          {
            label: "New metadata",
            value: truncateText(JSON.stringify(metadata, null, 2), 3500),
          },
        ],
      });
      if (!approved) return failResult("User rejected the metadata update.", undefined, true);
      if (usesTyped) {
        await safeInvoke("save_typed_metadata_cmd", {
          resourceId: resource.id,
          resourceType: resource.kind,
          metadata,
        });
      } else {
        await safeInvoke("update_cell_cmd", {
          tableName: "resources",
          id: resource.id,
          column: "metadata",
          value: JSON.stringify(metadata),
        });
      }
      useDatabaseStore.getState().setResourceMetadataLocal(resource.id, metadata);
      await refreshDatabaseState();
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("datatex:resource-updated", {
            detail: { resourceId: resource.id, metadata },
          }),
        );
      }
      return okResult(`Updated metadata for ${resource.title || resource.path}.`, {
        resourceId: resource.id,
        storage: usesTyped ? "typed" : "legacy",
      });
    },
  },
  {
    name: "set_resource_tags",
    description:
      "Replace a resource's tags with the given tag names (unknown tags are created by the backend). Requires approval.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["resourceId", "tags"],
    },
    risk: "mutate",
    execute: async (args) => {
      const resource = await loadResourceForId(String(args?.resourceId ?? ""));
      if (!resource) return failResult("Resource not found.");
      const tags = Array.isArray(args?.tags)
        ? args.tags.map((tag: unknown) => String(tag).trim()).filter(Boolean)
        : [];
      const approved = await requestApproval({
        tool: "set_resource_tags",
        title: "Approve tag update",
        summary: `Set tags for '${resource.title || resource.path}'.`,
        details: [
          { label: "Resource", value: `${resource.title ?? resource.path} [${resource.id}]` },
          { label: "Tags", value: tags.length ? tags.join(", ") : "(none)" },
        ],
      });
      if (!approved) return failResult("User rejected the tag update.", undefined, true);
      await safeInvoke("set_resource_tags_by_names_cmd", {
        resourceId: resource.id,
        names: tags,
      });
      await useTagStore.getState().refresh();
      await refreshDatabaseState();
      return okResult(`Updated tags for ${resource.title || resource.path}.`, {
        resourceId: resource.id,
        tags,
      });
    },
  },
  {
    name: "assign_resource_preamble",
    description:
      "Assign a preamble resource (or 'auto'/null to clear) to a LaTeX resource. Requires approval.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        preambleId: { type: ["string", "null"], description: "Preamble resource id, 'auto', or null to clear" },
      },
      required: ["resourceId"],
    },
    risk: "mutate",
    execute: async (args) => {
      const resource = await loadResourceForId(String(args?.resourceId ?? ""));
      if (!resource) return failResult("Resource not found.");
      const preambleId =
        typeof args?.preambleId === "string" ? args.preambleId : null;
      const approved = await requestApproval({
        tool: "assign_resource_preamble",
        title: "Approve preamble assignment",
        summary:
          preambleId && preambleId !== "auto"
            ? `Assign preamble '${preambleId}' to '${resource.title || resource.path}'.`
            : `Clear/auto preamble assignment for '${resource.title || resource.path}'.`,
        details: [
          { label: "Resource", value: `${resource.title ?? resource.path} [${resource.id}]` },
          { label: "Preamble", value: preambleId ?? "(clear)" },
        ],
      });
      if (!approved) return failResult("User rejected the preamble assignment.", undefined, true);
      const snapshot = await safeInvoke("assign_file_preamble_cmd", {
        resourceId: resource.id,
        preambleId,
      });
      await refreshDatabaseState();
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("datatex:preamble-assigned", {
            detail: { resourceId: resource.id, preambleId },
          }),
        );
      }
      return okResult(`Updated preamble assignment for ${resource.title || resource.path}.`, {
        resourceId: resource.id,
        preambleId,
        metadata: snapshot,
      });
    },
  },
];
