import React from "react";
import { Stack, Tooltip, UnstyledButton } from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faPlus,
  faEquals,
  faArrowRight,
  faCode,
  faFont,
  faCalculator,
  faQuoteRight,
  faFlag,
  faStar,
} from "@fortawesome/free-solid-svg-icons";
import { IconAlphabetCyrillic } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { SymbolCategory } from "../wizards/preamble/SymbolDB";

interface SymbolSidebarProps {
  activeCategory: SymbolCategory | null;
  onSelectCategory: (category: SymbolCategory | null) => void;
}

const CATEGORIES: {
  id: SymbolCategory;
  icon: any;
  labelKey: string;
  label: string;
}[] = [
  {
    id: "operators",
    icon: faPlus,
    labelKey: "operators",
    label: "Operators",
  },
  {
    id: "relations",
    icon: faEquals,
    labelKey: "relations",
    label: "Relations",
  },
  { id: "arrows", icon: faArrowRight, labelKey: "arrows", label: "Arrows" },
  {
    id: "delimiters",
    icon: faCode,
    labelKey: "delimiters",
    label: "Delimiters",
  },
  { id: "greek", icon: faFont, labelKey: "greek", label: "Greek" },
  {
    id: "cyrillic",
    icon: IconAlphabetCyrillic,
    labelKey: "cyrillic",
    label: "Cyrillic",
  },
  {
    id: "misc",
    icon: faCalculator,
    labelKey: "miscMath",
    label: "Miscellaneous math",
  },
  {
    id: "misc_text",
    icon: faQuoteRight,
    labelKey: "miscText",
    label: "Miscellaneous text",
  },
  {
    id: "fontawesome",
    icon: faFlag,
    labelKey: "fontAwesome",
    label: "Font Awesome",
  },
  { id: "special", icon: faStar, labelKey: "special", label: "Special" },
];

export const SymbolSidebar = React.memo<SymbolSidebarProps>(
  ({ activeCategory, onSelectCategory }) => {
    const { t } = useTranslation();

    return (
      <Stack
        w={40}
        h="100%"
        gap={0}
        bg="var(--app-sidebar-bg)"
        align="center"
        style={{
          borderRight: "1px solid var(--mantine-color-default-border)",
          zIndex: 10,
        }}
      >
        {CATEGORIES.map((cat) => {
          const label = t(`sidebar.symbolCategories.${cat.labelKey}`, {
            defaultValue: cat.label,
          });
          return (
            <Tooltip key={cat.id} label={label} position="right" withArrow>
              <UnstyledButton
                type="button"
                className="symbol-sidebar-category"
                aria-label={label}
                aria-pressed={activeCategory === cat.id}
                onClick={() =>
                  onSelectCategory(activeCategory === cat.id ? null : cat.id)
                }
                style={{
                  width: 40,
                  height: 40,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor:
                    activeCategory === cat.id
                      ? "var(--app-accent-color-dimmed)"
                      : "transparent",
                  color:
                    activeCategory === cat.id
                      ? "var(--app-accent-color)"
                      : "var(--mantine-color-gray-5)",
                  transition: "background-color 0.2s, color 0.2s",
                }}
              >
                {cat.id !== "cyrillic" ? (
                  <FontAwesomeIcon
                    icon={cat.icon}
                    aria-hidden="true"
                    style={{ width: 16, height: 16 }}
                  />
                ) : (
                  <cat.icon aria-hidden="true" />
                )}
              </UnstyledButton>
            </Tooltip>
          );
        })}
      </Stack>
    );
  }
);
