import arabic from "./ar.json";
import { prefs } from "./preferences";

const translations: Record<string, string> = arabic;

export function t(message: string): string {
  return prefs.language === "ar" ? translations[message] ?? message : message;
}
