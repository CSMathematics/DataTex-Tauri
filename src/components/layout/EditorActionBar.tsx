import React, { useState, useCallback, useMemo } from "react";
import { Group, ActionIcon, Tooltip, Menu, Text, Box } from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faPlay,
  faStop,
  faFilePdf,
  faSave,
  faCopy,
  faCut,
  faPaste,
  faUndo,
  faRedo,
  faSearch,
  faChevronRight,
  faDatabase,
  faPlusCircle,
  faTrash,
  faExchangeAlt,
  faChevronDown,
} from "@fortawesome/free-solid-svg-icons";
import { writeText, readText } from "@tauri-apps/plugin-clipboard-manager";
import { useDatabaseStore } from "../../stores/databaseStore";
import { BUILTIN_PREAMBLES } from "../../data/preambles";
import { faFileCode } from "@fortawesome/free-solid-svg-icons"; // Import icon for preamble

interface EditorActionBarProps {
  editor: any; // Monaco editor instance
  onSave?: () => void;

  // Optional compile features
  onCompile?: (engine?: string) => void;
  onStopCompile?: () => void;
  isCompiling?: boolean;
  isTexFile?: boolean;

  // Optional PDF toggle
  onTogglePdf?: () => void;
  showPdfButton?: boolean;

  // Active file path for collection status
  activeFilePath?: string;

  // Compact mode (smaller, no compile button)
  compact?: boolean;
}

