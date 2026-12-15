import { useId, type ReactNode } from "react";
import { bi, prefs } from "../preferences";

export function SettingRow({ title, children }: { title: string; children: ReactNode }) {
  return <div className="setting-row">
    <span className="setting-name">{title}</span>
    <div>{children}</div>
  </div>;
}

type ChoiceProps<T extends string | number> = {
  title: string;
  name: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
};

export function ChoiceRow<T extends string | number>({ title, name, value, options, onChange }: ChoiceProps<T>) {
  const id = useId();
  if (options.length > 3) {
    return <label className="setting-row">
      <span className="setting-name">{title}</span>
      <select name={name} dir={name === "labelSize" ? "ltr" : undefined} value={value} onChange={e => onChange(options[e.currentTarget.selectedIndex][0])}>
        {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
    </label>;
  }
  return <div className="setting-row" role="radiogroup" aria-labelledby={id}>
    <span className="setting-name" id={id}>{title}</span>
    <div className="setting-options">
      {options.map(([key, text]) => <label key={key} className="setting-choice">
        <input name={name} type="radio" value={key} checked={value === key} onChange={() => onChange(key)} />
        <bdi>{text}</bdi>
      </label>)}
    </div>
  </div>;
}

export const languages = [["ar", "العربية"], ["en", "English"]] as const;

export function ReceiptLanguageRow({ onChange }: { onChange: (language: typeof prefs.receiptLanguage) => void }) {
  return <ChoiceRow title={bi("Receipt language", "لغة الفاتورة")} name="receiptLanguage"
    options={languages} value={prefs.receiptLanguage} onChange={onChange} />;
}

export function FontSizeRow({ value, onChange, precise = false }: {
  value: number; onChange: (value: number) => void; precise?: boolean;
}) {
  const sizes: [number, string][] = [
    [9, bi("Small", "صغير")], [11, bi("Medium", "متوسط")], [13, bi("Large", "كبير")],
  ];
  if (!sizes.some(([size]) => size === value)) sizes.push([value, value + " pt"]);
  return <ChoiceRow title={bi("Font size", "حجم الخط")} name="fontSize" value={value}
    options={precise ? [8,9,10,11,12,13,14,15].map(n => [n, String(n)] as const) : sizes}
    onChange={onChange} />;
}
