import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@mantine/core";
import { IconCheck, IconCpu, IconPlugConnected } from "@tabler/icons-react";
import { useAIStore } from "../../../stores/aiStore";
import styles from "./AISettingsPanel.module.css";

export const DeveloperSettings: React.FC = () => {
  const { t } = useTranslation();
  const provider = useAIStore((state) => state.provider);
  const setProvider = useAIStore((state) => state.setProvider);
  const [notice, setNotice] = useState(false);
  const isMockActive = provider === "mock";

  return (
    <>
      <div className={styles.card}>
        <div className={styles.detailHero}>
          <span className={styles.detailIcon}>
            <IconCpu size={18} aria-hidden="true" />
          </span>
          <div className={styles.detailText}>
            <span className={styles.detailName}>{t("ai.provider.mock")}</span>
            <span className={styles.detailDesc}>
              {t("ai.settings.providerInfo.mock")}
            </span>
          </div>
        </div>
        <div className={styles.notice}>
          <span>{t("ai.settings.mockHint")}</span>
        </div>
        <Button
          size="xs"
          variant={isMockActive ? "light" : "filled"}
          leftSection={
            isMockActive ? <IconCheck size={14} /> : <IconPlugConnected size={14} />
          }
          disabled={isMockActive}
          onClick={() => {
            setProvider("mock");
            setNotice(true);
          }}
        >
          {isMockActive
            ? t("ai.settings.providerDetail.mockActive")
            : t("ai.settings.providerDetail.activateMock")}
        </Button>
        {notice && isMockActive && (
          <div className={`${styles.statusLine} ${styles.statusSuccess}`} role="status">
            <IconCheck size={13} className={styles.statusIcon} aria-hidden="true" />
            <span>{t("ai.settings.providerDetail.mockEnabled")}</span>
          </div>
        )}
      </div>
    </>
  );
};
