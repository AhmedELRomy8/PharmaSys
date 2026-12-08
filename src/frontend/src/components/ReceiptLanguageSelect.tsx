import { bi } from "../preferences";

export type ReceiptLanguage = "ar" | "en";

export function ReceiptLanguageSelect({ value, onChange, disabled = false, stationDefault = false }: {
  value: ReceiptLanguage;
  onChange: (language: ReceiptLanguage) => void;
  disabled?: boolean;
  stationDefault?: boolean;
}) {
  return <label className="receipt-language-select">
    {stationDefault ? bi("Default receipt language", "لغة الفاتورة الافتراضية") : bi("Receipt language", "لغة الفاتورة")}
    <select value={value} disabled={disabled} onChange={e => onChange(e.target.value === "ar" ? "ar" : "en")}>
      <option value="ar" lang="ar">العربية</option>
      <option value="en" lang="en">English</option>
    </select>
  </label>;
}
