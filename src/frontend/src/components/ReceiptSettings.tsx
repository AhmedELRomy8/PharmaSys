import { englishDigits } from "../digits";
import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, Printer, RotateCcw } from "lucide-react";
import { FontSizeRow, ChoiceRow, ReceiptLanguageRow } from "./SettingsControls";
import { bi, receiptText } from "../preferences";
import { printDocument } from "../printing";
import type { Sale } from "../types";
import { ReceiptPaper, defaultFooter, labelText, printedLabel, translated, receiptLabels, standardLayout, type LabelKey, type Layout, type Section } from "./ThermalReceipt";

const textFields = {
  name:["Pharmacy name","اسم الصيدلية"], address:["Address","العنوان"], phone:["Phone numbers","أرقام الهاتف"],
  registration:["Registration / tax details","بيانات التسجيل والضريبة"], header:["Header text","نص أعلى الفاتورة"], footer:["Footer text","نص أسفل الفاتورة"],
} as const;
const sectionNames = {heading:["Heading","الترويسة"],details:["Invoice details","بيانات الفاتورة"],items:["Products","الأصناف"],
  totals:["Totals","الحساب"],footer:["Footer","التذييل"]} as const;
const optionalFields = ["address","phone","registration","header","footer","operator","customer","barcode","discount","tax","received","change"] as const;

type EditorProps = {
  draft: Layout;
  change: (patch: Partial<Layout>) => void;
  language: (lang: "ar" | "en") => void;
  view: "pharmacy" | "design" | "preview";
};

export function ReceiptSettings({ draft, change, language, view }: EditorProps) {
  const [tab, setTab] = useState(0);
  const [error, setError] = useState("");
  const preview = useRef<HTMLDivElement>(null);
  const tabs = [bi("Format", "التنسيق"), bi("Visible fields", "البيانات الظاهرة"),
    bi("Order", "ترتيب الأجزاء"), bi("Titles", "العناوين")];
  function move(section: Section, by: number) {
    const order = [...draft.order], i = order.indexOf(section);
    [order[i], order[i+by]] = [order[i+by], order[i]];
    change({order});
  }
  async function printSample() {
    setError("");
    try {
      await printDocument("receipt", preview.current?.firstElementChild ?? null);
    } catch (e) {
      setError(String(e));
    }
  }
  const sample:Sale={id:0,invoice_number:"INV-00001",payment_method:"CASH",created_at:new Date().toISOString(),
    customer_name:receiptText("Sample customer","عميل تجريبي"),customer_phone:null,subtotal:100,discount:5,tax:0,total:95,amount_received:100,change_due:5,
    items:[{medicine_id:0,medicine_name:receiptText("Sample product","صنف تجريبي"),barcode:"0123456789012",unit_price:50,quantity:2,line_total:100}]};
  const paper = <div className="receipt-editor-preview">
    <div className="setting-tools">
      <strong>{bi("Print preview", "معاينة الطباعة")}</strong>
      <button className="setting-action" onClick={printSample}>
        <Printer size={15} />{bi("Print sample", "طباعة نموذج")}
      </button>
    </div>
    {error && <p role="alert">{error}</p>}
    <div ref={preview} className="setting-paper"><ReceiptPaper layout={draft} sale={sample}
      operator={receiptText("Sample cashier","كاشير تجريبي")} /></div>
  </div>;
  if (view === "preview") return paper;
  return <div className="receipt-editor">
    <div className="receipt-controls">
      {view === "pharmacy" ? (Object.keys(textFields) as (keyof typeof textFields)[]).map(key =>
        <label key={key} className="setting-row">
          <span className="setting-name">{translated(textFields[key])}</span>
          <textarea dir="auto" rows={key === "footer" || key === "header" ? 2 : 1}
            maxLength={{name:100,address:300,phone:100,registration:150,header:1000,footer:1500}[key]}
            placeholder={key === "footer" ? defaultFooter() : undefined}
            value={englishDigits(draft[key] ?? "")} onChange={e => change({[key]: englishDigits(e.target.value)})} />
        </label>) : <>
        <div className="setting-tabs">
          {tabs.map((label, i) => <button key={i} aria-pressed={tab === i} onClick={() => setTab(i)}>{label}</button>)}
        </div>
        {tab === 0 && <>
          <ReceiptLanguageRow onChange={language} />
          <FontSizeRow precise value={draft.font_size} onChange={font_size => change({font_size})} />
          <ChoiceRow name="alignment" title={bi("Header and footer", "محاذاة الرأس والتذييل")} value={draft.alignment}
            options={[["start", bi("Start","البداية")], ["center", bi("Center","المنتصف")], ["end", bi("End","النهاية")]] as const}
            onChange={alignment => change({alignment})} />
        </>}
        {tab === 1 && <div className="setting-checks">
          {optionalFields.map(key => <label key={key} className="setting-choice">
            <input type="checkbox" checked={!draft.hidden.includes(key)}
              onChange={e => change({hidden:e.target.checked ? draft.hidden.filter(k => k !== key) : [...draft.hidden,key]})} />
            {key === "barcode" ? bi("Product barcode","باركود الصنف") : key in textFields ?
              translated(textFields[key as keyof typeof textFields]) : labelText(key as LabelKey)}
          </label>)}
        </div>}
        {tab === 2 && draft.order.map((s,i) => <div className="receipt-order" key={s}>
          <span>{translated(sectionNames[s])}</span>
          <button aria-label={bi("Move up ","تقديم ")+translated(sectionNames[s])} disabled={!i} onClick={() => move(s,-1)}><ArrowUp size={16}/></button>
          <button aria-label={bi("Move down ","تأخير ")+translated(sectionNames[s])} disabled={i===draft.order.length-1} onClick={() => move(s,1)}><ArrowDown size={16}/></button>
        </div>)}
        {tab === 3 && (Object.keys(receiptLabels) as LabelKey[]).map(key =>
          <label key={key} className="setting-row">
            <span className="setting-name">{labelText(key)}</span>
            <input type="text" dir="auto" value={draft.labels[key] ?? ""} placeholder={printedLabel(key)} maxLength={64}
              onChange={e => {
                const labels = {...draft.labels};
                if (e.target.value) labels[key] = e.target.value;
                else delete labels[key];
                change({labels});
              }} />
          </label>)}
        <button className="setting-action reset-design" onClick={() => change({
          font_size: standardLayout.font_size, alignment: standardLayout.alignment,
          order: standardLayout.order, labels: {}, hidden: [],
        })}><RotateCcw size={14}/>{bi("Reset formatting", "استعادة التنسيق الأصلي")}</button>
      </>}
    </div>
    {paper}
  </div>;
}
