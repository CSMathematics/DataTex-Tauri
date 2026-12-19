import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Modal,
  Stack,
  TextInput,
  Textarea,
  Button,
  Group,
} from "@mantine/core";
import { useAIStore } from "../../stores/aiStore";
import { Agent } from "../../services/agentService";
import { v4 as uuidv4 } from "uuid";

interface AgentEditorProps {
  opened: boolean;
  onClose: () => void;
  agentToEdit?: Agent | null;
}

export const AgentEditor: React.FC<AgentEditorProps> = ({
  opened,
  onClose,
  agentToEdit,
}) => {
  const { t } = useTranslation();
  const createAgent = useAIStore((state) => state.createAgent);
  const updateAgent = useAIStore((state) => state.updateAgent);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [touchedName, setTouchedName] = useState(false);

  useEffect(() => {
    if (agentToEdit) {
      setName(agentToEdit.name);
      setDescription(agentToEdit.description);
      setSystemPrompt(agentToEdit.systemPrompt);
    } else {
      setName("");
      setDescription("");
      setSystemPrompt("");
    }
    setTouchedName(false);
  }, [agentToEdit, opened]);

  const nameError = !name.trim() && touchedName;
  const canSave = name.trim().length > 0;

  const handleSave = (e?: React.FormEvent) => {
    e?.preventDefault();
    setTouchedName(true);
    if (!canSave) return;

    const trimmedName = name.trim();
    const trimmedDescription = description.trim();
    const trimmedPrompt = systemPrompt.trim();

    if (agentToEdit) {
      updateAgent({
        ...agentToEdit,
        name: trimmedName,
        description: trimmedDescription,
        systemPrompt: trimmedPrompt,
      });
    } else {
      createAgent({
        id: uuidv4(),
        name: trimmedName,
        description: trimmedDescription,
        systemPrompt: trimmedPrompt,
      });
    }
    onClose();
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={agentToEdit ? t("ai.agentEditor.editTitle") : t("ai.agentEditor.createTitle")}
      size="lg"
      centered
    >
      <form onSubmit={handleSave} noValidate>
        <Stack gap="sm">
          <TextInput
            label={t("ai.agentEditor.name")}
            placeholder={t("ai.agentEditor.namePlaceholder")}
            value={name}
            onChange={(e) => {
              setName(e.currentTarget.value);
              if (!touchedName) setTouchedName(true);
            }}
            onBlur={() => setTouchedName(true)}
            error={
              nameError ? t("ai.agentEditor.nameRequired") : undefined
            }
            aria-required="true"
            required
            autoFocus
          />
          <TextInput
            label={t("ai.agentEditor.description")}
            placeholder={t("ai.agentEditor.descriptionPlaceholder")}
            value={description}
            onChange={(e) => setDescription(e.currentTarget.value)}
          />
          <Textarea
            label={t("ai.agentEditor.systemInstructions")}
            placeholder={t("ai.agentEditor.systemInstructionsPlaceholder")}
            minRows={6}
            autosize
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.currentTarget.value)}
            description={t("ai.agentEditor.systemInstructionsHint")}
          />
          <Group justify="flex-end" mt="xs" gap="xs">
            <Button variant="default" type="button" onClick={onClose}>
              {t("ai.cancel")}
            </Button>
            <Button type="submit" disabled={!canSave}>
              {t("ai.agentEditor.save")}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
};
