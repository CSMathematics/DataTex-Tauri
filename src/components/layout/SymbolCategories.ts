import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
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
import type { SymbolCategory } from "../wizards/preamble/SymbolDB";

/**
 * One tab of the symbol panel. `labelKey` resolves against
 * `sidebar.symbolCategories.*`; `label` is the English fallback.
 */
export interface SymbolCategoryEntry {
  id: SymbolCategory;
  icon: IconDefinition | typeof IconAlphabetCyrillic;
  labelKey: string;
  label: string;
}

export const SYMBOL_CATEGORIES: SymbolCategoryEntry[] = [
  // Greek is first: it is the category most documents start with.
  { id: "greek", icon: faFont, labelKey: "greek", label: "Greek" },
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

/** Tabler icon components are rendered as components, not via FontAwesome. */
export const isTablerSymbolIcon = (
  icon: SymbolCategoryEntry["icon"],
): icon is typeof IconAlphabetCyrillic => icon === IconAlphabetCyrillic;
