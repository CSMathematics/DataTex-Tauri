import React from "react";
import { Modal, Button, Group, Text, Stack, Divider } from "@mantine/core";
import { useTranslation } from "react-i18next";

interface TagConfirmModalProps {
  opened: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
  title: string;
  description: string;
  tagName: string;
  tagDetails: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  loading?: boolean;
}

export const TagConfirmModal: React.FC<TagConfirmModalProps> = ({
  opened,
  onClose,
  onConfirm,
  title,
  description,
  tagName,
  tagDetails,
  confirmLabel,
  cancelLabel,
  destructive = true,
  loading = false,
}) => {
  const { t } = useTranslation();

  return (
    <Modal
      opened={opened}
      onClose={loading ? () => undefined : onClose}
      title={title}
      centered
      size="md"
      trapFocus
      closeOnClickOutside={!loading}
      closeOnEscape={!loading}
      withCloseButton={!loading}
      overlayProps={{ opacity: 0.55 }}
    >
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          {description}
        </Text>

        <Divider label={t("tags.studio.tagDetails", { defaultValue: "Tag details" })} labelPosition="left" />

        <Stack gap="xs" style={{ paddingLeft: 8 }}>
          <Text size="sm">
            <strong>{t("tags.studio.name", { defaultValue: "Name" })}:</strong> {tagName}
          </Text>
          {tagDetails && <Text size="sm">{tagDetails}</Text>}
        </Stack>

        <Group justify="flex-end" mt="md">
          <Button variant="default" onClick={onClose} disabled={loading} autoFocus>
            {cancelLabel}
          </Button>
          <Button
            variant="filled"
            color={destructive ? "red" : "blue"}
            onClick={onConfirm}
            loading={loading}
            disabled={loading}
          >
            {confirmLabel}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};
