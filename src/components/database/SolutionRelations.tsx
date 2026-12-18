import { Badge, Button, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconChevronRight, IconStarFilled } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import type { Resource } from "../../stores/databaseStore";
import { solutionInfo, solutionStatus, type OpenSolution } from "./solutionLinks";
import styles from "../workspace/WorkspaceLayout.module.css";

export function SolutionRelations({ resource, onOpen, activeId }: {
  resource: Resource;
  onOpen: OpenSolution;
  activeId?: string;
}) {
  const { t } = useTranslation();
  const { answer, active, final, owned, preferred } = solutionInfo(resource);
  if (resource.kind !== "file" || !/\.tex$/i.test(resource.path)) return null;
  if (answer) return (
    <Stack gap={4}>
      <Text size="xs" fw={600}>{t("workspace.pair.source")}</Text>
      <Button variant="light" size="xs" justify="space-between" title={answer.sourcePath}
        rightSection={<IconChevronRight size={14} />}
        onClick={() => onOpen(answer.sourcePath, answer.id)}>
        {answer.sourcePath.split(/[/\\]/).pop()}
      </Button>
    </Stack>
  );
  const isProof = ["theorem", "lemma", "proposition"].includes(resource.metadata?.fileTypeId);
  const label = isProof ? t("solution.proofs") : t("solution.solutions");
  return (
    <Stack gap={4} component="section" aria-label={label}>
      <Group justify="space-between" gap="xs">
        <Text size="sm" fw={600}>{label}</Text>
        <Button size="compact-xs" variant="subtle"
          onClick={() => onOpen(resource.path, (preferred ?? final[0] ?? active[0])?.id)}>
          {t(owned.length ? "solution.manage" : "solution.enter")}
        </Button>
      </Group>
      {!!owned.length && <Text size="xs" c="dimmed">
        {t("solution.totals", { final: final.length, drafts: active.length - final.length, archived: owned.length - active.length })}
      </Text>}
      {owned.map((item) => (
        <Group key={item.id} wrap="nowrap" gap={4} className={styles.solutionRow}>
          <UnstyledButton className={styles.solutionName} title={item.path}
            aria-current={activeId === item.id ? "true" : undefined}
            onClick={() => onOpen(item.sourcePath, item.id)}>
            <Group gap={6} wrap="nowrap">
              {item.preferred && <IconStarFilled size={14} aria-label={t("solution.preferred")} />}
              <Text size="sm" truncate flex={1}>
                {item.title || `${t(`solution.${item.kind}`)} ${item.number}`}
              </Text>
              <Badge size="sm" color={item.archived ? "gray" : item.finalized ? "teal" : "blue"} variant="light">
                {t(`solution.${solutionStatus(item)}`)}
              </Badge>
            </Group>
            <Text size="xs" c="dimmed" truncate>{item.method || item.path.split(/[/\\]/).pop()}</Text>
          </UnstyledButton>
        </Group>
      ))}
    </Stack>
  );
}
