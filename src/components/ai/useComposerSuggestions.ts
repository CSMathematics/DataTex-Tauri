import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Resource } from "../../stores/databaseStore";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useAIAssetsStore } from "../../stores/aiAssetsStore";
import type { PromptCommandDefinition, SkillDefinition } from "../../services/ai/aiAssets";
import { BUILT_IN_COMMANDS } from "../../services/ai/builtInCommands";
import type { ComposerTrigger } from "../../services/ai/composerTriggers";
import {
  filterDatabaseResources,
  loadDatabaseResources,
  searchDatabaseResourceContent,
  toDatabaseSuggestion,
  type DatabaseSuggestion,
} from "../../services/ai/databaseMentions";
import { bestTextMatch } from "../../services/ai/fuzzyMatch";
import type {
  ComposerSuggestion,
  ComposerSuggestionGroup,
} from "./ComposerSuggestions";

interface UseComposerSuggestionsOptions {
  trigger: ComposerTrigger | null;
  attachedResourceIds: string[];
  attachedSkillIds: string[];
}

interface ComposerSuggestionsResult {
  groups: ComposerSuggestionGroup[];
  loading: boolean;
  emptyLabel?: string;
}

export function useComposerSuggestions({
  trigger,
  attachedResourceIds,
  attachedSkillIds,
}: UseComposerSuggestionsOptions): ComposerSuggestionsResult {
  const { t } = useTranslation();
  const skills = useAIAssetsStore((state) => state.skills);
  const commands = useAIAssetsStore((state) => state.commands);
  const assetsLoaded = useAIAssetsStore((state) => state.loaded);
  const assetsLoading = useAIAssetsStore((state) => state.loading);
  const ensureAssetsLoaded = useAIAssetsStore((state) => state.ensureLoaded);
  const collectionsKey = useDatabaseStore((state) =>
    state.collections.map((collection) => collection.name).join("|"),
  );

  const [resources, setResources] = useState<Resource[]>([]);
  const [resourcesLoading, setResourcesLoading] = useState(false);
  const [contentMatches, setContentMatches] = useState<DatabaseSuggestion[]>(
    [],
  );
  const [contentLoading, setContentLoading] = useState(false);

  const triggerType = trigger?.type ?? null;
  const mentionQuery = trigger?.type === "mention" ? trigger.query : null;

  useEffect(() => {
    if (triggerType !== "mention") return;
    let cancelled = false;
    setResourcesLoading(true);
    loadDatabaseResources()
      .then((rows) => {
        if (!cancelled) setResources(rows);
      })
      .catch(() => {
        // Suggestions simply stay limited to cached entries when unavailable.
      })
      .finally(() => {
        if (!cancelled) setResourcesLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Reload when the open collections change while the mention menu is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triggerType, collectionsKey]);

  useEffect(() => {
    if (mentionQuery === null) {
      setContentMatches([]);
      setContentLoading(false);
      return;
    }
    const query = mentionQuery.trim();
    setContentMatches([]);
    if (query.length < 2) {
      setContentLoading(false);
      return;
    }
    let cancelled = false;
    setContentLoading(true);
    const timer = setTimeout(() => {
      void searchDatabaseResourceContent(query, 20).then((matches) => {
        if (cancelled) return;
        setContentMatches(matches);
        setContentLoading(false);
      });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mentionQuery]);

  useEffect(() => {
    if (triggerType !== "slash") return;
    void ensureAssetsLoaded();
  }, [triggerType, ensureAssetsLoaded]);

  return useMemo(() => {
    if (!trigger) {
      return { groups: [], loading: false, emptyLabel: undefined };
    }

    if (trigger.type === "mention") {
      const query = trigger.query.trim();
      const local = filterDatabaseResources(resources, query, 30).filter(
        (item) => !attachedResourceIds.includes(item.resourceId),
      );
      const byId = new Map<string, DatabaseSuggestion>();
      for (const item of local) {
        const key = item.resourceId || item.path;
        if (key) byId.set(key, { ...item });
      }
      const resourceById = new Map(resources.map((resource) => [resource.id, resource]));
      for (const match of contentMatches) {
        const key = match.resourceId || match.path;
        if (!key || attachedResourceIds.includes(match.resourceId)) continue;
        const existing = byId.get(key);
        if (existing) {
          if (!existing.snippet && match.snippet) existing.snippet = match.snippet;
          continue;
        }
        const resource = match.resourceId
          ? resourceById.get(match.resourceId)
          : undefined;
        if (resource) {
          byId.set(key, {
            ...toDatabaseSuggestion(resource),
            snippet: match.snippet,
          });
        } else {
          byId.set(key, match);
        }
      }
      const items: ComposerSuggestion[] = Array.from(byId.values())
        .slice(0, 30)
        .map((suggestion) => ({
          key: `resource:${suggestion.resourceId || suggestion.path}`,
          type: "resource",
          id: suggestion.resourceId || suggestion.path,
          title: suggestion.title,
          snippet: suggestion.snippet,
          meta: [suggestion.collection, suggestion.path]
            .filter(Boolean)
            .join(" · "),
          resource: suggestion,
        }));
      return {
        groups:
          items.length > 0
            ? [{ type: "resource" as const, items }]
            : [],
        loading: resourcesLoading || contentLoading,
        emptyLabel: t("ai.composer.suggestions.noFiles"),
      };
    }

    const query = trigger.query.trim();
    const commandItems: ComposerSuggestion[] = [];
    const customCommands = commands
      .map((command) => ({
        command,
        score: bestTextMatch(query, [
          command.id,
          command.name,
          command.description,
        ]),
      }))
      .filter(
        (entry): entry is { command: PromptCommandDefinition; score: number } =>
          entry.score !== null,
      )
      .sort(
        (a, b) =>
          a.score - b.score || a.command.name.localeCompare(b.command.name),
      );
    for (const { command } of customCommands) {
      commandItems.push({
        key: `command:${command.id}`,
        type: "command",
        id: command.id,
        title: `/${command.id}`,
        description: command.description || undefined,
        hint: command.argumentHint
          ? t("ai.composer.suggestions.argumentsHint", {
              hint: command.argumentHint,
            })
          : undefined,
        source: command.source,
        command,
      });
    }
    const builtIns = BUILT_IN_COMMANDS.map((definition, order) => ({
      definition,
      order,
      score: bestTextMatch(query, [
        definition.name,
        t(definition.descriptionKey),
      ]),
    }))
      .filter(
        (entry): entry is {
          definition: (typeof BUILT_IN_COMMANDS)[number];
          order: number;
          score: number;
        } => entry.score !== null,
      )
      .sort((a, b) => (query ? a.score - b.score : a.order - b.order));
    for (const { definition } of builtIns) {
      commandItems.push({
        key: `builtin:${definition.id}`,
        type: "builtin",
        id: definition.id,
        title: `/${definition.name}`,
        description: t(definition.descriptionKey),
        builtinId: definition.id,
      });
    }

    const skillItems: ComposerSuggestion[] = skills
      .filter((skill) => !attachedSkillIds.includes(skill.id))
      .map((skill) => ({
        skill,
        score: bestTextMatch(query, [
          skill.id,
          skill.name,
          skill.description,
        ]),
      }))
      .filter(
        (entry): entry is { skill: SkillDefinition; score: number } =>
          entry.score !== null,
      )
      .sort(
        (a, b) =>
          a.score - b.score || a.skill.name.localeCompare(b.skill.name),
      )
      .map(({ skill }) => ({
        key: `skill:${skill.id}`,
        type: "skill",
        id: skill.id,
        title: skill.name,
        description: skill.description || undefined,
        source: skill.source,
        skill,
      }));

    const groups: ComposerSuggestionGroup[] = [];
    if (commandItems.length > 0) {
      groups.push({ type: "command", items: commandItems });
    }
    if (skillItems.length > 0) {
      groups.push({ type: "skill", items: skillItems });
    }
    return {
      groups,
      loading: !assetsLoaded || assetsLoading,
      emptyLabel: t("ai.composer.suggestions.noCommands"),
    };
  }, [
    trigger,
    resources,
    contentMatches,
    resourcesLoading,
    contentLoading,
    commands,
    skills,
    attachedResourceIds,
    attachedSkillIds,
    assetsLoaded,
    assetsLoading,
    t,
  ]);
}
