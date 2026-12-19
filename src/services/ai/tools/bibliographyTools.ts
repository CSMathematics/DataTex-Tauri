import { useBibliographyWorkspaceStore } from "../../../stores/bibliographyWorkspaceStore";
import type { AITool } from "../toolTypes";
import { resolveResourceByIdOrPath } from "./contextTools";
import {
  failResult,
  okResult,
  requestApproval,
  safeInvoke,
  truncateText,
} from "../toolUtils";

function bibliographyRefresh() {
  useBibliographyWorkspaceStore.getState().requestRefresh();
}

async function resolveResourceId(id?: string): Promise<string> {
  if (!id) throw new Error("resourceId is required.");
  const resource = await resolveResourceByIdOrPath({ resourceId: id });
  if (!resource) throw new Error("Resource not found.");
  return resource.id;
}

export const bibliographyTools: AITool[] = [
  {
    name: "list_bibliography_sources",
    description: "List all bibliography sources (parsed .bib resources) in the database.",
    parameters: { type: "object", properties: {} },
    risk: "read",
    execute: async () => {
      const sources = await safeInvoke("list_all_bibliography_sources_cmd");
      return okResult("Loaded bibliography sources.", sources);
    },
  },
  {
    name: "list_linked_bibliography_sources",
    description: "List bibliography sources linked to a resource.",
    parameters: {
      type: "object",
      properties: { resourceId: { type: "string" } },
      required: ["resourceId"],
    },
    risk: "read",
    execute: async (args) => {
      const resourceId = await resolveResourceId(String(args?.resourceId ?? ""));
      const sources = await safeInvoke("list_linked_bibliography_sources_cmd", {
        resourceId,
      });
      return okResult("Loaded linked bibliography sources.", sources);
    },
  },
  {
    name: "detect_bibliography_declarations",
    description: "Detect bibliography declarations (e.g. \\bibliography / \\addbibresource) in a resource.",
    parameters: {
      type: "object",
      properties: { resourceId: { type: "string" } },
      required: ["resourceId"],
    },
    risk: "read",
    execute: async (args) => {
      const resourceId = await resolveResourceId(String(args?.resourceId ?? ""));
      const declarations = await safeInvoke(
        "detect_bibliography_declarations_cmd",
        { resourceId },
      );
      return okResult("Detected bibliography declarations.", declarations);
    },
  },
  {
    name: "scan_resource_citations",
    description:
      "Scan a resource's citations and report resolved, missing and ambiguous citation keys against linked bibliography sources.",
    parameters: {
      type: "object",
      properties: { resourceId: { type: "string" } },
      required: ["resourceId"],
    },
    risk: "read",
    execute: async (args) => {
      const resourceId = await resolveResourceId(String(args?.resourceId ?? ""));
      const scan = await safeInvoke("scan_resource_citations_cmd", { resourceId });
      return okResult("Citation scan completed.", scan);
    },
  },
  {
    name: "resolve_citation_keys",
    description:
      "Resolve citation keys (optionally scoped to a resource) against bibliography entries and report resolved/missing/ambiguous results.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        citationKeys: { type: "array", items: { type: "string" } },
      },
      required: ["citationKeys"],
    },
    risk: "read",
    execute: async (args) => {
      const keys = Array.isArray(args?.citationKeys)
        ? args.citationKeys.map((key: unknown) => String(key))
        : [];
      const result = await safeInvoke("resolve_citation_keys_cmd", {
        resourceId: args?.resourceId ? String(args.resourceId) : null,
        citationKeys: keys,
      });
      return okResult("Resolved citation keys.", result);
    },
  },
  {
    name: "list_bibliography_entries",
    description: "List bibliography entries for a bibliography resource or search all bibliographies.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string", description: "Optional bibliography resource id" },
        query: { type: "string", description: "Search query" },
        limit: { type: "integer" },
      },
    },
    risk: "read",
    execute: async (args) => {
      if (args?.resourceId && !args?.query) {
        const resourceId = await resolveResourceId(String(args.resourceId));
        const entries = await safeInvoke(
          "list_bibliography_entries_for_resource_cmd",
          { resourceId },
        );
        return okResult("Loaded bibliography entries.", entries);
      }
      const entries = await safeInvoke("search_bibliography_entries_cmd", {
        resourceId: args?.resourceId ? String(args.resourceId) : null,
        query: String(args?.query ?? ""),
        limit: Math.min(Math.max(Number(args?.limit) || 50, 1), 200),
      });
      return okResult("Searched bibliography entries.", entries);
    },
  },
  {
    name: "lookup_bibliography_doi",
    description:
      "Look up bibliographic metadata for a DOI using a provider such as crossref. Read-only network lookup.",
    parameters: {
      type: "object",
      properties: {
        doi: { type: "string" },
        provider: { type: "string" },
      },
      required: ["doi"],
    },
    risk: "read",
    execute: async (args) => {
      const result = await safeInvoke("lookup_bibliography_doi_cmd", {
        request: {
          doi: String(args?.doi ?? "").trim(),
          provider: typeof args?.provider === "string" ? args.provider : null,
        },
      });
      return okResult("DOI lookup completed.", result);
    },
  },
  {
    name: "auto_link_bibliography_sources",
    description:
      "Automatically link declared bibliography sources for a resource. Requires approval.",
    parameters: {
      type: "object",
      properties: { resourceId: { type: "string" } },
      required: ["resourceId"],
    },
    risk: "mutate",
    execute: async (args) => {
      const resourceId = await resolveResourceId(String(args?.resourceId ?? ""));
      const approved = await requestApproval({
        tool: "auto_link_bibliography_sources",
        title: "Approve bibliography auto-link",
        summary: "Link bibliography sources declared in the resource to it.",
        details: [{ label: "Resource id", value: resourceId }],
      });
      if (!approved) return failResult("User rejected auto-linking.", undefined, true);
      const result = await safeInvoke(
        "auto_link_declared_bibliography_sources_cmd",
        { resourceId },
      );
      bibliographyRefresh();
      return okResult("Auto-linked declared bibliography sources.", result);
    },
  },
  {
    name: "link_bibliography_source",
    description: "Link a bibliography source resource to a target resource. Requires approval.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        sourceId: { type: "string" },
      },
      required: ["resourceId", "sourceId"],
    },
    risk: "mutate",
    execute: async (args) => {
      const resourceId = await resolveResourceId(String(args?.resourceId ?? ""));
      const sourceId = await resolveResourceId(String(args?.sourceId ?? ""));
      const approved = await requestApproval({
        tool: "link_bibliography_source",
        title: "Approve bibliography link",
        summary: "Link a bibliography source to the resource.",
        details: [
          { label: "Resource id", value: resourceId },
          { label: "Source id", value: sourceId },
        ],
      });
      if (!approved) return failResult("User rejected linking the source.", undefined, true);
      await safeInvoke("link_bibliography_source_cmd", { resourceId, sourceId });
      bibliographyRefresh();
      return okResult("Linked bibliography source.", { resourceId, sourceId });
    },
  },
  {
    name: "unlink_bibliography_source",
    description: "Unlink a bibliography source from a resource. Requires approval.",
    parameters: {
      type: "object",
      properties: {
        resourceId: { type: "string" },
        sourceId: { type: "string" },
      },
      required: ["resourceId", "sourceId"],
    },
    risk: "mutate",
    execute: async (args) => {
      const resourceId = await resolveResourceId(String(args?.resourceId ?? ""));
      const sourceId = await resolveResourceId(String(args?.sourceId ?? ""));
      const approved = await requestApproval({
        tool: "unlink_bibliography_source",
        title: "Approve bibliography unlink",
        summary: "Unlink a bibliography source from the resource.",
        details: [
          { label: "Resource id", value: resourceId },
          { label: "Source id", value: sourceId },
        ],
      });
      if (!approved) return failResult("User rejected unlinking.", undefined, true);
      await safeInvoke("unlink_bibliography_source_cmd", { resourceId, sourceId });
      bibliographyRefresh();
      return okResult("Unlinked bibliography source.", { resourceId, sourceId });
    },
  },
  {
    name: "import_bibliography_doi",
    description: "Import a bibliography entry by DOI into the workspace bibliography. Requires approval.",
    parameters: {
      type: "object",
      properties: {
        doi: { type: "string" },
        provider: { type: "string" },
      },
      required: ["doi"],
    },
    risk: "mutate",
    execute: async (args) => {
      const doi = String(args?.doi ?? "").trim();
      if (!doi) return failResult("DOI is required.");
      const approved = await requestApproval({
        tool: "import_bibliography_doi",
        title: "Approve DOI bibliography import",
        summary: `Import bibliography entry for DOI ${doi}.`,
        details: [
          { label: "DOI", value: doi },
          { label: "Provider", value: String(args?.provider ?? "(default)") },
        ],
      });
      if (!approved) return failResult("User rejected the DOI import.", undefined, true);
      const result = await safeInvoke("import_bibliography_doi_cmd", {
        request: {
          doi,
          provider: typeof args?.provider === "string" ? args.provider : null,
        },
      });
      bibliographyRefresh();
      return okResult("Imported bibliography entry by DOI.", result);
    },
  },
  {
    name: "import_bibliography_content",
    description:
      "Import bibliography entries from RIS, CSL JSON, EndNote, NBIB or BibTeX content. Requires approval.",
    parameters: {
      type: "object",
      properties: {
        content: { type: "string" },
        format: { type: "string" },
        sourceLabel: { type: "string" },
      },
      required: ["content"],
    },
    risk: "mutate",
    execute: async (args) => {
      const content = String(args?.content ?? "");
      if (!content.trim()) return failResult("Content is required.");
      const approved = await requestApproval({
        tool: "import_bibliography_content",
        title: "Approve bibliography content import",
        summary: `Import bibliography content${args?.sourceLabel ? ` (${args.sourceLabel})` : ""}.`,
        details: [
          { label: "Format", value: String(args?.format ?? "auto") },
          { label: "Characters", value: String(content.length) },
          { label: "Preview", value: truncateText(content, 2000) },
        ],
      });
      if (!approved) return failResult("User rejected the import.", undefined, true);
      const result = await safeInvoke("import_bibliography_content_cmd", {
        request: {
          content,
          format: typeof args?.format === "string" ? args.format : null,
          sourceLabel:
            typeof args?.sourceLabel === "string" ? args.sourceLabel : null,
        },
      });
      bibliographyRefresh();
      return okResult("Imported bibliography content.", result);
    },
  },
  {
    name: "update_bibliography_entry",
    description: "Update fields, type, citation key or raw BibTeX of a bibliography entry. Requires approval.",
    parameters: {
      type: "object",
      properties: {
        entryId: { type: "string" },
        entryType: { type: "string" },
        citationKey: { type: "string" },
        fields: { type: "object" },
        rawEntry: { type: "string" },
      },
      required: ["entryId"],
    },
    risk: "mutate",
    execute: async (args) => {
      const entryId = String(args?.entryId ?? "").trim();
      if (!entryId) return failResult("entryId is required.");
      const approved = await requestApproval({
        tool: "update_bibliography_entry",
        title: "Approve bibliography entry update",
        summary: `Update bibliography entry ${entryId}.`,
        details: [
          { label: "Entry", value: entryId },
          {
            label: "Changes",
            value: truncateText(
              JSON.stringify(
                {
                  entryType: args?.entryType,
                  citationKey: args?.citationKey,
                  fields: args?.fields,
                  rawEntry: args?.rawEntry,
                },
                null,
                2,
              ),
              3500,
            ),
          },
        ],
      });
      if (!approved) return failResult("User rejected the entry update.", undefined, true);
      const result = await safeInvoke("update_bibliography_entry_cmd", {
        request: {
          entryId,
          entryType: typeof args?.entryType === "string" ? args.entryType : null,
          citationKey:
            typeof args?.citationKey === "string" ? args.citationKey : null,
          fields: args?.fields && typeof args.fields === "object" ? args.fields : null,
          rawEntry: typeof args?.rawEntry === "string" ? args.rawEntry : null,
        },
      });
      bibliographyRefresh();
      return okResult("Updated bibliography entry.", result);
    },
  },
  {
    name: "set_bibliography_entry_tags",
    description: "Replace tags on a bibliography entry. Requires approval.",
    parameters: {
      type: "object",
      properties: {
        entryId: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["entryId", "tags"],
    },
    risk: "mutate",
    execute: async (args) => {
      const entryId = String(args?.entryId ?? "").trim();
      const tags = Array.isArray(args?.tags)
        ? args.tags.map((tag: unknown) => String(tag).trim()).filter(Boolean)
        : [];
      if (!entryId) return failResult("entryId is required.");
      const approved = await requestApproval({
        tool: "set_bibliography_entry_tags",
        title: "Approve bibliography tag update",
        summary: `Set tags on bibliography entry ${entryId}.`,
        details: [
          { label: "Entry", value: entryId },
          { label: "Tags", value: tags.join(", ") || "(none)" },
        ],
      });
      if (!approved) return failResult("User rejected the tag update.", undefined, true);
      const result = await safeInvoke("set_bibliography_entry_tags_cmd", {
        entryId,
        tags,
      });
      bibliographyRefresh();
      return okResult("Updated bibliography entry tags.", result);
    },
  },
];
