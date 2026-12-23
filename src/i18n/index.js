// Interface translations. The English text in the code is the key: t("Live attacks") returns it
// unchanged in English and looks it up in src/i18n/<language>.json for every other language.
// {name} placeholders are filled from the second argument: t("{count} IPs", { count: 3 }).
// Adding a language = one JSON file here plus an entry in LANGUAGES.

export const LANGUAGE_STORAGE_KEY = "crowdsec-map-language";

// English is built in; the files are loaded on demand.
export const LANGUAGES = [
  ["en", "English"],
  ["de", "Deutsch"]
];

const loaders = {
  de: () => import("./de.json")
};

let dictionary = {};
let active = "en";

export function readStoredLanguage() {
  try {
    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return stored === "en" || stored === "de" ? stored : "auto";
  } catch {
    return "auto";
  }
}

export function resolveLanguage(choice, browserLanguages = typeof navigator === "undefined" ? [] : navigator.languages || [navigator.language]) {
  if (choice && choice !== "auto") return loaders[choice] || choice === "en" ? choice : "en";
  for (const entry of browserLanguages) {
    const code = String(entry || "").slice(0, 2).toLowerCase();
    if (code === "en") return "en";
    if (loaders[code]) return code;
  }
  return "en";
}

// Called once before the first render.
export async function initI18n() {
  active = resolveLanguage(readStoredLanguage());
  if (loaders[active]) {
    try {
      dictionary = (await loaders[active]()).default;
    } catch {
      active = "en";
      dictionary = {};
    }
  }
  if (typeof document !== "undefined") document.documentElement.lang = active;
}

export function activeLanguage() {
  return active;
}

// Locale for dates and numbers (Swiss variants, like the rest of the app).
export function activeLocale() {
  return active === "de" ? "de-CH" : undefined;
}

// A language change reloads the page: every text is looked up fresh, no state is half translated.
export function setLanguage(choice) {
  try {
    if (choice === "auto") window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    else window.localStorage.setItem(LANGUAGE_STORAGE_KEY, choice);
  } catch {
    // storage unavailable: the choice will not stick
  }
  window.location.reload();
}

export function t(text, values) {
  const translated = Object.hasOwn(dictionary, text) ? dictionary[text] : text;
  if (!values) return translated;
  return translated.replace(/\{(\w+)\}/g, (match, name) => (name in values ? String(values[name]) : match));
}

// Plural: picks the singular or plural English text by count, then translates it like t().
export function tp(one, other, count, values = {}) {
  return t(count === 1 ? one : other, { count, ...values });
}
