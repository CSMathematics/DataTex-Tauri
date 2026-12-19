import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  IconBulb,
  IconChevronRight,
  IconEye,
  IconTool,
} from "@tabler/icons-react";
import styles from "./ChatPanel.module.css";

export interface WorkLogEntry {
  kind: "thought" | "observation" | "tool";
  text: string;
}

interface WorkLogProps {
  entries: WorkLogEntry[];
  defaultOpen?: boolean;
}

const WorkLogComponent: React.FC<WorkLogProps> = ({
  entries,
  defaultOpen = false,
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(defaultOpen);

  if (entries.length === 0) return null;

  return (
    <div className={styles.workLog}>
      <button
        type="button"
        className={styles.workLogToggle}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <IconChevronRight
          size={13}
          className={`${styles.workLogChevron} ${
            open ? styles.workLogChevronOpen : ""
          }`}
          aria-hidden="true"
        />
        <span>{t("ai.workLog")}</span>
        <span>· {t("ai.workLogSteps", { count: entries.length })}</span>
      </button>

      {open && (
        <div className={styles.workLogBody}>
          {entries.map((entry, idx) => (
            <div key={idx} className={styles.workLogEntry}>
              {entry.kind === "thought" ? (
                <IconBulb
                  size={12}
                  className={styles.workLogEntryIcon}
                  aria-hidden="true"
                />
              ) : entry.kind === "tool" ? (
                <IconTool
                  size={12}
                  className={styles.workLogEntryIcon}
                  aria-hidden="true"
                />
              ) : (
                <IconEye
                  size={12}
                  className={styles.workLogEntryIcon}
                  aria-hidden="true"
                />
              )}
              <span className={styles.workLogEntryText}>{entry.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const WorkLog = React.memo(WorkLogComponent);
WorkLog.displayName = "WorkLog";
