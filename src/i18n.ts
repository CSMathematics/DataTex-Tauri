import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import { getCurrentWindow } from "@tauri-apps/api/window";

import enHelpers from "./locales/en/translation.json";
import elHelpers from "./locales/el/translation.json";
import itHelpers from "./locales/it/translation.json";
import frHelpers from "./locales/fr/translation.json";
import deHelpers from "./locales/de/translation.json";
import esHelpers from "./locales/es/translation.json";
import zhCNHelpers from "./locales/zh-CN/translation.json";
import ptHelpers from "./locales/pt/translation.json";
import ruHelpers from "./locales/ru/translation.json";
import jaHelpers from "./locales/ja/translation.json";

const readStoredLanguage = (): string | undefined => {
  try {
    if (typeof window === "undefined" || !window.localStorage) return undefined;
    const raw = window.localStorage.getItem("app-settings-store");
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    const language = parsed?.state?.settings?.general?.language;
    return typeof language === "string" && language ? language : undefined;
  } catch {
    return undefined;
  }
};

const storedLanguage = readStoredLanguage();

// Initialize i18next
i18n
  // detect user language
  // learn more: https://github.com/i18next/i18next-browser-languagedetector
  .use(LanguageDetector)
  // pass the i18n instance to react-i18next.
  .use(initReactI18next)
  // init i18next
  // for all options read: https://www.i18next.com/overview/configuration-options
  .init({
    debug: true,
    ...(storedLanguage ? { lng: storedLanguage } : {}),
    fallbackLng: "en",
    // Locale folders use an upper-case region segment ("zh-CN"). i18next lower
    // cases the resource keys on lookup, so declare them as bundled instead of
    // relying on i18next's per-language warning flush at load time.
    supportedLngs: [
      "en",
      "el",
      "it",
      "fr",
      "de",
      "es",
      "zh-CN",
      "pt",
      "ru",
      "ja",
    ],
    nonExplicitSupportedLngs: true,
    interpolation: {
      escapeValue: false, // not needed for react as it escapes by default
    },
    resources: {
      en: {
        translation: enHelpers,
      },
      el: {
        translation: elHelpers,
      },
      it: {
        translation: itHelpers,
      },
      fr: {
        translation: frHelpers,
      },
      de: {
        translation: deHelpers,
      },
      es: {
        translation: esHelpers,
      },
      "zh-CN": {
        translation: zhCNHelpers,
      },
      pt: {
        translation: ptHelpers,
      },
      ru: {
        translation: ruHelpers,
      },
      ja: {
        translation: jaHelpers,
      },
    },
  });

export default i18n;

/**
 * Switches the whole application window in and out of full screen. Calls the
 * native Tauri window when available; returns whether the call succeeded so
 * the caller can fall back to its in-app focus mode (browser preview, tests).
 */
export const setAppFullscreen = async (enabled: boolean): Promise<boolean> => {
  try {
    const appWindow = getCurrentWindow();
    await appWindow.setFullscreen(enabled);
    return true;
  } catch {
    return false;
  }
};
