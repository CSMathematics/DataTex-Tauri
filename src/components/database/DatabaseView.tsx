import React, {
  useState,
  useMemo,
  useCallback,
  useRef,
  useEffect,
  useDeferredValue,
} from "react";
import { preloadLocalMonaco } from "../../services/monacoLoader";
import { useTranslation } from "react-i18next";
import {
  Table,
  ScrollArea,
  Group,
  Text,
  TextInput,
  Badge,
  Paper,
  Tooltip,
  ActionIcon,
  Box,
  Menu,
  Select,
  Checkbox,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faSearch,
  faSort,
  faSortUp,
  faSortDown,
  faTrash,
  faExternalLinkAlt,
  faFolderOpen,
  faPlus,
  faFile,
  faFileAlt,
  faMagic,
  faProjectDiagram,
  faTable,
  faColumns,
  faExchangeAlt,
  faFileImport,
  faFileCirclePlus,
  faFilter,
  faDatabase,
} from "@fortawesome/free-solid-svg-icons";
import { EmptyState } from "../ui";
import { useDatabaseStore } from "../../stores/databaseStore";
import { markPerf } from "../../services/perfMarks";
import { useTypedMetadataStore } from "../../stores/typedMetadataStore";
import { invoke } from "@tauri-apps/api/core";
// import { PreambleWizard } from '../wizards/PreambleWizard'; // Moved to ResourceInspector
import {
  KIND_OPTIONS,
  getColumnsWithDiscoveredMeta,
  loadColumnPreferences,
  saveColumnPreferences,
  ColumnDef,
} from "../../config/columnConfig";

const VisualGraphView = React.lazy(() =>
  import("./VisualGraphView").then((module) => ({
    default: module.VisualGraphView,
  })),
);

interface DatabaseViewProps {
  onOpenFile?: (path: string) => void;
  onOpenTemplateModal?: () => void;
  canInsert?: boolean;
}

type SortDirection = "asc" | "desc" | null;

interface SortState {
  column: string | null;
  direction: SortDirection;
}

