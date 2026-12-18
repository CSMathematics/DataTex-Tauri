import React from "react";
import {
  IconBolt,
  IconBrain,
  IconBrandGoogle,
  IconBrandOpenai,
  IconBrandX,
  IconCpu,
  IconMessageChatbot,
  IconPlugConnected,
  IconRoute,
  IconServer,
  IconWind,
} from "@tabler/icons-react";

interface ProviderIconProps {
  providerId: string;
  size?: number;
}

export const ProviderIcon: React.FC<ProviderIconProps> = ({
  providerId,
  size = 16,
}) => {
  switch (providerId) {
    case "openai":
      return <IconBrandOpenai size={size} aria-hidden="true" />;
    case "gemini":
      return <IconBrandGoogle size={size} aria-hidden="true" />;
    case "anthropic":
      return <IconMessageChatbot size={size} aria-hidden="true" />;
    case "openrouter":
      return <IconRoute size={size} aria-hidden="true" />;
    case "groq":
      return <IconBolt size={size} aria-hidden="true" />;
    case "mistral":
      return <IconWind size={size} aria-hidden="true" />;
    case "deepseek":
      return <IconBrain size={size} aria-hidden="true" />;
    case "xai":
      return <IconBrandX size={size} aria-hidden="true" />;
    case "ollama":
      return <IconServer size={size} aria-hidden="true" />;
    case "custom":
      return <IconPlugConnected size={size} aria-hidden="true" />;
    case "mock":
      return <IconCpu size={size} aria-hidden="true" />;
    default:
      return <IconPlugConnected size={size} aria-hidden="true" />;
  }
};
