import { ar, enUS, es, hi } from "date-fns/locale";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import arResources from "../locales/ar";
import en from "../locales/en";
import esResources from "../locales/es";
import hiResources from "../locales/hi";

export type AppLanguage = "es" | "en" | "hi" | "ar";

export const LANGUAGES: ReadonlyArray<{ id: AppLanguage; label: string }> = [
  { id: "en", label: "English" },
  { id: "es", label: "Español" },
  { id: "hi", label: "हिन्दी" },
  { id: "ar", label: "العربية" },
];

const LANGUAGE_KEY = "study-planner.language";
// English is always the first-run language, regardless of the OS locale.
const DEFAULT_LANGUAGE: AppLanguage = "en";

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // El idioma sigue funcionando aunque el navegador bloquee el almacenamiento.
  }
}

function isAppLanguage(value: string | null | undefined): value is AppLanguage {
  return value === "es" || value === "en" || value === "hi" || value === "ar";
}

export function normalizeLanguage(
  value: string | null | undefined,
): AppLanguage {
  return isAppLanguage(value) ? value : DEFAULT_LANGUAGE;
}

/** Indica si el usuario ya eligió un idioma en este dispositivo. */
export function hasStoredLanguage(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return isAppLanguage(readStorage(LANGUAGE_KEY));
}

export function readLanguage(): AppLanguage {
  if (typeof window === "undefined") {
    return DEFAULT_LANGUAGE;
  }
  return normalizeLanguage(readStorage(LANGUAGE_KEY));
}

const INTL_LOCALES: Record<AppLanguage, string> = {
  en: "en-US",
  es: "es-AR",
  hi: "hi-IN",
  ar: "ar",
};

const DATE_FNS_LOCALES = { en: enUS, es, hi, ar };

export function intlLocale(
  language: string | undefined = i18n.language,
): string {
  return INTL_LOCALES[normalizeLanguage(language)];
}

export function getDateFnsLocale(language: string | undefined = i18n.language) {
  return DATE_FNS_LOCALES[normalizeLanguage(language)];
}

export async function setAppLanguage(language: AppLanguage): Promise<void> {
  await i18n.changeLanguage(language);
}

function applyDocumentLanguage(language: AppLanguage) {
  if (typeof document !== "undefined") {
    document.documentElement.lang = language;
    // El árabe se escribe de derecha a izquierda; el resto, de izquierda a derecha.
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  }
}

const initialLanguage = readLanguage();

void i18n.use(initReactI18next).init({
  resources: {
    es: { translation: esResources },
    en: { translation: en },
    hi: { translation: hiResources },
    ar: { translation: arResources },
  },
  lng: initialLanguage,
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: ["es", "en", "hi", "ar"],
  load: "languageOnly",
  initAsync: false,
  interpolation: {
    escapeValue: false,
  },
  returnNull: false,
});

applyDocumentLanguage(initialLanguage);
writeStorage(LANGUAGE_KEY, initialLanguage);

i18n.on("languageChanged", (language) => {
  const normalized = normalizeLanguage(language);
  applyDocumentLanguage(normalized);
  writeStorage(LANGUAGE_KEY, normalized);
});

export { useTranslation } from "react-i18next";
export { i18n };
export default i18n;
