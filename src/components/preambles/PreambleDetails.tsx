import type { ReactNode } from "react";
import {
  Alert,
  Badge,
  Box,
  Button,
  Divider,
  Group,
  ScrollArea,
  Stack,
  Text,
  Tooltip,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCircleInfo,
  faCopy,
  faFileCode,
  faLock,
  faPen,
  faStar,
  faTrashCan,
  faWandMagicSparkles,
} from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";

import type { Resource } from "../../stores/databaseStore";
import type { PreambleEntry } from "./usePreambleLibrary";

export interface PreambleDetailsProps {
  entry: PreambleEntry | null;
  defaultPreambleId: string;
  defaultEngine: string;
  busy: boolean;
  activeFileResource: Resource | null;
  testPdf: string | null;
  onSetDefault: () => void;
  onDuplicate: () => void;
  onRename: () => void;
  onDelete: () => void;
  onAssign: () => void;
  onOpenResource: (resource: Resource) => void;
  onOpenTestPdf: () => void;
}

const basename = (path: string): string => path.split(/[\\/]/).pop() || path;

const resourceLabel = (resource: Resource): string =>
  resource.title?.trim() || basename(resource.path);

const Section = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => (
  <Box>
    <Text size="xs" fw={700} c="dimmed" tt="uppercase" mb={6}>
      {label}
    </Text>
    {children}
  </Box>
);

