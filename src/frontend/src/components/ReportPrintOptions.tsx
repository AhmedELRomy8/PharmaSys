import { useEffect, useRef, useState } from "react";
import { Printer } from "lucide-react";
import type { SalesReport } from "../types";
import { bi } from "../preferences";
import { movementLabel, movementLabels } from "../treasuryReport";
import { Modal } from "./OperationsUI";
import { printReport, printTables, type ReportTable, printableSections, sectionTitle, type ReportSection } from "../reportPrinting";

export function ReportPrintOptions({ report, permissions, current, tables, search }: {
  report: SalesReport; permissions: string[]; current: ReportSection; tables: ReportTable[]; search: string;
}) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"current" | "all" | "custom">("current");
  const custom = scope === "custom";
  const [selected, setSelected] = useState<ReportSection[]>([current]);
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
      if (scope === "current") await printTables(report, tables, search);
      else await printReport(report, active, custom ? kind : "", controller.signal);
      if (!controller.signal.aborted) setOpen(false);
    } catch (cause) {
      if (!controller.signal.aborted) setError(String(cause));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setPrinting(false);
    }
  }
  return <>
    <button type="button" className="button button-primary" onClick={() => { setOpen(true); setError(""); }}>
      <Printer size={16}/>{bi("Print report","طباعة التقرير")}
    </button>
    {open && <Modal title={bi("Print report", "طباعة التقرير")} close={() => setOpen(false)} busy={printing}>
      <fieldset className="report-print-options" disabled={printing}>
        <div className="setting-options">
          {(["current","all","custom"] as const).map((value,i) => <label className="setting-choice" key={value}>
            <input type="radio" name="scope" checked={scope===value} onChange={()=>setScope(value)} />
            {[bi("Current table","الجدول الحالي"), bi("Full report","التقرير كامل"), bi("Choose sections","تحديد الأقسام")][i]}
          </label>)}
        </div>
        {scope==="current" && <p>{sectionTitle(current)}{search && " · " + search}</p>}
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
    </Modal>}
  </>;
}
