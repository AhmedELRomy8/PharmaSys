import { englishDigits } from "../digits";
import { cellText, totalsFor } from "../reportGrid";
import { bi, locale } from "../preferences";
import { ReportPrintOptions } from "../components/ReportPrintOptions";
import { t } from "../i18n";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ChartColumnIncreasing, Download, Package, RefreshCw, Search, Undo2, Wallet, Warehouse, type LucideIcon } from "lucide-react";
import { downloadSalesReportCsv, salesReport } from "../api";
import { formatCurrency, formatDate } from "../format";
import type { SalesReport } from "../types";
import { Pager } from "../components/OperationsUI";
import { printableSections, reportTables, sectionTitle, type ReportSection, type ReportTable } from "../reportPrinting";

interface DateRange {
  start: string;
  end: string;
}

function cairoToday(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

function shiftedDate(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function useInitialRange(): DateRange {
  const today = cairoToday();
  return { start: shiftedDate(today, -6), end: today };
}

export function ReportsPage({ permissions }: { permissions: string[] }) {
  const initialRange = useInitialRange();
  const [chosen, setChosen] = useState<ReportSection>("daily");
  const [draft, setDraft] = useState<DateRange>(initialRange);
  const [range, setRange] = useState<DateRange>(initialRange);
  const [report, setReport] = useState<SalesReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError("");
    setReport(null);
    salesReport(range.start, range.end)
      .then((result) => {
        if (current) setReport(result);
      })
      .catch((loadError: unknown) => {
        if (current) setError(loadError instanceof Error ? loadError.message : t("Could not load the sales report."));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => { current = false; };
  }, [range, reloadKey]);

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.start > draft.end) {
      setError(t("The start date must be on or before the end date."));
      return;
    }
    setRange({ ...draft });
  }

  function choosePreset(days: number) {
    const end = cairoToday();
    const next = { start: shiftedDate(end, -(days - 1)), end };
    setDraft(next);
    setRange(next);
  }

  async function downloadCsv() {
    setDownloading(true);
    setDownloadError("");
    try {
      await downloadSalesReportCsv(range.start, range.end);
    } catch (downloadFailure) {
      setDownloadError(downloadFailure instanceof Error ? downloadFailure.message : t("Could not download this report."));
    } finally {
      setDownloading(false);
    }
  }

  const today = cairoToday();
  return <div className="ledger-page ops-page">
    <div className="ledger-bar">
      <h1>{bi("Sales reports", "تقارير المبيعات")}</h1>
      <div className="ledger-controls">
        <button className="button button-secondary" onClick={()=>setReloadKey(n=>n+1)} disabled={loading}>
          <RefreshCw size={15}/>{bi("Refresh","تحديث")}
        </button>
        <button className="button button-secondary" onClick={downloadCsv} disabled={downloading || loading || !report}>
          <Download size={16}/>{bi("Sales CSV","تصدير المبيعات CSV")}
        </button>
      </div>
    </div>
    <div className="ledger-filter">
      <form className="ledger-controls" onSubmit={applyRange}>
        <label>{t("From")}<input type="date" required value={draft.start} max={draft.end} onChange={e=>setDraft({...draft,start:e.target.value})}/></label>
        <label>{t("To")}<input type="date" required value={draft.end} min={draft.start} max={today} onChange={e=>setDraft({...draft,end:e.target.value})}/></label>
        <button className="button button-primary" disabled={loading}>{bi("Apply","تطبيق")}</button>
      </form>
      <div className="ledger-presets">
        {[1,7,30,90].map((days,i) => <button key={days} disabled={loading}
          aria-pressed={range.start===shiftedDate(today,1-days) && range.end===today} onClick={()=>choosePreset(days)}>
          {[bi("Today","اليوم"), t("7 days"), t("30 days"), t("90 days")][i]}
        </button>)}
      </div>
    </div>
    {error && <p className="form-alert form-alert-error" role="alert">{error}</p>}
    {downloadError && <p className="form-alert form-alert-error" role="alert">{downloadError}</p>}
    {loading ? <p className="ledger-empty" role="status">{t("Loading sales report…")}</p> :
      report && <>
        <div className="ledger-caption">{bi("Sales summary","ملخص المبيعات")} · <bdi>{formatDate(range.start)} – {formatDate(range.end)}</bdi>
          <span>{bi("Cairo time","بتوقيت القاهرة")}</span>
        </div>
        <ReportDetails report={report} permissions={permissions} chosen={chosen} setChosen={setChosen} />
      </>}
  </div>;
}

type ReportGroup = { label: string; icon: LucideIcon; sections: ReportSection[] };

function TableView({ table }: { table: ReportTable }) {
  const [page, setPage] = useState(0);
  const size = 30;
  const totals = useMemo(() => totalsFor(table), [table]);
  const current = Math.min(page, Math.max(0, Math.ceil(table.rows.length / size) - 1));
  return <section className="ledger-table">
    <header><h2>{table.title}</h2><span>{table.rows.length.toLocaleString(locale())} {bi("rows","سجل")}</span></header>
    <div className="ledger-scroll">
      <table aria-label={table.title}>
        <thead><tr>{table.headings.map((heading,i) => <th key={i} scope="col">{heading}</th>)}</tr></thead>
        <tbody>
          {table.rows.slice(current*size, (current+1)*size).map((row,i) => <tr key={i}>
            {row.map((cell,j) => <td key={j}><bdi>{cellText(cell)}</bdi></td>)}
          </tr>)}
          {!table.rows.length && <tr><td colSpan={table.headings.length} className="ledger-empty">
            {bi("No matching records", "مفيش سجلات مطابقة")}
          </td></tr>}
        </tbody>
        {totals && <tfoot><tr>{totals.map((value, i) =>
          <td key={i}><bdi>{cellText(value)}</bdi></td>)}</tr></tfoot>}
      </table>
    </div>
    <Pager page={current} size={size} total={table.rows.length} setPage={setPage} />
  </section>;
}

