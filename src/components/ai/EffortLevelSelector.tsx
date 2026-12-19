import React from "react";
import { useTranslation } from "react-i18next";
import type { EffortLevel } from "../../services/aiProviders";
import styles from "./EffortLevelSelector.module.css";

interface EffortLevelSelectorProps {
  levels: EffortLevel[];
  value: EffortLevel;
  onChange: (level: EffortLevel) => void;
  ariaLabel?: string;
}

export const EffortLevelSelector: React.FC<EffortLevelSelectorProps> = ({
  levels,
  value,
  onChange,
  ariaLabel,
}) => {
  const { t } = useTranslation();

  return (
    <div
      className={styles.group}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {levels.map((level) => {
        const selected = level === value;
        return (
          <button
            key={level}
            type="button"
            role="radio"
            aria-checked={selected}
            className={`${styles.option} ${
              selected ? styles.optionSelected : ""
            }`}
            onClick={() => onChange(level)}
          >
            {t(`ai.effort.${level}`)}
          </button>
        );
      })}
    </div>
  );
};
