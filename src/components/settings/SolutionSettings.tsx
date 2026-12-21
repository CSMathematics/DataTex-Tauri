import { Button, Group, Select, Stack, Switch, Text, Title } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { DEFAULT_SETTINGS, type SolutionSettings as Preferences } from "../../stores/settingsStore";
import { LayoutThumbnail } from "../workspace/LayoutSelector";
import { presets } from "../workspace/layoutPresets";
import { SettingGroup } from "./SettingGroup";

interface Props {
  settings: Preferences;
  globalCompileOnSave: boolean;
  onUpdate: (patch: Partial<Preferences>) => void;
}

export function SolutionSettings({ settings, globalCompileOnSave, onUpdate }: Props) {
  const { t } = useTranslation();
  const defaults = DEFAULT_SETTINGS.solutions;
  const layouts = Object.keys(presets.solution) as (keyof typeof presets.solution)[];
  const modes = ["inherit", "always", "never"] as const;
  const isDefault = (Object.keys(defaults) as (keyof Preferences)[])
    .every((key) => settings[key] === defaults[key]);

  return (
    <Stack gap="md" maw={600}>
      <Title order={4}>{t("settings.categories.solutions")}</Title>
      <SettingGroup title={t("settings.solutions.opening")}>
        <Select
          label={t("settings.solutions.layout")}
          description={t("settings.solutions.layoutHint")}
          allowDeselect={false}
          value={settings.initialLayout}
          data={[
            { value: "last", label: t("settings.solutions.last") },
            ...layouts.map((value) => ({ value, label: t(`workspace.presets.${value}`) })),
          ]}
          renderOption={({ option }) => {
            const preset = layouts.find((id) => id === option.value);
            return (
              <Group gap="sm" wrap="nowrap">
                {preset && <LayoutThumbnail layout={presets.solution[preset]} />}
                <Text size="sm">{option.label}</Text>
              </Group>
            );
          }}
          onChange={(value) => {
            const initialLayout = value === "last" ? value : layouts.find((id) => id === value);
            if (initialLayout) onUpdate({ initialLayout });
          }}
        />
        <Switch
          label={t("settings.solutions.lock")}
          description={t("settings.solutions.lockHint")}
          checked={settings.lockSource}
          onChange={(event) => onUpdate({ lockSource: event.currentTarget.checked })}
        />
      </SettingGroup>
      <SettingGroup title={t("settings.solutions.saving")}>
        <Switch
          label={t("solution.copyTags")}
          description={t("settings.solutions.tagsHint")}
          checked={settings.copyTags}
          onChange={(event) => onUpdate({ copyTags: event.currentTarget.checked })}
        />
        <Select
          label={t("settings.solutions.compile")}
          allowDeselect={false}
          value={settings.compileOnSave}
          data={modes.map((value) => ({
            value,
            label: value === "inherit"
              ? t(globalCompileOnSave ? "settings.solutions.inheritOn" : "settings.solutions.inheritOff")
              : t(`settings.solutions.${value}`),
          }))}
          onChange={(value) => {
            const compileOnSave = modes.find((id) => id === value);
            if (compileOnSave) onUpdate({ compileOnSave });
          }}
        />
        <Switch
          label={t("settings.solutions.showPdf")}
          description={t("settings.solutions.pdfHint")}
          checked={settings.showPdf}
          onChange={(event) => onUpdate({ showPdf: event.currentTarget.checked })}
        />
      </SettingGroup>
      <Button variant="default" w="fit-content" disabled={isDefault} onClick={() => onUpdate(defaults)}>
        {t("settings.solutions.reset")}
      </Button>
    </Stack>
  );
}
