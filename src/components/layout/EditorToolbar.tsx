import React, { useState, useLayoutEffect, useRef, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Group, ActionIcon, Tooltip, Menu, Text, Box } from "@mantine/core";
import { useElementSize } from "@mantine/hooks";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faBold,
  faItalic,
  faUnderline,
  faStrikethrough,
  faFont,
  faPen,
  faCode,
  faQuoteRight,
  faEllipsisH,
  faListUl,
  faListOl,
  faSubscript,
  faSuperscript,
  faLink,
  faUnlink,
  faAlignLeft,
  faAlignCenter,
  faAlignRight,
  faAlignJustify,
  faEllipsisV,
  faChevronDown,
} from "@fortawesome/free-solid-svg-icons";

interface EditorToolbarProps {
  editor: any; // Monaco editor instance
}

export const EditorToolbar = React.memo<EditorToolbarProps>(({ editor }) => {
  const { t } = useTranslation();
  if (!editor) return null;

  // --- Helper Functions ---
  const insertText = (text: string) => {
    const selection = editor.getSelection();
    if (!selection) return;
    const op = { range: selection, text: text, forceMoveMarkers: true };
    editor.executeEdits("toolbar", [op]);
    editor.focus();
  };

  const wrapSelection = (prefix: string, suffix: string) => {
    const selection = editor.getSelection();
    if (!selection) return;

    const model = editor.getModel();
    const text = model.getValueInRange(selection);

    const newText = `${prefix}${text}${suffix}`;
    const op = { range: selection, text: newText, forceMoveMarkers: true };

    editor.executeEdits("toolbar", [op]);

    // If text was empty, move cursor between tags
    if (text.length === 0) {
      // Adjust position: current position is after insertion.
      // We want it after prefix.
      const position = editor.getPosition();
      if (position) {
        const newPos = {
          lineNumber: position.lineNumber,
          column: position.column - suffix.length,
        };
        editor.setPosition(newPos);
      }
    }
    editor.focus();
  };

  const wrapEnvironment = (envName: string) => {
    wrapSelection(`\\begin{${envName}}\n`, `\n\\end{${envName}}`);
  };

  // --- Structure Menu Component ---
  const StructureMenu = ({ label, cmd }: { label: string; cmd: string }) => {
    return (
      <Menu shadow="sm" width={180} trigger="click" openDelay={100} closeDelay={200}>
        <Menu.Target>
          <Tooltip label={`${cmd} options`}>
            <ActionIcon
              variant="subtle"
              size="sm"
              color="gray.5"
              w={44}
              aria-label={`${cmd} options`}
              aria-haspopup="true"
              aria-expanded="false"
            >
              <Group gap={4}>
                <Text size="xs" fw={700}>
                  {label}
                </Text>
                <FontAwesomeIcon
                  icon={faChevronDown}
                  style={{ fontSize: 8, opacity: 0.5 }}
                  aria-hidden="true"
                />
              </Group>
            </ActionIcon>
          </Tooltip>
        </Menu.Target>
        <Menu.Dropdown
          bg="var(--mantine-color-default)"
          style={{ border: "1px solid var(--mantine-color-default-border)" }}
        >
          <Menu.Item
            onClick={() => wrapSelection(`\\${cmd}{`, "}")}
            role="menuitem"
          >
            <Text size="sm">
              <Text span fw={700}>
                \{cmd}
              </Text>{" "}
              (Numbered)
            </Text>
          </Menu.Item>
          <Menu.Item
            onClick={() => wrapSelection(`\\${cmd}*{`, "}")}
            role="menuitem"
          >
            <Text size="sm">
              <Text span fw={700}>
                \{cmd}*
              </Text>{" "}
              (Unnumbered)
            </Text>
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    );
  };

  // --- Toolbar Groups Configuration ---
  const toolbarGroups = useMemo(
    () => [
      {
        id: "formatting",
        render: () => (
          <Group
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <Tooltip label={t("editorToolbar.bold")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapSelection("\\textbf{", "}")}
                aria-label={t("editorToolbar.bold")}
              >
                <FontAwesomeIcon icon={faBold} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.italic")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapSelection("\\textit{", "}")}
                aria-label={t("editorToolbar.italic")}
              >
                <FontAwesomeIcon icon={faItalic} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.underline")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapSelection("\\underline{", "}")}
                aria-label={t("editorToolbar.underline")}
              >
                <FontAwesomeIcon icon={faUnderline} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.strikethrough")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapSelection("\\st{", "}")}
                aria-label={t("editorToolbar.strikethrough")}
              >
                <FontAwesomeIcon icon={faStrikethrough} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.text")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapSelection("\\text{", "}")}
                aria-label={t("editorToolbar.text")}
              >
                <FontAwesomeIcon icon={faFont} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.highlight")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapSelection("\\hl{", "}")}
                aria-label={t("editorToolbar.highlight")}
              >
                <FontAwesomeIcon icon={faPen} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.code")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapSelection("\\texttt{", "}")}
                aria-label={t("editorToolbar.code")}
              >
                <FontAwesomeIcon icon={faCode} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          </Group>
        ),
      },
      {
        id: "headings",
        render: () => (
          <Group
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <StructureMenu label="H1" cmd="chapter" />
            <StructureMenu label="H2" cmd="section" />
            <StructureMenu label="H3" cmd="subsection" />
            <StructureMenu label="H4" cmd="subsubsection" />
            <StructureMenu label="H5" cmd="paragraph" />
          </Group>
        ),
      },
      {
        id: "align",
        render: () => (
          <Group
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <Tooltip label={t("editorToolbar.alignLeft")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapEnvironment("flushleft")}
                aria-label={t("editorToolbar.alignLeft")}
              >
                <FontAwesomeIcon icon={faAlignLeft} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.alignCenter")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapEnvironment("center")}
                aria-label={t("editorToolbar.alignCenter")}
              >
                <FontAwesomeIcon icon={faAlignCenter} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.alignRight")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapEnvironment("flushright")}
                aria-label={t("editorToolbar.alignRight")}
              >
                <FontAwesomeIcon icon={faAlignRight} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.justify")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                disabled
                aria-disabled="true"
                aria-label={t("editorToolbar.justify")}
              >
                <FontAwesomeIcon icon={faAlignJustify} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          </Group>
        ),
      },
      {
        id: "lists",
        render: () => (
          <Group
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <Tooltip label={t("editorToolbar.quote")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapEnvironment("quote")}
                aria-label={t("editorToolbar.quote")}
              >
                <FontAwesomeIcon icon={faQuoteRight} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.ellipsis")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => insertText("\\dots")}
                aria-label={t("editorToolbar.ellipsis")}
              >
                <FontAwesomeIcon icon={faEllipsisH} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.bulletList")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() =>
                  insertText("\\begin{itemize}\n  \\item \n\\end{itemize}")
                }
                aria-label={t("editorToolbar.bulletList")}
              >
                <FontAwesomeIcon icon={faListUl} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.numberedList")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() =>
                  insertText("\\begin{enumerate}\n  \\item \n\\end{enumerate}")
                }
                aria-label={t("editorToolbar.numberedList")}
              >
                <FontAwesomeIcon icon={faListOl} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          </Group>
        ),
      },
      {
        id: "math",
        render: () => (
          <Group
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <Tooltip label={t("editorToolbar.inlineMath")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapSelection("$", "$")}
                aria-label={t("editorToolbar.inlineMath")}
              >
                <Text size="xs" fw={200} aria-hidden="true">
                  Σ
                </Text>
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.displayMath")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapSelection("\\[", "\\]")}
                aria-label={t("editorToolbar.displayMath")}
              >
                <Text size="xs" fw={700} aria-hidden="true">
                  Σ
                </Text>
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.subscript")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapSelection("_{", "}")}
                aria-label={t("editorToolbar.subscript")}
              >
                <FontAwesomeIcon icon={faSubscript} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.superscript")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapSelection("^{", "}")}
                aria-label={t("editorToolbar.superscript")}
              >
                <FontAwesomeIcon icon={faSuperscript} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          </Group>
        ),
      },
      {
        id: "spacing",
        render: () => (
          <Group
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <Tooltip label={t("editorToolbar.horizontalSpace")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => insertText("\\hspace{length}")}
                aria-label={t("editorToolbar.horizontalSpace")}
              >
                <Text size="xs" fw={700} aria-hidden="true">
                  HS
                </Text>
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.verticalSpace")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => insertText("\\vspace{length}")}
                aria-label={t("editorToolbar.verticalSpace")}
              >
                <Text size="xs" fw={700} aria-hidden="true" >
                  VS
                </Text>
              </ActionIcon>
            </Tooltip>
          </Group>
        ),
      },
      {
        id: "links",
        render: () => (
          <Group
            gap={8}
            bg="var(--app-panel-bg)"
            p={8}
            style={{
              borderRadius: 4,
              flexShrink: 0,
              border: "1px solid var(--mantine-color-default-border)",
            }}
          >
            <Tooltip label={t("editorToolbar.link")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                onClick={() => wrapSelection("\\href{url}{", "}")}
                aria-label={t("editorToolbar.link")}
              >
                <FontAwesomeIcon icon={faLink} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t("editorToolbar.unlink")}>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray.5"
                disabled
                aria-disabled="true"
                aria-label={t("editorToolbar.unlink")}
              >
                <FontAwesomeIcon icon={faUnlink} aria-hidden="true" />
              </ActionIcon>
            </Tooltip>
          </Group>
        ),
      },
    ],
    [editor, t],
  );

  // --- Responsive Logic ---
  const { ref: containerRef, width: containerWidth } = useElementSize();
  const [groupWidths, setGroupWidths] = useState<number[]>([]);

  // NEW STATE: Track if we have finished measuring
  const [measurementsDone, setMeasurementsDone] = useState(false);

  const ghostRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Measure ghost elements
  useLayoutEffect(() => {
    // If we haven't measured yet, and we have refs
    if (!measurementsDone && ghostRefs.current.length > 0) {
      const widths = ghostRefs.current.map(
        (el) => el?.getBoundingClientRect().width || 0,
      );
      // Ensure we actually got ALL measurements (elements were rendered)
      if (
        widths.length === toolbarGroups.length &&
        widths.every((w) => w > 0)
      ) {
        setGroupWidths(widths);
        setMeasurementsDone(true);
      }
    }
  }, [toolbarGroups, measurementsDone]);

  // FALLBACK: Force measurement after a timeout if it never completes
  useLayoutEffect(() => {
    const timer = setTimeout(() => {
      if (!measurementsDone && ghostRefs.current.length > 0) {
        const widths = ghostRefs.current.map(
          (el) => el?.getBoundingClientRect().width || 0,
        );
        // Use whatever we have, even if some are 0
        setGroupWidths(widths);
        setMeasurementsDone(true);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [measurementsDone]);

  // If toolbar groups configuration changes fundamentally (rare), reset measurements
  useLayoutEffect(() => {
    setMeasurementsDone(false);
    setGroupWidths([]);
    ghostRefs.current = []; // Clear refs
  }, [toolbarGroups]);

  // Calculate Visible Count
  // Default to 0. If we haven't measured, we render nothing (except ghosts) to prevent flickering.
  // Once measured, we calculate.
  let visibleCount = 0;

  if (measurementsDone && groupWidths.length > 0) {
    if (containerWidth <= 0) {
      // If container width is 0 (hidden), we can't calculate.
      // Keep visibleCount = 0.
    } else {
      // Calculate how many fit
      const moreBtnWidth = 40;
      const gap = 8;
      let currentWidth = 0;

      for (let i = 0; i < groupWidths.length; i++) {
        const w = groupWidths[i];
        const isLastItem = i === groupWidths.length - 1;
        const gapSpace = i > 0 ? gap : 0;

        const widthWithItem = currentWidth + gapSpace + w;
        const requiredSpace = isLastItem
          ? widthWithItem
          : widthWithItem + gap + moreBtnWidth;

        if (requiredSpace <= containerWidth) {
          visibleCount++;
          currentWidth += gapSpace + w;
        } else {
          break;
        }
      }

      // SAFEGUARD: If nothing fits, but we have space, show at least the "Three Dots" menu.
      // visibleCount = 0 means "Show 0 groups", so all go to hidden. "More" button appears (if hidden > 0).
      // This is correct behavior for very narrow screens.
    }
  } else {
    if (!measurementsDone) {
      visibleCount = toolbarGroups.length;
    }
  }

  // FORCE RE-MEASURE ON RESIZE (Debounced)
  React.useEffect(() => {
    if (containerWidth > 0) {
      // Trigger a state update to force re-calc if needed, though render does it.
      // This is just to log or verify.
    }
  }, [containerWidth]);

  // Slicing logic
  const visibleGroups = toolbarGroups.slice(0, visibleCount);
  const hiddenGroups = !measurementsDone
    ? []
    : toolbarGroups.slice(visibleCount);

  return (
    <div ref={containerRef} style={{ width: "100%", overflow: "hidden" }}>
      <Group
        p={16}
        bg="var(--mantine-color-body)"
        gap={16}
        wrap="nowrap"
        style={{ borderBottom: "none", paddingBottom: "9px" }}
      >
        {visibleGroups.map((group) => (
          <React.Fragment key={group.id}>{group.render()}</React.Fragment>
        ))}

        {hiddenGroups.length > 0 && (
          <Menu
            shadow="md"
            width={220}
            position="bottom-end"
            trigger="click"
            openDelay={100}
            closeDelay={200}
          >
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                size="sm"
                color="gray"
                aria-label="More toolbar options"
                aria-haspopup="true"
                aria-expanded="false"
              >
                <FontAwesomeIcon icon={faEllipsisV} aria-hidden="true" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown
              bg="var(--mantine-color-default)"
              style={{
                border: "1px solid var(--mantine-color-default-border)",
              }}
            >
              {hiddenGroups.map((group) => (
                <Box
                  key={group.id}
                  p={8}
                  style={{
                    borderBottom:
                      "1px solid var(--mantine-color-default-border)",
                  }}
                >
                  {group.render()}
                </Box>
              ))}
            </Menu.Dropdown>
          </Menu>
        )}

        {/* Ghost Toolbar for Measurement - ONLY RENDER IF NOT MEASURED YET */}
        {!measurementsDone && (
          <div
            style={{
              position: "absolute",
              top: -9999,
              left: 0,
              visibility: "hidden",
              pointerEvents: "none",
              display: "flex",
              gap: 16,
              padding: 16,
            }}
            aria-hidden="true"
          >
            {toolbarGroups.map((group, i) => (
              <div
                key={group.id}
                ref={(el) => {
                  ghostRefs.current[i] = el;
                }}
              >
                {group.render()}
              </div>
            ))}
          </div>
        )}
      </Group>
    </div>
  );
});
