import { useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import type { SalesReport } from "../types";
import { bi } from "../preferences";
import { movementLabel, movementLabels } from "../treasuryReport";
import { printReport, printableSections, sectionTitle, type ReportSection } from "../reportPrinting";

export function ReportPrintOptions({ report, permissions }: { report: SalesReport; permissions: string[] }) {
  const [custom, setCustom] = useState(false);
  const [selected, setSelected] = useState<ReportSection[]>([]);
  const [kind, setKind] = useState("");
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const available = printableSections(permissions);
  const active = custom ? available.filter(key => selected.includes(key)) : available;
  useEffect(() => () => pending.current?.abort(), []);
  async function print() {
    if (!active.length || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setPrinting(true);
    setError("");
    try {
      await printReport(report, active, custom ? kind : "", controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) setError(String(cause));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setPrinting(false);
    }
  }
  return <section className="panel report-print-options">
    <h2>{bi("Print report", "طباعة التقرير")}</h2>
    <fieldset disabled={printing}>
      <label>{bi("Report contents", "محتوى التقرير")}
        <select value={custom ? "custom" : "all"} onChange={e => setCustom(e.target.value === "custom")}>
          <option value="all">{bi("Full report", "التقرير كامل")}</option>
          <option value="custom">{bi("Choose sections", "اختيار أقسام محددة")}</option>
        </select>
      </label>
      {custom && <fieldset className="report-section-choices">
        <legend>{bi("Sections to print", "الأقسام المطلوب طباعتها")}</legend>
        {available.map(key => <label key={key}><input type="checkbox" checked={selected.includes(key)}
          onChange={e => setSelected(old => e.target.checked ? [...old, key] : old.filter(s => s !== key))} />
          {sectionTitle(key)}</label>)}
      </fieldset>}
      {custom && active.includes("movements") && <label>{bi("Movement type", "نوع الحركة")}
        <select value={kind} onChange={e => setKind(e.target.value)}>
          <option value="">{bi("All movements", "كل الحركات")}</option>
          {Object.keys(movementLabels).map(k => <option key={k} value={k}>{movementLabel(k)}</option>)}
        </select></label>}
      <button type="button" className="button button-primary" disabled={!active.length || printing} onClick={() => void print()}>
        <Printer size={16}/>{printing ? bi("Preparing…", "جارٍ التجهيز…") : bi("Print report", "طباعة التقرير")}
      </button>
    </fieldset>
    {error && <p role="alert" className="form-error">{error}</p>}
  </section>;
}