export const EditorActionBar = React.memo<EditorActionBarProps>(
  ({
    editor,
    onSave,
    onCompile,
    onStopCompile,
    isCompiling = false,
    isTexFile = true,
    onTogglePdf,
    showPdfButton = false,
    activeFilePath,
    compact = false,
  }) => {
    const [selectedEngine, setSelectedEngine] = useState<string>("pdflatex");

    // Database Store Selectors
    const allResources = useDatabaseStore((state) => state.allLoadedResources);
    const collections = useDatabaseStore((state) => state.collections);
    const deleteResource = useDatabaseStore((state) => state.deleteResource);
    const moveResource = useDatabaseStore((state) => state.moveResource);
    const importFile = useDatabaseStore((state) => state.importFile);

    const currentResource = useMemo(
      () => allResources.find((r) => r.path === activeFilePath),
      [allResources, activeFilePath],
    );

    // --- Clipboard Handlers ---
    const handleCopy = useCallback(async () => {
      if (!editor) return;
      const selection = editor.getSelection();
      const model = editor.getModel();

      if (selection && model && !selection.isEmpty()) {
        const text = model.getValueInRange(selection);
        if (text) {
          try {
            await writeText(text);
          } catch (error) {
            console.error("Failed to copy to clipboard:", error);
          }
        }
      }
    }, [editor]);

    const handleCut = useCallback(async () => {
      if (!editor) return;
      const selection = editor.getSelection();
      const model = editor.getModel();

      if (selection && model && !selection.isEmpty()) {
        const text = model.getValueInRange(selection);
        if (text) {
          try {
            await writeText(text);
            editor.executeEdits("toolbar", [
              {
                range: selection,
                text: "",
                forceMoveMarkers: true,
              },
            ]);
          } catch (error) {
            console.error("Failed to cut to clipboard:", error);
          }
        }
      }
    }, [editor]);

    const handlePaste = useCallback(async () => {
      if (!editor) return;
      const model = editor.getModel();
      if (!model) return;

      try {
        const text = await readText();
        if (text) {
          const selection = editor.getSelection();
          if (selection) {
            editor.executeEdits("toolbar", [
              {
                range: selection,
                text: text,
                forceMoveMarkers: true,
              },
            ]);
            // Move cursor to end of pasted text
            const lines = text.split("\n");
            const lastLine = lines[lines.length - 1];
            const newPosition = {
              lineNumber: selection.startLineNumber + lines.length - 1,
              column:
                lines.length === 1
                  ? selection.startColumn + lastLine.length
                  : lastLine.length + 1,
            };
            editor.setPosition(newPosition);
          }
        }
      } catch (e) {
        console.error("Failed to read from clipboard:", e);
      }
    }, [editor]);

    const handleUndo = useCallback(() => {
      editor?.focus();
      editor?.trigger("toolbar", "undo");
    }, [editor]);

    const handleRedo = useCallback(() => {
      editor?.focus();
      editor?.trigger("toolbar", "redo");
    }, [editor]);

    const handleFind = useCallback(() => {
      editor?.focus();
      editor?.trigger("toolbar", "actions.find");
    }, [editor]);

    const handleSaveClick = useCallback(() => {
      onSave?.();
    }, [onSave]);

    const handleCompileClick = useCallback(() => {
      onCompile?.(selectedEngine);
    }, [onCompile, selectedEngine]);

    const handleSelectEngine = useCallback((engine: string) => {
      setSelectedEngine(engine);
    }, []);

    const iconSize = compact ? 11 : 14;
    // Use "sm" size (28px) for minimum 24px touch target, "xs" is only 22px
    const buttonSize = compact ? "sm" : "sm";

    return (
      <Group gap={8} wrap="nowrap" p={8} style={{ alignItems: "center" }}>
        {/* Compile Button (only if onCompile provided) */}
        {onCompile && (
          <>
            <Group gap={0} style={{ backgroundColor: "transparent" }}>
              <Tooltip label={`Compile (${selectedEngine})`}>
                <ActionIcon
                  size={buttonSize}
                  variant="subtle"
                  color="green"
                  onClick={handleCompileClick}
                  loading={isCompiling}
                  disabled={!isTexFile || isCompiling}
                  aria-label={`Compile with ${selectedEngine}`}
                  style={{
                    borderTopRightRadius: 0,
                    borderBottomRightRadius: 0,
                  }}
                >
                  {!isCompiling && (
                    <FontAwesomeIcon
                      icon={faPlay}
                      style={{ width: iconSize, height: iconSize }}
                      aria-hidden="true"
                    />
                  )}
                </ActionIcon>
              </Tooltip>
              <Menu
                shadow="md"
                width={200}
                position="bottom-end"
                trigger="click"
                openDelay={100}
                closeDelay={200}
              >
                <Menu.Target>
                  <ActionIcon
                    size={buttonSize}
                    variant="subtle"
                    color="green"
                    disabled={!isTexFile || isCompiling}
                    aria-label="Select compile engine"
                    aria-haspopup="true"
                    aria-expanded="false"
                    style={{
                      borderTopLeftRadius: 0,
                      borderBottomLeftRadius: 0,
                      borderLeft: "1px solid rgba(255,255,255,0.1)",
                    }}
                  >
                    <FontAwesomeIcon
                      icon={faChevronRight}
                      style={{
                        width: 8,
                        height: 8,
                        transform: "rotate(90deg)",
                      }}
                      aria-hidden="true"
                    />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown bg="var(--mantine-color-default)">
                  <Menu.Label>Select Engine</Menu.Label>
                  <Menu.Item
                    onClick={() => handleSelectEngine("pdflatex")}
                    rightSection={
                      selectedEngine === "pdflatex" && (
                        <Text size="xs" c="dimmed">
                          ✓
                        </Text>
                      )
                    }
                  >
                    PdfLaTeX
                  </Menu.Item>
                  <Menu.Item
                    onClick={() => handleSelectEngine("xelatex")}
                    rightSection={
                      selectedEngine === "xelatex" && (
                        <Text size="xs" c="dimmed">
                          ✓
                        </Text>
                      )
                    }
                  >
                    XeLaTeX
                  </Menu.Item>
                  <Menu.Item
                    onClick={() => handleSelectEngine("lualatex")}
                    rightSection={
                      selectedEngine === "lualatex" && (
                        <Text size="xs" c="dimmed">
                          ✓
                        </Text>
                      )
                    }
                  >
                    LuaLaTeX
                  </Menu.Item>
                  <Menu.Item
                    onClick={() => handleSelectEngine("pythontex")}
                    rightSection={
                      selectedEngine === "pythontex" && (
                        <Text size="xs" c="dimmed">
                          ✓
                        </Text>
                      )
                    }
                  >
                    PythonTeX
                  </Menu.Item>
                  <Menu.Divider />

                  {/* Preamble Selector */}
                  <Menu.Label>Fragment Preamble</Menu.Label>
                  {BUILTIN_PREAMBLES.map((preamble) => (
                    <Menu.Item
                      key={preamble.id}
                      leftSection={
                        <FontAwesomeIcon
                          icon={faFileCode}
                          style={{ width: 12, opacity: 0.7 }}
                        />
                      }
                      rightSection={
                        currentResource?.metadata?.preamble === preamble.id && (
                          <Text size="xs" c="dimmed">
                            ✓
                          </Text>
                        )
                      }
                      onClick={async () => {
                        if (currentResource) {
                          const newMetadata = {
                            ...currentResource.metadata,
                            preamble: preamble.id,
                          };
                          await useDatabaseStore
                            .getState()
                            .updateResourceMetadata(
                              currentResource.id,
                              newMetadata,
                            );
                        }
                      }}
                    >
                      {preamble.label}
                    </Menu.Item>
                  ))}
                  <Menu.Item
                    color="red"
                    onClick={async () => {
                      if (
                        currentResource &&
                        currentResource.metadata?.preamble
                      ) {
                        const newMetadata = { ...currentResource.metadata };
                        delete newMetadata.preamble;
                        await useDatabaseStore
                          .getState()
                          .updateResourceMetadata(
                            currentResource.id,
                            newMetadata,
                          );
                      }
                    }}
                    rightSection={
                      !currentResource?.metadata?.preamble && (
                        <Text size="xs" c="dimmed">
                          ✓
                        </Text>
                      )
                    }
                  >
                    None (Full Document)
                  </Menu.Item>

                  <Menu.Divider />
                  <Menu.Item
                    onClick={() => handleSelectEngine("latex")}
                    rightSection={
                      selectedEngine === "latex" && (
                        <Text size="xs" c="dimmed">
                          ✓
                        </Text>
                      )
                    }
                  >
                    LaTeX
                  </Menu.Item>
                  <Menu.Item
                    onClick={() => handleSelectEngine("bibtex")}
                    rightSection={
                      selectedEngine === "bibtex" && (
                        <Text size="xs" c="dimmed">
                          ✓
                        </Text>
                      )
                    }
                  >
                    BibTeX
                  </Menu.Item>
                  <Menu.Item
                    onClick={() => handleSelectEngine("biber")}
                    rightSection={
                      selectedEngine === "biber" && (
                        <Text size="xs" c="dimmed">
                          ✓
                        </Text>
                      )
                    }
                  >
                    Biber
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </Group>

            {isCompiling && (
              <Tooltip label="Stop compilation">
                <ActionIcon
                  size={buttonSize}
                  variant="subtle"
                  color="red"
                  onClick={onStopCompile}
                  aria-label="Stop compilation"
                >
                  <FontAwesomeIcon
                    icon={faStop}
                    style={{ width: iconSize, height: iconSize }}
                    aria-hidden="true"
                  />
                </ActionIcon>
              </Tooltip>
            )}
          </>
        )}

        {/* PDF Toggle Button */}
        {showPdfButton && onTogglePdf && (
          <Tooltip label="Toggle PDF viewer">
            <ActionIcon
              size={buttonSize}
              variant="subtle"
              color="gray.5"
              onClick={onTogglePdf}
              data-perf-target="pdf-toggle"
              aria-label="Toggle PDF viewer"
            >
              <FontAwesomeIcon
                icon={faFilePdf}
                style={{ width: iconSize, height: iconSize }}
                aria-hidden="true"
              />
            </ActionIcon>
          </Tooltip>
        )}

        {/* Save Button */}
        {onSave && (
          <Tooltip label="Save (Ctrl+S)">
            <ActionIcon
              size={buttonSize}
              variant="subtle"
              color="gray.5"
              onClick={handleSaveClick}
              aria-label="Save file"
            >
              <FontAwesomeIcon
                icon={faSave}
                style={{ width: iconSize, height: iconSize }}
                aria-hidden="true"
              />
            </ActionIcon>
          </Tooltip>
        )}

        {/* Separator */}
        <Box bg="var(--mantine-color-dimmed)" h="16px" w="1px" />

        {/* Clipboard Actions */}
        <Tooltip label="Copy (Ctrl+C)">
          <ActionIcon
            size={buttonSize}
            variant="subtle"
            color="gray.5"
            onClick={handleCopy}
            aria-label="Copy selection"
          >
            <FontAwesomeIcon
              icon={faCopy}
              style={{ width: iconSize, height: iconSize }}
              aria-hidden="true"
            />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Cut (Ctrl+X)">
          <ActionIcon
            size={buttonSize}
            variant="subtle"
            color="gray.5"
            onClick={handleCut}
            aria-label="Cut selection"
          >
            <FontAwesomeIcon
              icon={faCut}
              style={{ width: iconSize, height: iconSize }}
              aria-hidden="true"
            />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Paste (Ctrl+V)">
          <ActionIcon
            size={buttonSize}
            variant="subtle"
            color="gray.5"
            onClick={handlePaste}
            aria-label="Paste from clipboard"
          >
            <FontAwesomeIcon
              icon={faPaste}
              style={{ width: iconSize, height: iconSize }}
              aria-hidden="true"
            />
          </ActionIcon>
        </Tooltip>

        {/* Separator */}
        <Box bg="var(--mantine-color-dimmed)" h="16px" w="1px" />

        {/* Undo/Redo */}
        <Tooltip label="Undo (Ctrl+Z)">
          <ActionIcon
            size={buttonSize}
            variant="subtle"
            color="gray.5"
            onClick={handleUndo}
            aria-label="Undo"
          >
            <FontAwesomeIcon
              icon={faUndo}
              style={{ width: iconSize, height: iconSize }}
              aria-hidden="true"
            />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Redo (Ctrl+Y)">
          <ActionIcon
            size={buttonSize}
            variant="subtle"
            color="gray.5"
            onClick={handleRedo}
            aria-label="Redo"
          >
            <FontAwesomeIcon
              icon={faRedo}
              style={{ width: iconSize, height: iconSize }}
              aria-hidden="true"
            />
          </ActionIcon>
        </Tooltip>

        {/* Find */}
        <Tooltip label="Find (Ctrl+F)">
          <ActionIcon
            size={buttonSize}
            variant="subtle"
            color="gray.5"
            onClick={handleFind}
            aria-label="Find in file"
          >
            <FontAwesomeIcon
              icon={faSearch}
              style={{ width: iconSize, height: iconSize }}
              aria-hidden="true"
            />
          </ActionIcon>
        </Tooltip>

        {/* Separator */}
        <Box bg="var(--mantine-color-dimmed)" h="16px" w="1px" />

        {/* Collection Status */}
        {activeFilePath &&
          !activeFilePath.startsWith("start-") &&
          !activeFilePath.startsWith("settings") && (
            <>
              {currentResource ? (
                // File IS in a collection
                <Menu
                  shadow="md"
                  width={200}
                  trigger="click"
                  openDelay={100}
                  closeDelay={200}
                >
                  <Menu.Target>
                    <Tooltip
                      label={`In collection: ${currentResource.collection}`}
                    >
                      <ActionIcon
                        variant="light"
                        size="sm"
                        color="blue"
                        w="auto"
                        px={6}
                        aria-label={`In collection: ${currentResource.collection}`}
                        aria-haspopup="true"
                        aria-expanded="false"
                      >
                        <Group gap={4}>
                          <FontAwesomeIcon
                            icon={faDatabase}
                            style={{ fontSize: 10 }}
                            aria-hidden="true"
                          />
                          <Text size="xs" fw={700}>
                            {currentResource.collection}
                          </Text>
                          <FontAwesomeIcon
                            icon={faChevronDown}
                            style={{ fontSize: 8, opacity: 0.7 }}
                            aria-hidden="true"
                          />
                        </Group>
                      </ActionIcon>
                    </Tooltip>
                  </Menu.Target>
                  <Menu.Dropdown
                    bg="var(--mantine-color-default)"
                    style={{
                      border: "1px solid var(--mantine-color-default-border)",
                    }}
                  >
                    <Menu.Label>Collection Actions</Menu.Label>

                    <Menu.Item
                      color="red"
                      leftSection={
                        <FontAwesomeIcon
                          icon={faTrash}
                          style={{ width: 12 }}
                          aria-hidden="true"
                        />
                      }
                      onClick={async () => {
                        if (
                          confirm(
                            "Remove file from collection? (File will not be deleted)",
                          )
                        ) {
                          await deleteResource(currentResource.id);
                        }
                      }}
                      role="menuitem"
                    >
                      Remove from Collection
                    </Menu.Item>

                    <Menu.Divider />
                    <Menu.Label>Move to...</Menu.Label>
                    {collections
                      .filter((c) => c.name !== currentResource.collection)
                      .map((c) => (
                        <Menu.Item
                          key={c.name}
                          leftSection={
                            <FontAwesomeIcon
                              icon={faExchangeAlt}
                              style={{ width: 12 }}
                              aria-hidden="true"
                            />
                          }
                          onClick={async () => {
                            await moveResource(currentResource.id, c.name);
                          }}
                          role="menuitem"
                        >
                          {c.name}
                        </Menu.Item>
                      ))}
                  </Menu.Dropdown>
                </Menu>
              ) : (
                // File NOT in collection
                <Menu
                  shadow="md"
                  width={200}
                  trigger="click"
                  openDelay={100}
                  closeDelay={200}
                >
                  <Menu.Target>
                    <Tooltip label="Add to Collection">
                      <ActionIcon
                        variant="subtle"
                        size="sm"
                        color="gray.5"
                        aria-label="Add to collection"
                        aria-haspopup="true"
                        aria-expanded="false"
                      >
                        <FontAwesomeIcon
                          icon={faPlusCircle}
                          aria-hidden="true"
                        />
                      </ActionIcon>
                    </Tooltip>
                  </Menu.Target>
                  <Menu.Dropdown
                    bg="var(--mantine-color-default)"
                    style={{
                      border: "1px solid var(--mantine-color-default-border)",
                    }}
                  >
                    <Menu.Label>Add to Collection...</Menu.Label>
                    {collections.length > 0 ? (
                      collections.map((c) => (
                        <Menu.Item
                          key={c.name}
                          leftSection={
                            <FontAwesomeIcon
                              icon={faDatabase}
                              style={{ width: 12 }}
                              aria-hidden="true"
                            />
                          }
                          onClick={async () => {
                            await importFile(activeFilePath, c.name);
                          }}
                          role="menuitem"
                        >
                          {c.name}
                        </Menu.Item>
                      ))
                    ) : (
                      <Menu.Item disabled>No collections found</Menu.Item>
                    )}
                  </Menu.Dropdown>
                </Menu>
              )}
            </>
          )}
      </Group>
    );
  },
);