export const PreambleDetails = ({
  entry,
  defaultPreambleId,
  defaultEngine,
  busy,
  activeFileResource,
  testPdf,
  onSetDefault,
  onDuplicate,
  onRename,
  onDelete,
  onAssign,
  onOpenResource,
  onOpenTestPdf,
}: PreambleDetailsProps) => {
  const { t } = useTranslation();

  if (!entry) {
    return (
      <Box
        w={280}
        p="md"
        style={{
          flexShrink: 0,
          borderLeft: "1px solid var(--app-border-color)",
        }}
      >
        <Text size="xs" c="dimmed">
          {t("preambles.detailsPlaceholder", {
            defaultValue:
              "Details about the selected preamble appear here.",
          })}
        </Text>
      </Box>
    );
  }

  const isDefault = defaultPreambleId === entry.id;
  const isUser = entry.kind === "user";
  const canDuplicate = entry.kind !== "auto";

  return (
    <Box
      w={280}
      style={{
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        borderLeft: "1px solid var(--app-border-color)",
        background: "var(--app-bg)",
      }}
    >
      <ScrollArea style={{ flex: 1, minHeight: 0 }} type="hover" offsetScrollbars>
        <Stack gap="md" p="md">
          <Section label={t("preambles.details", { defaultValue: "Details" })}>
            <Stack gap={6}>
              <Group gap={6} wrap="nowrap">
                <Box c="dimmed" style={{ display: "flex" }}>
                  <FontAwesomeIcon
                    icon={
                      entry.kind === "auto"
                        ? faWandMagicSparkles
                        : entry.kind === "builtin"
                          ? faLock
                          : faFileCode
                    }
                  />
                </Box>
                <Text size="sm" fw={600} style={{ minWidth: 0 }} truncate>
                  {entry.label}
                </Text>
                {isDefault && (
                  <Badge size="xs" variant="light" color="yellow">
                    {t("preambles.default", { defaultValue: "Default" })}
                  </Badge>
                )}
              </Group>
              {entry.description && (
                <Text size="xs" c="dimmed">
                  {entry.description}
                </Text>
              )}
              {entry.kind === "auto" && (
                <Text size="xs" c="dimmed">
                  {t("preambles.autoDescription", {
                    defaultValue:
                      "Generated from the packages DataTeX detects for {{engine}}. It changes with the compilation engine.",
                    engine: defaultEngine,
                  })}
                </Text>
              )}
              {entry.kind === "builtin" && (
                <Text size="xs" c="dimmed">
                  {t("preambles.builtinDescription", {
                    defaultValue:
                      "A built-in template with engine lines added at compile time. Duplicate it to customize.",
                  })}
                </Text>
              )}
              {isUser && entry.path && (
                <Stack gap={2}>
                  <Text size="xs" c="dimmed">
                    {t("preambles.path", { defaultValue: "File" })}
                  </Text>
                  <Text
                    size="xs"
                    ff="monospace"
                    style={{ wordBreak: "break-all", userSelect: "text" }}
                    title={entry.path}
                  >
                    {entry.path}
                  </Text>
                </Stack>
              )}
              {isUser && entry.collection && (
                <Text size="xs" c="dimmed">
                  {t("preambles.collection", { defaultValue: "Collection" })}:{" "}
                  <Text span size="xs">
                    {entry.collection}
                  </Text>
                </Text>
              )}
              <Text size="xs" c="dimmed">
                {t("preambles.usedByCount", {
                  defaultValue: "Used by {{count}} file(s)",
                  count: entry.usageCount,
                })}
              </Text>
              {entry.usedBy.length > 0 && (
                <Stack gap={2}>
                  {entry.usedBy.slice(0, 8).map((resource) => (
                    <Text
                      key={resource.id}
                      size="xs"
                      c="blue"
                      style={{ cursor: "pointer", userSelect: "none" }}
                      truncate
                      title={resource.path}
                      onClick={() => onOpenResource(resource)}
                    >
                      {resourceLabel(resource)}
                    </Text>
                  ))}
                  {entry.usedBy.length > 8 && (
                    <Text size="xs" c="dimmed">
                      {t("preambles.moreFiles", {
                        defaultValue: "+{{count}} more",
                        count: entry.usedBy.length - 8,
                      })}
                    </Text>
                  )}
                </Stack>
              )}
            </Stack>
          </Section>

          <Divider />

          <Section label={t("preambles.actions", { defaultValue: "Actions" })}>
            <Stack gap={6}>
              <Button
                size="xs"
                variant={isDefault ? "light" : "default"}
                color={isDefault ? "yellow" : undefined}
                leftSection={<FontAwesomeIcon icon={faStar} />}
                onClick={onSetDefault}
                disabled={isDefault || busy}
              >
                {isDefault
                  ? t("preambles.isDefault", {
                      defaultValue: "Default for new files",
                    })
                  : t("preambles.setDefault", {
                      defaultValue: "Set as default",
                    })}
              </Button>

              <Tooltip
                label={t("preambles.assignHint", {
                  defaultValue:
                    "Open a document in the library to assign this preamble to it.",
                })}
                disabled={Boolean(activeFileResource)}
              >
                <Box>
                  <Button
                    size="xs"
                    variant="default"
                    fullWidth
                    leftSection={<FontAwesomeIcon icon={faFileCode} />}
                    onClick={onAssign}
                    disabled={!activeFileResource || busy}
                  >
                    {t("preambles.assign", {
                      defaultValue: "Assign to open file",
                    })}
                  </Button>
                </Box>
              </Tooltip>
              {activeFileResource && (
                <Text size="xs" c="dimmed" truncate title={activeFileResource.path}>
                  {resourceLabel(activeFileResource)}
                </Text>
              )}

              {canDuplicate && (
                <Button
                  size="xs"
                  variant="default"
                  leftSection={<FontAwesomeIcon icon={faCopy} />}
                  onClick={onDuplicate}
                  disabled={busy}
                >
                  {t("preambles.duplicate", { defaultValue: "Duplicate" })}
                </Button>
              )}

              {isUser && (
                <Button
                  size="xs"
                  variant="default"
                  leftSection={<FontAwesomeIcon icon={faPen} />}
                  onClick={onRename}
                  disabled={busy}
                >
                  {t("preambles.rename", { defaultValue: "Rename" })}
                </Button>
              )}

              {isUser && (
                <Button
                  size="xs"
                  variant="light"
                  color="red"
                  leftSection={<FontAwesomeIcon icon={faTrashCan} />}
                  onClick={onDelete}
                  disabled={busy}
                >
                  {t("preambles.delete", {
                    defaultValue: "Remove from library",
                  })}
                </Button>
              )}

              {testPdf && (
                <Button
                  size="xs"
                  variant="light"
                  color="green"
                  onClick={onOpenTestPdf}
                >
                  {t("preambles.openTestPdf", {
                    defaultValue: "Open test PDF",
                  })}
                </Button>
              )}
            </Stack>
          </Section>

          {entry.kind === "builtin" && (
            <Alert
              variant="light"
              color="blue"
              icon={<FontAwesomeIcon icon={faCircleInfo} />}
              p="xs"
            >
              <Text size="xs">
                {t("preambles.engineNotice", {
                  defaultValue:
                    "TeX engine lines are added automatically when a file compiles. The editor shows the template as written.",
                })}
              </Text>
            </Alert>
          )}
        </Stack>
      </ScrollArea>
    </Box>
  );
};
