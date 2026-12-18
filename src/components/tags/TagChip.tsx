import React from "react";
import { Badge } from "@mantine/core";

interface TagChipProps {
  name: string;
  color?: string | null;
  size?: "xs" | "sm" | "md";
  onClick?: (event: React.MouseEvent) => void;
  onRemove?: (event: React.MouseEvent) => void;
}

export const TagChip: React.FC<TagChipProps> = ({
  name,
  color,
  size = "xs",
  onClick,
  onRemove,
}) => {
  const hex = color || "#868e96";
  return (
    <Badge
      size={size}
      variant="light"
      radius="sm"
      onClick={
        onClick
          ? (event) => {
              event.stopPropagation();
              onClick(event);
            }
          : undefined
      }
      style={{
        backgroundColor: `${hex}22`,
        color: hex,
        border: `1px solid ${hex}55`,
        cursor: onClick ? "pointer" : undefined,
        textTransform: "none",
        maxWidth: 180,
      }}
      rightSection={
        onRemove ? (
          <span
            role="button"
            aria-label={`Remove ${name}`}
            onClick={(event) => {
              event.stopPropagation();
              onRemove(event);
            }}
            style={{ cursor: "pointer", fontWeight: 700, lineHeight: 1 }}
          >
            ×
          </span>
        ) : undefined
      }
    >
      {name}
    </Badge>
  );
};