export const DatabaseView = React.memo(
  ({
    onOpenFile,
    onOpenTemplateModal,
    canInsert,
  }: DatabaseViewProps) => {
    const { t } = useTranslation();
    // Kind labels come from i18n, so the select follows the app language.
    const kindOptions = useMemo(
      () =>
        KIND_OPTIONS.map((option) => ({
          value: option.value,
          label: t(`database.table.kinds.${option.value}`, {
            defaultValue: option.label,
          }),
        })),
      [t],
    );
    // Granular selectors - prevents re-renders when unrelated state changes
    const allLoadedResources = useDatabaseStore(
      (state) => state.allLoadedResources,
    );
    const loadedCollections = useDatabaseStore(
      (state) => state.loadedCollections,
    );
    const selectResource = useDatabaseStore((state) => state.selectResource);
    const activeResourceId = useDatabaseStore(
      (state) => state.activeResourceId,
    );
    const deleteResource = useDatabaseStore((state) => state.deleteResource);
    const moveResource = useDatabaseStore((state) => state.moveResource);
    const fullCollections = useDatabaseStore((state) => state.collections); // Get all collections for move list
    const insertMode = useDatabaseStore((state) => state.insertMode);
    const toggleInsertMode = useDatabaseStore(
      (state) => state.toggleInsertMode,
    );
    const insertTargetDocumentId = useDatabaseStore(
      (state) => state.insertTargetDocumentId,
    );

    // Lookup data for ID-to-name conversion in hierarchy columns
    const fields = useTypedMetadataStore((state) => state.fields);
    const chapters = useTypedMetadataStore((state) => state.chapters);
    const sections = useTypedMetadataStore((state) => state.sections);
    const subsections = useTypedMetadataStore((state) => state.subsections);
    const fileTypes = useTypedMetadataStore((state) => state.fileTypes);
    const exerciseTypes = useTypedMetadataStore((state) => state.exerciseTypes);
    const documentTypes = useTypedMetadataStore((state) => state.documentTypes);
    const tableTypes = useTypedMetadataStore((state) => state.tableTypes);
    const figureTypes = useTypedMetadataStore((state) => state.figureTypes);

    // Lookup maps for quick ID-to-name conversion
    const lookupMaps = useMemo(
      () => ({
        fieldId: new Map(fields.map((f) => [f.id, f.name])),
        chapters: new Map(chapters.map((c) => [c.id, c.name])),
        sections: new Map(sections.map((s) => [s.id, s.name])),
        subsections: new Map(subsections.map((s) => [s.id, s.name])),
        fileTypeId: new Map(fileTypes.map((t) => [t.id, t.name])),
        exerciseTypes: new Map(exerciseTypes.map((t) => [t.id, t.name])),
        documentTypeId: new Map(documentTypes.map((t) => [t.id, t.name])),
        tableTypeId: new Map(tableTypes.map((t) => [t.id, t.name])),
        figureTypeId: new Map(figureTypes.map((t) => [t.id, t.name])),
      }),
      [
        fields,
        chapters,
        sections,
        subsections,
        fileTypes,
        exerciseTypes,
        documentTypes,
        tableTypes,
        figureTypes,
      ],
    );

    // Helper function to convert ID(s) to name(s) for display and filtering
    const getDisplayValue = useCallback(
      (colKey: string, rawValue: any): string => {
        if (!rawValue) return "";

        const lookupMap = lookupMaps[colKey as keyof typeof lookupMaps];
        if (!lookupMap) {
          // No lookup map for this column, return as-is
          if (Array.isArray(rawValue)) {
            return rawValue.join(", ");
          }
          return String(rawValue);
        }

        // Handle array values (chapters, sections, subsections, exerciseTypes)
        if (Array.isArray(rawValue)) {
          return rawValue.map((id) => lookupMap.get(id) || id).join(", ");
        }

        // Handle single value (fieldId, fileTypeId, etc.)
        return lookupMap.get(rawValue) || rawValue;
      },
      [lookupMaps],
    );

    const [globalSearch, setGlobalSearch] = useState("");
    const [columnFilters, setColumnFilters] = useState<Record<string, string>>(
      {},
    );
    const deferredGlobalSearch = useDeferredValue(
      globalSearch.trim().toLowerCase(),
    );
    const deferredColumnFilters = useDeferredValue(columnFilters);
    const [sort, setSort] = useState<SortState>({
      column: null,
      direction: null,
    });
    const [viewMode, setViewMode] = useState<"table" | "graph">("table");
    const [showColumnFilters, setShowColumnFilters] = useState(false);
    const scrollViewportRef = useRef<HTMLDivElement>(null);
    const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});
    const [focusRowId, setFocusRowId] = useState<string | null>(null);
    // First non-empty table render is the one the perf harness times.
    const rowsRenderMarked = useRef(false);

    // Multi-selection state
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    // Last clicked ID for shift-selection range
    const [lastClickedId, setLastClickedId] = useState<string | null>(null);

    // New: Kind filter and column visibility state with persistence
    const [kindFilter, setKindFilter] = useState<string>(() => {
      const saved = loadColumnPreferences().kindFilter;
      // Drop a saved kind that no longer exists in the table (for example an
      // old "document" value), so the table cannot start empty.
      return KIND_OPTIONS.some((option) => option.value === saved)
        ? saved
        : "all";
    });
    const [visibleColumns, setVisibleColumns] = useState<string[]>(() => {
      const saved = loadColumnPreferences().visibleColumns;
      return saved.length > 0
        ? saved
        : ["title", "collection", "kind", "fieldId", "chapters", "difficulty"];
    });

    // Save preferences when they change
    useEffect(() => {
      saveColumnPreferences(visibleColumns, kindFilter);
    }, [visibleColumns, kindFilter]);

    // Ensure lookup data is loaded when collections are available
    useEffect(() => {
      const loadData = async () => {
        if (loadedCollections.length > 0) {
          // Load lookup data for the first loaded collection (current limitation: hierarchies are per-collection)
          // In the future, we might want to merge lookup data from multiple collections
          await useTypedMetadataStore
            .getState()
            .loadAllLookupData(loadedCollections[0]);
        }
      };

      loadData();
    }, [loadedCollections]);

    useEffect(() => {
      // Scroll to active resource when switching to table view or changing selection
      if (
        viewMode === "table" &&
        activeResourceId &&
        rowRefs.current[activeResourceId]
      ) {
        rowRefs.current[activeResourceId]?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
    }, [viewMode, activeResourceId]);

    // Filter resources by kind first, then by .tex extension
    const filteredByKind = useMemo(() => {
      let result = allLoadedResources.filter(
        (r) =>
          r.path.toLowerCase().endsWith(".tex") ||
          r.path.toLowerCase().endsWith(".bib") ||
          r.path.toLowerCase().endsWith(".sty") ||
          r.path.toLowerCase().endsWith(".cls") ||
          r.path.toLowerCase().endsWith(".dtx") ||
          r.path.toLowerCase().endsWith(".ins"),
      );
      if (kindFilter && kindFilter !== "all") {
        result = result.filter((r) => r.kind === kindFilter);
      }
      return result;
    }, [allLoadedResources, kindFilter]);

    // Scan all resources to find all unique metadata keys
    const discoveredMetaKeys = useMemo(() => {
      const metaKeys = new Set<string>();
      filteredByKind.forEach((r) => {
        if (r.metadata) {
          Object.keys(r.metadata).forEach((k) => metaKeys.add(k));
        }
      });
      return metaKeys;
    }, [filteredByKind]);

    // Get columns based on kindFilter with discovered metadata merged in
    const availableColumns: ColumnDef[] = useMemo(() => {
      const activeKind = kindFilter === "all" ? "file" : kindFilter;
      return getColumnsWithDiscoveredMeta(activeKind, discoveredMetaKeys);
    }, [kindFilter, discoveredMetaKeys]);

    // Final visible columns filtered by user preferences. If the saved list
    // only names columns of another kind, fall back to the standard columns so
    // the table never renders with no columns.
    const columns = useMemo(() => {
      const selected = availableColumns.filter((col) =>
        visibleColumns.includes(col.key),
      );
      if (selected.length > 0) return selected;
      const standardColumns = availableColumns.filter((col) =>
        ["title", "collection", "kind"].includes(col.key),
      );
      return standardColumns.length > 0
        ? standardColumns
        : availableColumns.slice(0, 3);
    }, [availableColumns, visibleColumns]);

    const toggleColumnVisibility = useCallback((key: string) => {
      setVisibleColumns((prev) => {
        if (prev.includes(key)) {
          return prev.filter((k) => k !== key);
        }
        return [...prev, key];
      });
    }, []);

    const handleColumnFilterChange = (col: string, value: string) => {
      setColumnFilters((prev) => ({
        ...prev,
        [col]: value,
      }));
    };

    const handleSort = (col: string) => {
      setSort((prev) => {
        if (prev.column !== col) return { column: col, direction: "asc" };
        if (prev.direction === "asc") return { column: col, direction: "desc" };
        return { column: null, direction: null };
      });
    };

    // Build the expensive metadata text only when resources change, rather
    // than JSON-stringifying every row after each keypress.
    const globalSearchText = useMemo(
      () =>
        new Map(
          filteredByKind.map((resource) => [
            resource,
            [
              resource.title || "",
              resource.id,
              resource.collection,
              resource.path,
              JSON.stringify(resource.metadata ?? {}),
            ]
              .join("\0")
              .toLowerCase(),
          ]),
        ),
      [filteredByKind],
    );

    const filteredData = useMemo(() => {
      let result = filteredByKind;

      // Helper to get raw value from row
      const getRawValue = (row: (typeof result)[0], col: string): any => {
        if (col === "title")
          return row.title || row.path.split(/[/\\]/).pop() || row.id;
        if (col === "collection") return row.collection;
        if (col === "kind") return row.kind;
        return row.metadata?.[col];
      };

      // 1. Global Search
      if (deferredGlobalSearch) {
        result = result.filter((resource) =>
          globalSearchText.get(resource)?.includes(deferredGlobalSearch),
        );
      }

      // 2. Column Filters - use getDisplayValue for ID-to-name conversion
      Object.entries(deferredColumnFilters).forEach(([col, filterValue]) => {
        if (!filterValue) return;
        const filterLower = filterValue.toLowerCase();
        result = result.filter((row) => {
          const rawVal = getRawValue(row, col);
          const displayVal = getDisplayValue(col, rawVal);
          return displayVal.toLowerCase().includes(filterLower);
        });
      });

      // 3. Sorting - use getDisplayValue for proper name-based sorting
      if (sort.column && sort.direction) {
        result = [...result].sort((a, b) => {
          const rawA = getRawValue(a, sort.column!);
          const rawB = getRawValue(b, sort.column!);

          const valA = getDisplayValue(sort.column!, rawA).toLowerCase();
          const valB = getDisplayValue(sort.column!, rawB).toLowerCase();

          if (valA < valB) return sort.direction === "asc" ? -1 : 1;
          if (valA > valB) return sort.direction === "asc" ? 1 : -1;
          return 0;
        });
      }

      return result;
    }, [
      filteredByKind,
      deferredGlobalSearch,
      deferredColumnFilters,
      sort,
      globalSearchText,
      getDisplayValue,
    ]);

    // Runs after the rows are in the DOM, before the browser paints them.
    React.useLayoutEffect(() => {
      if (filteredData.length > 0) {
        markPerf("db:table:layout", { rows: filteredData.length });
      }
    }, [filteredData.length]);

    const openRow = useCallback(
      (path: string) => {
        if (!onOpenFile || insertMode) return;
        markPerf("db:open-dispatch", { path });
        onOpenFile(path);
      },
      [onOpenFile, insertMode],
    );

    // Roving tabindex: only one row is a tab stop. Arrow keys move between rows.
    const tabStopRowId =
      (focusRowId && filteredData.some((row) => row.id === focusRowId)
        ? focusRowId
        : null) ??
      filteredData.find((row) => row.id === activeResourceId)?.id ??
      filteredData[0]?.id;

    const moveRowFocus = useCallback(
      (id: string, key: string) => {
        const index = filteredData.findIndex((row) => row.id === id);
        if (index === -1) return;
        let target = index;
        if (key === "ArrowDown")
          target = Math.min(index + 1, filteredData.length - 1);
        else if (key === "ArrowUp") target = Math.max(index - 1, 0);
        else if (key === "Home") target = 0;
        else if (key === "End") target = filteredData.length - 1;
        const nextId = filteredData[target]?.id;
        if (!nextId) return;
        setFocusRowId(nextId);
        const element = rowRefs.current[nextId];
        element?.focus();
        element?.scrollIntoView({ block: "nearest" });
      },
      [filteredData],
    );

    const handleRowClick = useCallback(
      (id: string, path: string, event: React.MouseEvent) => {
        // Multi-selection logic
        if (event.ctrlKey || event.metaKey) {
          setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) {
              next.delete(id);
            } else {
              next.add(id);
            }
            return next;
          });
          setLastClickedId(id);
          // Also set active resource for preview if it's the only one or just clicked
          selectResource(id);
        } else if (event.shiftKey && lastClickedId) {
          // Find range
          const allIds = filteredData.map((r) => r.id);
          const start = allIds.indexOf(lastClickedId);
          const end = allIds.indexOf(id);

          if (start !== -1 && end !== -1) {
            const range = allIds.slice(
              Math.min(start, end),
              Math.max(start, end) + 1,
            );
            setSelectedIds(new Set(range));
          }
          selectResource(id);
        } else {
          // Single select
          setSelectedIds(new Set([id]));
          setLastClickedId(id);
          selectResource(id);
          markPerf("db:selected", { id });
        }

        // In insert mode, do not open files in the main editor. Only select
        // for the preview.
        if (onOpenFile && !event.ctrlKey && !event.shiftKey && !insertMode) {
          markPerf("db:open-dispatch", { path });
          onOpenFile(path);
        }
      },
      [selectResource, onOpenFile, filteredData, lastClickedId, insertMode],
    );

    const activeResource = useMemo(
      () => allLoadedResources.find((r) => r.id === activeResourceId),
      [allLoadedResources, activeResourceId],
    );

    const handleRevealInFileExplorer = async () => {
      if (activeResource?.path) {
        // Reveal parent directory using system commands.
        try {
          // Remove filename to get parent directory
          const parentDir = activeResource.path.replace(/[/\\][^/\\]*$/, "");

          try {
            await invoke("reveal_path_cmd", { path: parentDir });
          } catch (e) {
            console.error("Failed to open explorer", e);
          }
        } catch (e) {
          console.error("Failed to calculate parent dir", e);
        }
      }
    };

    const handleDelete = useCallback(async () => {
      if (activeResourceId) {
        if (
          confirm(t("database.table.removeConfirm"))
        ) {
          await deleteResource(activeResourceId);
        }
      }
    }, [activeResourceId, deleteResource, t]);

    const handleOpenInEditor = useCallback(() => {
      if (activeResource && onOpenFile) {
        onOpenFile(activeResource.path);
      }
    }, [activeResource, onOpenFile]);

    // Wizard and Template State
    // const [wizardOpen, setWizardOpen] = useState(false); // Moved to store
    const setWizardOpen = useDatabaseStore((state) => state.setWizardOpen);

    const createFileWithContent = async (content: string) => {
      const collection = loadedCollections[0];
      try {
        const selectedPath = await import("@tauri-apps/plugin-dialog").then(
          ({ save }) =>
            save({
              defaultPath: "Untitled.tex",
              filters: [
                {
                  name: "TeX Document",
                  extensions: ["tex"],
                },
              ],
            }),
        );

        if (selectedPath) {
          await useDatabaseStore
            .getState()
            .createResource(selectedPath, collection, content);
        }
      } catch (err) {
        console.error("Failed to create file", err);
      }
    };

    const handleCreateFile = async (type: "empty" | "template" | "wizard") => {
      if (loadedCollections.length === 0) {
        alert(t("database.table.selectCollectionFirst"));
        return;
      }

      if (type === "empty") {
        await createFileWithContent("");
      } else if (type === "wizard") {
        setWizardOpen(true);
      } else if (type === "template") {
        if (onOpenTemplateModal) {
          onOpenTemplateModal();
        }
      }
    };

    const handleAddExistingFile = async () => {
      if (loadedCollections.length === 0) {
        alert(t("database.table.selectCollectionFirst"));
        return;
      }
      const collection = loadedCollections[0];

      try {
        const selectedPath = await import("@tauri-apps/plugin-dialog").then(
          ({ open }) =>
            open({
              multiple: false,
              filters: [
                {
                  name: "TeX/Bib/Images",
                  extensions: [
                    "tex",
                    "bib",
                    "sty",
                    "cls",
                    "dtx",
                    "ins",
                    "png",
                    "jpg",
                    "pdf",
                  ],
                },
              ],
            }),
        );

        if (selectedPath) {
          const pathStr = Array.isArray(selectedPath)
            ? selectedPath[0]
            : selectedPath;
          if (pathStr) {
            await useDatabaseStore.getState().importFile(pathStr, collection);
          }
        }
      } catch (err) {
        console.error("Failed to import file", err);
      }
    };

    if (loadedCollections.length === 0) {
      return (
        <EmptyState
          icon={faDatabase}
          message={t("database.selectCollectionToView")}
        />
      );
    }

    // Attribution for the table body (plan section 6): where does the time
    // between the collection click and "rows painted" go? Inert outside probe
    // builds, because `markPerf` has no sink then.
    if (
      import.meta.env.VITE_PERF_PROBE === "1" &&
      filteredData.length > 0 &&
      !rowsRenderMarked.current
    ) {
      rowsRenderMarked.current = true;
      markPerf("db:table:render", {
        rows: filteredData.length,
        columns: columns.length,
      });
    }

    return (
      <div
        style={{
          height: "100%",
          display: "flex",
          flexDirection: "column",
          borderRight: "1px solid var(--mantine-color-gray-8)",
          // Inset shadow marks insert mode without changing the layout size or
          // overriding the right border.
          boxShadow: insertMode
            ? "inset 0 0 0 2px var(--app-accent-color)"
            : undefined,
        }}
      >
        {/* Toolbar */}
        <Paper
          p="xs"
          style={{
            borderBottom: "1px solid var(--mantine-color-default-border)",
            zIndex: 10,
          }}
        >
          <Group justify="space-between" wrap="wrap">
            <Group gap="xs">
              <Text fw={700} size="sm">
                {loadedCollections.length === 1
                  ? loadedCollections[0]
                  : t("database.table.collectionsCount", {
                      count: loadedCollections.length,
                    })}
              </Text>
              <Badge
                size="xs"
                variant="light"
                title={t("database.table.filesCountTitle", {
                  shown: filteredData.length,
                  total: filteredByKind.length,
                })}
              >
                {t("database.table.filesCount", {
                  shown: filteredData.length,
                  total: filteredByKind.length,
                })}
              </Badge>
              {insertMode && (
                <Badge size="xs" color="blue" variant="filled">
                  {t("database.table.insertMode")}
                </Badge>
              )}
            </Group>

            <Group gap="xs" wrap="wrap">
              {/* Search and kind filter. They only change the table, so they
                  are hidden in graph view. */}
              {viewMode === "table" && (
                <>
                  <TextInput
                    size="xs"
                    w={180}
                    placeholder={t("database.searchPlaceholder")}
                    aria-label={t("database.searchPlaceholder")}
                    leftSection={
                      <FontAwesomeIcon
                        icon={faSearch}
                        style={{ width: 12, height: 12 }}
                      />
                    }
                    value={globalSearch}
                    onChange={(e) => setGlobalSearch(e.currentTarget.value)}
                  />
                  <Select
                    size="xs"
                    w={150}
                    placeholder={t("database.table.kindFilter")}
                    aria-label={t("database.table.kindFilter")}
                    data={kindOptions}
                    value={kindFilter}
                    onChange={(val) => setKindFilter(val || "all")}
                    clearable={false}
                  />
                  <Tooltip label={t("database.table.toggleFilters")}>
                    <ActionIcon
                      variant={showColumnFilters ? "filled" : "default"}
                      size="md"
                      aria-label={t("database.table.toggleFilters")}
                      aria-pressed={showColumnFilters}
                      onClick={() => setShowColumnFilters((prev) => !prev)}
                    >
                      <FontAwesomeIcon icon={faFilter} style={{ width: 14 }} />
                    </ActionIcon>
                  </Tooltip>
                </>
              )}

              {/* Column Visibility */}
              <Menu shadow="md" width={200} closeOnItemClick={false}>
                <Menu.Target>
                  <Tooltip label={t("database.table.columns")}>
                    <ActionIcon
                      variant="default"
                      size="md"
                      aria-label={t("database.table.columns")}
                    >
                      <FontAwesomeIcon icon={faColumns} style={{ width: 14 }} />
                    </ActionIcon>
                  </Tooltip>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Label>{t("database.table.visibleColumns")}</Menu.Label>
                  {availableColumns.map((col) => (
                    <Menu.Item
                      key={col.key}
                      onClick={() => toggleColumnVisibility(col.key)}
                    >
                      <Group gap="xs">
                        <Checkbox
                          checked={visibleColumns.includes(col.key)}
                          size="xs"
                          readOnly
                        />
                        <Text size="xs">{col.label}</Text>
                      </Group>
                    </Menu.Item>
                  ))}
                </Menu.Dropdown>
              </Menu>

              {/* View Toggle */}
              <ActionIcon.Group>
                <ActionIcon
                  variant={viewMode === "table" ? "filled" : "default"}
                  onClick={() => setViewMode("table")}
                  title={t("database.table.tableView")}
                  aria-label={t("database.table.tableView")}
                  aria-pressed={viewMode === "table"}
                >
                  <FontAwesomeIcon icon={faTable} />
                </ActionIcon>
                <ActionIcon
                  variant={viewMode === "graph" ? "filled" : "default"}
                  onClick={() => setViewMode("graph")}
                  title={t("database.table.graphView")}
                  aria-label={t("database.table.graphView")}
                  aria-pressed={viewMode === "graph"}
                >
                  <FontAwesomeIcon icon={faProjectDiagram} />
                </ActionIcon>
              </ActionIcon.Group>

              {/* Action Toolbar - Only visible when a resource is selected */}
              {activeResourceId && (
                <Group
                  gap="2px"
                  style={{
                    backgroundColor: "var(--mantine-color-default)",
                    padding: "4px 8px",
                    borderRadius: "4px",
                  }}
                >
                  <Menu shadow="md" width={200}>
                    <Tooltip label={t("common.create")}>
                      <Menu.Target>
                        <ActionIcon
                          size={26}
                          color="gray.5"
                          variant="subtle"
                          aria-label={t("common.create")}
                        >
                          <FontAwesomeIcon
                            icon={faPlus}
                            style={{ height: 14 }}
                          />
                        </ActionIcon>
                      </Menu.Target>
                    </Tooltip>
                    <Menu.Dropdown>
                      <Menu.Label>{t("common.create")}</Menu.Label>
                      <Menu.Item
                        onClick={() => handleCreateFile("empty")}
                        leftSection={
                          <FontAwesomeIcon
                            icon={faFile}
                            style={{ height: 14 }}
                          />
                        }
                      >
                        {t("database.actions.emptyFile")}
                      </Menu.Item>
                      <Menu.Item
                        onClick={() => handleCreateFile("template")}
                        leftSection={
                          <FontAwesomeIcon
                            icon={faFileAlt}
                            style={{ height: 14 }}
                          />
                        }
                      >
                        {t("database.actions.fromTemplate")}
                      </Menu.Item>
                      <Menu.Item
                        onClick={() => handleCreateFile("wizard")}
                        leftSection={
                          <FontAwesomeIcon
                            icon={faMagic}
                            style={{ height: 14 }}
                          />
                        }
                      >
                        {t("database.actions.preambleWizard")}
                      </Menu.Item>
                    </Menu.Dropdown>
                  </Menu>

                  <Tooltip label={t("database.actions.addExistingFile")}>
                    <ActionIcon
                      size={26}
                      variant="subtle"
                      color="gray.5"
                      onClick={handleAddExistingFile}
                      aria-label={t("database.actions.addExistingFile")}
                    >
                      <FontAwesomeIcon
                        icon={faFileCirclePlus}
                        style={{ height: 14 }}
                      />
                    </ActionIcon>
                  </Tooltip>
                  <Tooltip label={t("database.actions.openInEditor")}>
                                          <ActionIcon
                        variant="subtle"
                        size={26}
                        onClick={handleOpenInEditor}
                        color="gray.5"
                        aria-label={t("database.actions.openInEditor")}
                      >
                        <FontAwesomeIcon
                          icon={faExternalLinkAlt}
                          style={{ height: 14 }}
                        />
                      </ActionIcon>
                  </Tooltip>
                  <Tooltip label={t("database.actions.revealInExplorer")}>
                    <ActionIcon
                      variant="subtle"
                      size={26}
                      onClick={handleRevealInFileExplorer}
                      color="gray.5"
                      aria-label={t("database.actions.revealInExplorer")}
                    >
                      <FontAwesomeIcon
                        icon={faFolderOpen}
                        style={{ height: 14 }}
                      />
                    </ActionIcon>
                  </Tooltip>

                  <Menu shadow="md" width={200}>
                    <Tooltip label={t("database.actions.moveToCollection")}>
                      <Menu.Target>
                        <ActionIcon
                          variant="subtle"
                          size={26}
                          color="gray.5"
                          aria-label={t("database.actions.moveToCollection")}
                        >
                          <FontAwesomeIcon
                            icon={faExchangeAlt}
                            style={{ height: 14 }}
                          />
                        </ActionIcon>
                      </Menu.Target>
                    </Tooltip>
                    <Menu.Dropdown>
                      <Menu.Label>{t("database.actions.moveTo")}</Menu.Label>
                      {activeResource &&
                        fullCollections
                          .filter((c) => c.name !== activeResource.collection)
                          .map((c) => (
                            <Menu.Item
                              key={c.name}
                              onClick={() =>
                                moveResource(activeResource.id, c.name)
                              }
                            >
                              {c.name}
                            </Menu.Item>
                          ))}
                    </Menu.Dropdown>
                  </Menu>
                  <Tooltip label={t("database.actions.removeFromDatabase")}>
                                          <ActionIcon
                        variant="subtle"
                        size={26}
                        onClick={handleDelete}
                        color="red"
                        aria-label={t("database.actions.removeFromDatabase")}
                      >
                        <FontAwesomeIcon icon={faTrash} style={{ height: 14 }} />
                      </ActionIcon>
                  </Tooltip>
                </Group>
              )}

              {/* Insert Mode Toggle Button */}
              {canInsert && (
                <Tooltip
                  label={
                    insertMode
                      ? t("database.table.exitInsertMode")
                      : t("database.table.enterInsertMode")
                  }
                >
                  <ActionIcon
                    size="sm"
                    variant={insertMode ? "filled" : "default"}
                    color={insertMode ? "blue" : "gray"}
                    onClick={() => toggleInsertMode(insertTargetDocumentId)}
                    aria-label={
                      insertMode
                        ? t("database.table.exitInsertMode")
                        : t("database.table.enterInsertMode")
                    }
                    aria-pressed={insertMode}
                  >
                    <FontAwesomeIcon
                      icon={faFileImport}
                      style={{ height: 14 }}
                    />
                  </ActionIcon>
                </Tooltip>
              )}
            </Group>
          </Group>
        </Paper>

        {/* Content Area */}
        <Box
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
          }}
        >
          {viewMode === "graph" ? (
            <React.Suspense
              fallback={
                <Box p="md">
                  <Text size="sm" c="dimmed">
                    {t("database.table.loadingGraph")}
                  </Text>
                </Box>
              }
            >
              <VisualGraphView onOpenFile={onOpenFile} />
            </React.Suspense>
          ) : (
            <>
              {/* Table Area */}
              {filteredData.length === 0 ? (
                <EmptyState
                  icon={faSearch}
                  message={t("database.table.noResults")}
                />
              ) : (
              <ScrollArea style={{ flex: 1 }} viewportRef={scrollViewportRef}>
                <Table
                  role="grid"
                  aria-rowcount={filteredData.length + 1}
                  stickyHeader
                  highlightOnHover
                  striped
                >
                  <Table.Thead>
                    <Table.Tr>
                      {columns.map((col) => {
                        const isSorted = sort.column === col.key;
                        return (
                          <Table.Th
                            key={col.key}
                            style={{ whiteSpace: "nowrap", minWidth: 100 }}
                            aria-sort={
                              isSorted
                                ? sort.direction === "asc"
                                  ? "ascending"
                                  : "descending"
                                : "none"
                            }
                          >
                            <Box
                              component="button"
                              type="button"
                              onClick={() => handleSort(col.key)}
                              style={{
                                cursor: "pointer",
                                display: "flex",
                                alignItems: "center",
                                gap: 4,
                                marginBottom: 4,
                                background: "none",
                                border: 0,
                                padding: 0,
                                color: "inherit",
                                font: "inherit",
                                width: "100%",
                              }}
                            >
                              <Text
                                size="xs"
                                fw={700}
                                style={{ userSelect: "none" }}
                              >
                                {col.label}
                              </Text>
                              <FontAwesomeIcon
                                icon={
                                  isSorted
                                    ? sort.direction === "asc"
                                      ? faSortUp
                                      : faSortDown
                                    : faSort
                                }
                                style={{
                                  opacity: isSorted ? 1 : 0.3,
                                  width: 10,
                                }}
                              />
                            </Box>
                            {showColumnFilters && (
                              <TextInput
                                placeholder={t(
                                  "database.table.filterColumn",
                                  { label: col.label },
                                )}
                                aria-label={t("database.table.filterColumn", {
                                  label: col.label,
                                })}
                                size="xs"
                                value={columnFilters[col.key] || ""}
                                onChange={(e) =>
                                  handleColumnFilterChange(
                                    col.key,
                                    e.currentTarget.value,
                                  )
                                }
                                variant="filled"
                                styles={{
                                  input: {
                                    height: 22,
                                    fontSize: 10,
                                    padding: "0 4px",
                                  },
                                }}
                              />
                            )}
                          </Table.Th>
                        );
                      })}
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {filteredData.map((row) => {
                      const isActive = row.id === activeResourceId;
                      const isSelected = selectedIds.has(row.id);
                      const filename =
                        row.path.split(/[/\\]/).pop() || row.title || row.id;
                      const isLatexResource =
                        /\.(?:tex|dtex|sty|cls|bib|dtx|ins)$/i.test(row.path);

                      return (
                        <Table.Tr
                          key={row.id}
                          {...({ "data-perf-row": row.path } as Record<
                            string,
                            string
                          >)}
                          ref={(el: any) => {
                            if (el) rowRefs.current[row.id] = el;
                          }}
                          onMouseEnter={
                            isLatexResource && !insertMode
                              ? preloadLocalMonaco
                              : undefined
                          }
                          onFocus={() => {
                            setFocusRowId(row.id);
                            if (isLatexResource && !insertMode) preloadLocalMonaco();
                          }}
                          onClick={(e) => handleRowClick(row.id, row.path, e)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              openRow(row.path);
                              return;
                            }
                            if (
                              e.key === "ArrowDown" ||
                              e.key === "ArrowUp" ||
                              e.key === "Home" ||
                              e.key === "End"
                            ) {
                              e.preventDefault();
                              moveRowFocus(row.id, e.key);
                            }
                          }}
                          tabIndex={row.id === tabStopRowId ? 0 : -1}
                          aria-selected={isActive || isSelected}
                          bg={
                            isActive
                              ? "var(--app-accent-color-dimmed)"
                              : isSelected
                                ? "var(--mantine-color-default-hover)"
                                : undefined
                          }
                          style={{
                            cursor: "pointer",
                            boxShadow: isActive
                              ? "inset 3px 0 0 var(--app-accent-color)"
                              : undefined,
                          }}
                        >
                          {columns.map((col) => {
                            // Get raw value
                            let rawVal: any;
                            if (col.key === "title")
                              rawVal = row.title || filename;
                            else if (col.key === "collection")
                              rawVal = row.collection;
                            else if (col.key === "kind") rawVal = row.kind;
                            else rawVal = row.metadata?.[col.key];

                            // Convert to display value using lookup maps
                            const displayVal = getDisplayValue(col.key, rawVal);

                            return (
                              <Table.Td key={`${row.id}-${col.key}`}>
                                <Text size="xs" truncate>
                                  {displayVal}
                                </Text>
                              </Table.Td>
                            );
                          })}
                        </Table.Tr>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              </ScrollArea>
              )}
            </>
          )}
        </Box>
      </div>
    );
  },
);
