import React from "react";
import { Menu, Tooltip } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faChevronDown,
  faDatabase,
  faExchangeAlt,
  faFilePdf,
  faPlay,
  faPlus,
  faStop,
  faTrash,
} from "@fortawesome/free-solid-svg-icons";
import classes from "./DocumentActions.module.css";

export interface DocumentCollection {
  name: string;
}

interface DocumentActionsProps {
  isTexFile: boolean;
  isCompiling?: boolean;
  selectedEngine: string;
  onCompile: () => void;
  onStopCompile?: () => void;
  onSelectEngine: (engine: string) => void;
  collection?: string;
  collections: DocumentCollection[];
  onAddToCollection: (collectionName: string) => void | Promise<void>;
  onRemoveFromCollection: () => void | Promise<void>;
  onMoveToCollection: (collectionName: string) => void | Promise<void>;
  showPdf?: boolean;
  onTogglePdf?: () => void;
}

const PRIMARY_ENGINES = [
  { id: "pdflatex", labelKey: "editorActionBar.enginePdfLaTeX" },
  { id: "xelatex", labelKey: "editorActionBar.engineXeLaTeX" },
  { id: "lualatex", labelKey: "editorActionBar.engineLuaLaTeX" },
  { id: "pythontex", labelKey: "editorActionBar.enginePythonTeX" },
];

const AUX_ENGINES = [
  { id: "latex", labelKey: "editorActionBar.engineLaTeX" },
  { id: "bibtex", labelKey: "editorActionBar.engineBibTeX" },
  { id: "biber", labelKey: "editorActionBar.engineBiber" },
];

interface EngineItemProps {
  id: string;
  labelKey: string;
  selected: boolean;
  onSelect: (engine: string) => void;
}

const EngineItem: React.FC<EngineItemProps> = ({
  id,
  labelKey,
  selected,
  onSelect,
}) => {
  const { t } = useTranslation();
  return (
    <Menu.Item
      onClick={() => onSelect(id)}
      fw={selected ? 700 : undefined}
      rightSection={
        selected ? <span className={classes.check}>✓</span> : undefined
      }
    >
      {t(labelKey)}
    </Menu.Item>
  );
};

