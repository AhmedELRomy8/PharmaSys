export type Preferences = {
  language: "en" | "ar";
  receiptLanguage: "en" | "ar";
  theme: "light" | "dark";
  compactSettings: boolean;
  receiptPrinter: string;
  autoPrintReceipt: boolean;
  labelPrinter: string;
  receiptSize: "80" | "58" | "A4";
  labelSize: "50x30" | "40x30" | "60x40" | "A4";
};
const defaults: Preferences = {
  language: "en",
  receiptLanguage: "en",
  theme: "dark",
  compactSettings: false,
  receiptPrinter: "",
  autoPrintReceipt: false,
  labelPrinter: "",
  receiptSize: "80",
  labelSize: "A4",
};
const key = "pharmasys.station.v1";
function load(): Preferences {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "{}");
    return {
      language: raw.language === "ar" ? "ar" : "en",
      receiptLanguage: (raw.receiptLanguage ?? raw.language) === "ar" ? "ar" : "en",
      theme: raw.theme === "light" ? "light" : "dark",
      compactSettings: raw.compactSettings === true,
      receiptPrinter:
        typeof raw.receiptPrinter === "string" ? raw.receiptPrinter : "",
      autoPrintReceipt: raw.autoPrintReceipt === true,
      labelPrinter:
        typeof raw.labelPrinter === "string" ? raw.labelPrinter : "",
      receiptSize: ["58", "80", "A4"].includes(raw.receiptSize)
        ? raw.receiptSize
        : defaults.receiptSize,
      labelSize: ["50x30", "40x30", "60x40", "A4"].includes(raw.labelSize)
        ? raw.labelSize
        : defaults.labelSize,
    };
  } catch {
    return { ...defaults };
  }
}
export let prefs = load();

// Keep the language, month names and currency local while using 0–9 in both languages.
export function locale(language = prefs.language) {
  return language === "ar" ? "ar-EG-u-nu-latn" : "en-EG-u-nu-latn";
}

function apply() {
  document.documentElement.lang = locale();
  document.documentElement.dir = prefs.language === "ar" ? "rtl" : "ltr";
  document.documentElement.dataset.theme = prefs.theme;
}
apply();
export function previewPrefs(changes: Partial<Preferences>) {
  prefs = { ...prefs, ...changes };
  apply();
  window.dispatchEvent(new Event("pharmasys-settings"));
}
export function savePrefs(value: Preferences) {
  localStorage.setItem(key, JSON.stringify(value));
  if (prefs !== value) previewPrefs(value);
}
export const subscribePrefs = (update: () => void) => {
  window.addEventListener("pharmasys-settings", update);
  return () => window.removeEventListener("pharmasys-settings", update);
};
export const bi = (en: string, ar: string) =>
  prefs.language === "ar" ? ar : en;
export const receiptText = (en: string, ar: string, language = prefs.receiptLanguage) =>
  language === "ar" ? ar : en;