function ReportDetails({ report, permissions, chosen, setChosen }: {
  report: SalesReport; permissions: string[]; chosen: ReportSection; setChosen: (value: ReportSection) => void;
}) {
  const available = printableSections(permissions);
  const groups: ReportGroup[] = [
    {label:bi("Sales", "المبيعات"), icon:ChartColumnIncreasing, sections:["daily", "weekly", "payments", "summary"]},
    {label:bi("Products", "الأصناف"), icon:Package, sections:["sold", "received"]},
    {label:bi("Returns", "المرتجعات"), icon:Undo2, sections:["customer_returns", "supplier_returns"]},
    {label:bi("Stock", "المخزون"), icon:Warehouse, sections:["stock"]},
    {label:bi("Treasury", "الخزينة"), icon:Wallet, sections:["movements", "handovers"]},
  ];
  const visible = groups.map(g => ({...g, sections:g.sections.filter(s=>available.includes(s))})).filter(g=>g.sections.length);
  const key = available.includes(chosen) ? chosen : "daily";
  const group = visible.find(g=>g.sections.includes(key))!;
  const [result,setResult] = useState<{section:ReportSection; tables:ReportTable[]} | null>(null);
  const [error,setError] = useState("");
  const [search,setSearch] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    reportTables(report,[key],"",controller.signal)
      .then(tables=>{if (!controller.signal.aborted) setResult({section:key,tables});})
      .catch(e=>{if (!controller.signal.aborted) setError(String(e));});
    return () => controller.abort();
  },[key,report]);
  function select(next:ReportSection) {
    if (next===key) return;
    setResult(null); setSearch(""); setError(""); setChosen(next);
  }
  const query = englishDigits(search.trim()).toLowerCase();
  const tables = useMemo(() => {
    if (!result || result.section !== key) return [];
    if (!query) return result.tables;
    return result.tables.map(table => ({...table, rows:table.rows.filter(row =>
      row.some(value => cellText(value).toLowerCase().includes(query)))}));
  },[result,query,key]);
  const stats = [
    [bi("Net sales","صافي المبيعات"), formatCurrency(report.total_revenue)],
    [bi("Invoices","عدد الفواتير"), report.invoice_count.toLocaleString(locale())],
    [bi("Average invoice","متوسط الفاتورة"), formatCurrency(report.average_invoice)],
    [bi("Gross profit","مجمل الربح"), report.gross_profit === null ? "—" : formatCurrency(report.gross_profit)],
    [bi("Costed invoices","فواتير بتكلفة مسجلة"), report.costed_invoice_count + " / " + report.invoice_count],
  ];
  return <>
    <dl className="ledger-stats">
      {stats.map(([label,value])=><div key={label}><dt>{label}</dt><dd><bdi dir="auto">{value}</bdi></dd></div>)}
    </dl>
    <section className="ledger-results">
      <nav aria-label={bi("Report sections","أقسام التقارير")} className="ledger-tabs">
        {visible.map(g=><button type="button" key={g.label} aria-pressed={group===g} onClick={()=>select(g.sections[0])}>
          <g.icon size={17}/>{g.label}
        </button>)}
      </nav>
      <div className="ledger-tools">
        <div className="ledger-controls">
          {group.sections.length===2 && <div className="setting-options ledger-options" role="radiogroup" aria-label={bi("Report type","نوع التقرير")}>
            {group.sections.map(s=><label key={s} className="setting-choice">
              <input type="radio" name="reportType" value={s} checked={key===s} onChange={()=>select(s)} />{sectionTitle(s)}
            </label>)}
          </div>}
          {group.sections.length>2 && <select aria-label={bi("Report type","نوع التقرير")}
            value={key} onChange={e=>select(e.target.value as ReportSection)}>
            {group.sections.map(s=><option key={s} value={s}>{sectionTitle(s)}</option>)}
          </select>}
          <label className="ledger-search"><Search size={15}/>
            <input type="search" value={search} aria-label={bi("Search table","بحث في الجدول")}
              placeholder={bi("Search table…","بحث في الجدول…")} onChange={e=>setSearch(e.target.value)} />
          </label>
        </div>
        {!!tables.length && <ReportPrintOptions key={key} report={report} permissions={permissions}
          current={key} tables={tables} search={search.trim()} />}
      </div>
      {error ? <p role="alert" className="form-error">{error}</p> :
        !tables.length ? <p className="ledger-empty" role="status">{bi("Loading…","جارٍ التحميل…")}</p> :
        tables.map((table,i)=><TableView key={key+":"+query+":"+i} table={table}/>)}
      {group.sections.includes("daily") && report.uncosted_invoice_count > 0 &&
        <p className="ledger-note">{bi("Invoices with missing costs", "فواتير بتكلفة غير مكتملة")} · {report.uncosted_invoice_count} — {bi("Only كاش مني after discount counts toward profit on these invoices.", "يُحتسب من هذه الفواتير ربح «كاش مني» فقط بعد الخصم.")}</p>}
    </section>
  </>;
}
