import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AUTO_PREAMBLE_ID,
  BUILTIN_PREAMBLES,
  savedPreambleOptions,
} from "../../data/preambles";
import { useDatabaseStore, type Resource } from "../../stores/databaseStore";

export function usePreambleOptions() {
  const { t } = useTranslation();
  const collections = useDatabaseStore((state) => state.collections);
  const loaded = useDatabaseStore((state) => state.allLoadedResources);
  const current = useDatabaseStore((state) => state.resources);
  const key = collections.map(({ name }) => name).sort().join("\0");
  const [revision, setRevision] = useState(0);
  const [catalog, setCatalog] = useState<{
    key: string;
    revision: number;
    rows?: Resource[];
  }>();
  const result = catalog?.key === key && catalog.revision === revision ? catalog : undefined;

  useEffect(() => {
    const refresh = () => setRevision((value) => value + 1);
    window.addEventListener("datatex:preamble-catalog-changed", refresh);
    return () => window.removeEventListener("datatex:preamble-catalog-changed", refresh);
  }, []);

  useEffect(() => {
    let active = true;
    const request = key
      ? invoke<Resource[]>("get_preamble_resources_cmd")
      : Promise.resolve([]);
    request.then(
      (rows) => { if (active) setCatalog({ key, revision, rows }); },
      () => { if (active) setCatalog({ key, revision }); },
    );
    return () => { active = false; };
  }, [key, revision]);

  const options = useMemo(() => [
    { value: AUTO_PREAMBLE_ID, label: t("preambles.autoLabel", { defaultValue: "Auto (fragment)" }) },
    ...BUILTIN_PREAMBLES.map(({ id, label }) => ({
      value: id,
      label: t(`preambles.templates.${id.slice("builtin:".length)}.label`, { defaultValue: label }),
    })),
    ...savedPreambleOptions(result?.rows ?? [...loaded, ...current]),
  ], [t, result, loaded, current]);

  return {
    options,
    status: !result ? "loading" : result.rows ? "ready" : "error",
    retry: () => setRevision((value) => value + 1),
  } as const;
}