export const DocumentActions: React.FC<DocumentActionsProps> = ({
  isTexFile,
  isCompiling = false,
  selectedEngine,
  onCompile,
  onStopCompile,
  onSelectEngine,
  collection,
  collections,
  onAddToCollection,
  onRemoveFromCollection,
  onMoveToCollection,
  showPdf,
  onTogglePdf,
}) => {
  const { t } = useTranslation();
  const isStoppable = isCompiling && Boolean(onStopCompile);
  const compileDisabled = !isTexFile || (isCompiling && !onStopCompile);

  const compileTooltip = !isTexFile
    ? t("documentActions.compileUnavailable")
    : isCompiling
      ? t("documentActions.compiling")
      : t("editorActionBar.compileTooltip", { engine: selectedEngine });

  const handleConfirmRemove = async () => {
    if (window.confirm(t("editorActionBar.confirmRemoveFromCollection"))) {
      await onRemoveFromCollection();
    }
  };

  return (
    <div className={classes.bar}>
      {/* Compile: filled split button, the primary action of the document */}
      <div className={`${classes.split} ${isStoppable ? classes.danger : ""}`}>
        <Tooltip label={compileTooltip} withArrow openDelay={400}>
          <span className={classes.slot}>
            <button
              type="button"
              className={classes.main}
              onClick={isStoppable ? onStopCompile : onCompile}
              disabled={compileDisabled}
              aria-label={t("editorActionBar.compileAria", {
                engine: selectedEngine,
              })}
            >
              <FontAwesomeIcon
                icon={isStoppable ? faStop : faPlay}
                className={classes.icon}
              />
              <span className={classes.label}>
                {isStoppable
                  ? t("documentActions.stop")
                  : t("documentActions.compile")}
              </span>
            </button>
          </span>
        </Tooltip>

        <Menu shadow="md" width={200} position="bottom-end" withinPortal>
          <Menu.Target>
            <button
              type="button"
              className={classes.arrow}
              disabled={compileDisabled}
              aria-label={t("editorActionBar.selectEngineAria")}
              aria-haspopup="menu"
            >
              <FontAwesomeIcon
                icon={faChevronDown}
                className={classes.arrowIcon}
              />
            </button>
          </Menu.Target>
          <Menu.Dropdown bg="var(--mantine-color-default)">
            <Menu.Label>{t("editorActionBar.selectEngineLabel")}</Menu.Label>
            {PRIMARY_ENGINES.map((engine) => (
              <EngineItem
                key={engine.id}
                id={engine.id}
                labelKey={engine.labelKey}
                selected={selectedEngine === engine.id}
                onSelect={onSelectEngine}
              />
            ))}
            <Menu.Divider />
            {AUX_ENGINES.map((engine) => (
              <EngineItem
                key={engine.id}
                id={engine.id}
                labelKey={engine.labelKey}
                selected={selectedEngine === engine.id}
                onSelect={onSelectEngine}
              />
            ))}
          </Menu.Dropdown>
        </Menu>
      </div>

      {/* Collection: one permanent slot, two states */}
      <Menu shadow="md" width={240} position="bottom-end" withinPortal>
        <Menu.Target>
          <button
            type="button"
            className={`${classes.menuButton} ${
              collection ? classes.secondaryActive : classes.secondary
            }`}
            aria-haspopup="menu"
            aria-label={
              collection
                ? t("editorActionBar.inCollectionAria", { collection })
                : t("editorActionBar.addToCollectionAria")
            }
          >
            <FontAwesomeIcon
              icon={collection ? faDatabase : faPlus}
              className={classes.icon}
            />
            <span className={classes.label}>
              {collection ?? t("documentActions.addToCollection")}
            </span>
            <FontAwesomeIcon
              icon={faChevronDown}
              className={classes.arrowIcon}
            />
          </button>
        </Menu.Target>
        <Menu.Dropdown
          bg="var(--mantine-color-default)"
          style={{
            border: "1px solid var(--mantine-color-default-border)",
          }}
        >
          {collection ? (
            <>
              <Menu.Label>
                {t("editorActionBar.collectionActionsLabel")}
              </Menu.Label>
              <Menu.Item
                color="red"
                leftSection={
                  <FontAwesomeIcon icon={faTrash} style={{ width: 12 }} />
                }
                onClick={handleConfirmRemove}
              >
                {t("editorActionBar.removeFromCollection")}
              </Menu.Item>
              <Menu.Divider />
              <Menu.Label>{t("editorActionBar.moveToLabel")}</Menu.Label>
              {collections
                .filter((item) => item.name !== collection)
                .map((item) => (
                  <Menu.Item
                    key={item.name}
                    leftSection={
                      <FontAwesomeIcon
                        icon={faExchangeAlt}
                        style={{ width: 12 }}
                      />
                    }
                    onClick={() => onMoveToCollection(item.name)}
                  >
                    {item.name}
                  </Menu.Item>
                ))}
            </>
          ) : (
            <>
              <Menu.Label>
                {t("editorActionBar.addToCollectionLabel")}
              </Menu.Label>
              {collections.length > 0 ? (
                collections.map((item) => (
                  <Menu.Item
                    key={item.name}
                    leftSection={
                      <FontAwesomeIcon icon={faDatabase} style={{ width: 12 }} />
                    }
                    onClick={() => onAddToCollection(item.name)}
                  >
                    {item.name}
                  </Menu.Item>
                ))
              ) : (
                <Menu.Item disabled>
                  {t("editorActionBar.noCollectionsFound")}
                </Menu.Item>
              )}
            </>
          )}
        </Menu.Dropdown>
      </Menu>

      {/* PDF preview toggle */}
      {onTogglePdf && (
        <Tooltip label={t("editorActionBar.togglePdfTooltip")}>
          <button
            type="button"
            className={`${classes.iconButton} ${
              showPdf ? classes.iconButtonActive : ""
            }`}
            onClick={onTogglePdf}
            aria-pressed={Boolean(showPdf)}
            aria-label={t("editorActionBar.togglePdfAria")}
          >
            <FontAwesomeIcon icon={faFilePdf} className={classes.icon} style={{ width: 22, height: 22 }} />
          </button>
        </Tooltip>
      )}
    </div>
  );
};
