type Preferences = {
  language: "en" | "ar";
  theme: "light" | "dark";
  receiptPrinter: string;
  labelPrinter: string;
  receiptSize: "80" | "58" | "A4";
  labelSize: "50x30" | "40x30" | "60x40" | "A4";
};
const defaults: Preferences = {
  language: "en",
  theme: "light",
  receiptPrinter: "",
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
      theme: raw.theme === "dark" ? "dark" : "light",
      receiptPrinter:
        typeof raw.receiptPrinter === "string" ? raw.receiptPrinter : "",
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
function apply() {
  document.documentElement.lang = prefs.language;
  document.documentElement.dir = prefs.language === "ar" ? "rtl" : "ltr";
  document.documentElement.dataset.theme = prefs.theme;
}
apply();
export function setPrefs(changes: Partial<Preferences>) {
  prefs = { ...prefs, ...changes };
  localStorage.setItem(key, JSON.stringify(prefs));
  apply();
  window.dispatchEvent(new Event("pharmasys-settings"));
}
export const subscribePrefs = (update: () => void) => {
  window.addEventListener("pharmasys-settings", update);
  return () => window.removeEventListener("pharmasys-settings", update);
};
export const locale = () => (prefs.language === "ar" ? "ar-EG" : "en-EG");
export const bi = (en: string, ar: string) =>
  prefs.language === "ar" ? ar : en;
