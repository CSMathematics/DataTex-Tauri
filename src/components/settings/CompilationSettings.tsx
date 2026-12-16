import React from "react";
import {
  Stack,
  Title,
  Text,
  Select,
  NumberInput,
  Switch,
  TextInput,
  Button,
} from "@mantine/core";
import { useTranslation } from "react-i18next";
import { CompilationSettings as ICompilationSettings } from "../../hooks/useSettings";
import { usePreambleOptions } from "../preambles/usePreambleOptions";
import { SettingGroup } from "./SettingGroup";

interface CompilationSettingsProps {
  settings: ICompilationSettings;
  onUpdate: <K extends keyof ICompilationSettings>(
    key: K,
    value: ICompilationSettings[K]
  ) => void;
  onManagePreambles?: () => void;
}

export const CompilationSettings: React.FC<CompilationSettingsProps> = ({
  settings,
  onUpdate,
  onManagePreambles,
}) => {
  const { t } = useTranslation();

  const { options, status } = usePreambleOptions();
  const currentPreamble = settings.defaultFilePreamble || "auto";
  const knownPreamble = options.some(({ value }) => value === currentPreamble);

  return (
    <Stack gap="md" maw={600}>
      <Title order={4}>{t("settings.compilation.title")}</Title>
      <Text size="sm" c="dimmed">
        {t("settings.compilation.description")}
      </Text>

      <SettingGroup
        title={t("settings.compilation.buildBehavior.title")}
        description={t("settings.compilation.buildBehavior.description")}
      >
        <Switch
          label={t("settings.compilation.buildBehavior.compileOnSave.label")}
          description={t(
            "settings.compilation.buildBehavior.compileOnSave.description"
          )}
          checked={settings.compileOnSave}
          onChange={(e) => onUpdate("compileOnSave", e.currentTarget.checked)}
        />

        <NumberInput
          label={t("settings.compilation.buildBehavior.timeout.label")}
          description={t(
            "settings.compilation.buildBehavior.timeout.description"
          )}
          value={settings.timeout}
          onChange={(val) => {
            const parsed = typeof val === "number" ? val : Number(val);
            if (val === "" || Number.isNaN(parsed)) return;
            onUpdate("timeout", parsed);
          }}
          min={30}
          max={300}
          suffix=" sec"
          disabled
        />
      </SettingGroup>

      <SettingGroup
        title={t("settings.compilation.outputDirectory.title")}
        description={t("settings.compilation.outputDirectory.description")}
      >
        <Select
          label={t("settings.compilation.outputDirectory.buildDirectory.label")}
          description={t(
            "settings.compilation.outputDirectory.buildDirectory.description"
          )}
          data={[
            {
              value: "source",
              label: t(
                "settings.compilation.outputDirectory.buildDirectory.source"
              ),
            },
            { value: "build", label: "./build" },
            { value: "output", label: "./output" },
            {
              value: "custom",
              label: t(
                "settings.compilation.outputDirectory.buildDirectory.custom"
              ),
            },
          ]}
          value={settings.buildDirectory}
          onChange={(val) => val && onUpdate("buildDirectory", val as any)}
          disabled
        />

        {settings.buildDirectory === "custom" && (
          <TextInput
            label={t(
              "settings.compilation.outputDirectory.customBuildPath.label"
            )}
            description={t(
              "settings.compilation.outputDirectory.customBuildPath.description"
            )}
            value={settings.customBuildPath}
            onChange={(e) => onUpdate("customBuildPath", e.currentTarget.value)}
            placeholder="./custom-build"
            disabled
          />
        )}

        <Switch
          label={t("settings.compilation.outputDirectory.cleanAuxFiles.label")}
          description={t(
            "settings.compilation.outputDirectory.cleanAuxFiles.description"
          )}
          checked={settings.cleanAuxFiles}
          onChange={(e) => onUpdate("cleanAuxFiles", e.currentTarget.checked)}
          disabled
        />
      </SettingGroup>

      <SettingGroup
        title={t("settings.compilation.preamble.title")}
        description={t("settings.compilation.preamble.description")}
      >
        <Select
          label={t("settings.compilation.preamble.label")}
          description={t("settings.compilation.preamble.description")}
          data={knownPreamble ? options : [{ value: currentPreamble, label: currentPreamble }, ...options]}
          error={!knownPreamble && status === "ready" ? t("preambles.missingSelection", { defaultValue: "Preamble unavailable" }) : undefined}
          value={currentPreamble}
          onChange={(val) => onUpdate("defaultFilePreamble", val || "auto")}
          searchable
        />
        {onManagePreambles && (
          <Button
            variant="light"
            size="xs"
            w="fit-content"
            onClick={onManagePreambles}
            data-preamble-entry="settings"
          >
            {t("settings.compilation.preamble.manage", {
              defaultValue: "Manage preambles…",
            })}
          </Button>
        )}
      </SettingGroup>

      <SettingGroup
        title={t("settings.compilation.errorHandling.title")}
        description={t("settings.compilation.errorHandling.description")}
      >
        <Switch
          label={t("settings.compilation.errorHandling.showLogOnError.label")}
          description={t(
            "settings.compilation.errorHandling.showLogOnError.description"
          )}
          checked={settings.showLogOnError}
          onChange={(e) => onUpdate("showLogOnError", e.currentTarget.checked)}
        />

        <NumberInput
          label={t("settings.compilation.errorHandling.maxErrors.label")}
          description={t(
            "settings.compilation.errorHandling.maxErrors.description"
          )}
          value={settings.maxErrors}
          onChange={(val) => {
            const parsed = typeof val === "number" ? val : Number(val);
            if (val === "" || Number.isNaN(parsed)) return;
            onUpdate("maxErrors", parsed);
          }}
          min={10}
          max={100}
        />
      </SettingGroup>
    </Stack>
  );
};
