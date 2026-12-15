import { useVirtualizer } from "@tanstack/react-virtual";
import { Archive, Barcode, ChevronUp, CircleAlert, CircleCheck, CircleMinus, Clock3, Columns3, Ellipsis, Layers, Pencil, RotateCcw, ScanBarcode, TrendingDown, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { inventoryPage, type InventoryResult, type StockFilter } from "../api";
import { formatCurrency, formatDate } from "../format";
import { t } from "../i18n";
import { englishDigits } from "../digits";
import { balanceText, stockPieces, unitLabel } from "../packageUnits";
import { bi, locale, prefs } from "../preferences";
import type { Medicine } from "../types";
import type { StockView } from "./StockInsights";

interface Actions {
  canManage: boolean;
  onEdit: (item: Medicine) => void;
  onLabel: (item: Medicine) => void;
  onAlternatives: (item: Medicine) => void;
  onInsight: (view: StockView, item: Medicine) => void;
  onAvailability: (item: Medicine) => void;
}

const defaults = { company: true, ingredient: true, cost: false, minimum: false };
const columnsKey = "pharmasys.inventory.columns.v1";
function readColumns() {
  const columns = { ...defaults };
  try {
    const saved = JSON.parse(localStorage.getItem(columnsKey) || "{}");
    for (const key of Object.keys(columns) as (keyof typeof defaults)[]) {
      if (typeof saved?.[key] === "boolean") columns[key] = saved[key];
    }
  } catch { /* Defaults also work when station storage is unavailable. */ }
  return columns;
}

function MedicineName({ item }: { item: Medicine }) {
  const parts = item.name.split(" · ");
  const arabic = parts.find(s => /\p{Script=Arabic}/u.test(s));
  const english = parts.find(s => !/\p{Script=Arabic}/u.test(s) && /[a-z]/i.test(s));
  const bilingual = parts.length === 2 && arabic && english;
  const description = [item.dosage, t(item.dosage_form)].filter(Boolean).join(" · ");
  return <>
    <bdi>{englishDigits(bilingual ? bi(english, arabic) : item.name)}</bdi>
    {bilingual ? <small><bdi>{bi(arabic, english)}</bdi></small> :
      description && <small><bdi>{description}</bdi></small>}
  </>;
}

function StockStatus({ item, today }: { item: Medicine; today: string }) {
  if (!item.is_active) return <span className="stock-tag">{bi("Inactive", "موقوف")}</span>;
  if (!stockPieces(item)) return <span className="stock-tag is-out"><CircleMinus/>{bi("Out of stock", "نافد")}</span>;
  if (!item.expiry_date) return <span className="stock-tag">{bi("Awaiting receipt", "بانتظار الاستلام")}</span>;
  if (item.expiry_date <= today) return <span className="stock-tag is-out"><CircleAlert/>{t("Expired")}</span>;
  const low = item.stock_quantity < item.min_stock ||
    (item.stock_quantity === item.min_stock && !item.loose_units);
  const soon = Date.parse(item.expiry_date) - Date.parse(today) <= 90 * 86_400_000;
  return <div className="stock-tags">
    {low && <span className="stock-tag is-low"><TrendingDown/>{bi("Low", "منخفض")}</span>}
    {soon && <span className="stock-tag is-soon"><Clock3/>{t("Expiring")}</span>}
    {!low && !soon && <span className="stock-tag is-good"><CircleCheck/>{t("In stock")}</span>}
  </div>;
}

function MedicineDetails({ item, actions }: { item: Medicine; actions: Actions }) {
  const info = [
    [bi("Active ingredients", "المادة الفعالة"), item.generic_name],
    [bi("Company", "الشركة"), item.manufacturer],
    [t("Barcode"), item.barcode],
    [bi("Purchase price", "سعر الشراء"), item.unit_cost === null ? t("Cost not recorded") : formatCurrency(item.unit_cost)],
    [t("Threshold"), item.min_stock + " " + unitLabel(item.package_unit || "Pack")],
    [t("Expiry date"), item.expiry_date ? formatDate(item.expiry_date) : "—"],
    [bi("Strength / form", "التركيز والشكل"), [item.dosage, t(item.dosage_form)].filter(Boolean).join(" · ")],
  ];
  return <div className="stock-detail" id={"stock-detail-" + item.id}>
    <dl>{info.map(([label, value]) => <div key={label}><dt>{label}</dt><dd><bdi>{value || "—"}</bdi></dd></div>)}</dl>
    {item.is_active ? <div className="stock-detail-actions">
      {actions.canManage && <button className="button button-primary" onClick={() => actions.onEdit(item)}>
        <Pencil size={15}/>{t("Edit")}</button>}
      <button className="button button-secondary" onClick={() => actions.onLabel(item)}>
        <Barcode size={16}/>{t("Print barcode label")}</button>
      <button className="button button-secondary" onClick={() => actions.onAlternatives(item)}>
        <Layers size={15}/>{bi("View alternatives", "عرض البدائل")}</button>
      {item.generic_name && <button className="button button-secondary" onClick={() => actions.onInsight("matching", item)}>
        {bi("Same ingredients", "نفس المادة الفعالة")}</button>}
      <button className="button button-secondary" onClick={() => actions.onInsight("forecast", item)}>
        {bi("Stock forecast", "توقع النفاد")}</button>
      {actions.canManage && <button className="button button-quiet-danger" onClick={() => actions.onAvailability(item)}>
        <Archive size={15}/>{t("Discontinue")}</button>}
    </div> : actions.canManage && <div className="stock-detail-actions">
      <button className="button button-primary" onClick={() => actions.onAvailability(item)}>
        <RotateCcw size={15}/>{bi("Reactivate", "إعادة تفعيل الصنف")}</button>
    </div>}
  </div>;
}

type InventoryWindow = InventoryResult & { key: string; start: number };

export function InventoryTable({ revision, modalOpen, ...actions }: Actions & { revision: number; modalOpen: boolean }) {
  const viewport = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const openAfterSearch = useRef<string | null>(null);
  const previousQuery = useRef("");
  const [search, setSearch] = useState("");
  const [field, setField] = useState("all");
  const [view, setView] = useState<StockFilter>("all");
  const [sort, setSort] = useState("default");
  const [columns, setColumns] = useState(readColumns);
  const [showColumns, setShowColumns] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [page, setPage] = useState<InventoryWindow | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!actions.canManage && view === "inactive") setView("all");
  }, [actions.canManage, view]);
  const term = search.trim();
  const key = JSON.stringify([term, field, view, sort]);
  const current = key === page?.key ? page : null;
  const count = current?.count ?? 0;
  const rows = useVirtualizer<HTMLDivElement, HTMLTableSectionElement>({
    count, getScrollElement: () => viewport.current,
    estimateSize: () => 56, overscan: 6, useFlushSync: false,
  });
  const visible = rows.getVirtualItems();
  // Overlap fetches so ordinary scrolling continues to use the previous batch.
  const offset = Math.max(0, Math.floor((rows.range?.startIndex ?? 0) / 40) * 40 - 20);
  const span = 6 + Number(columns.company) + Number(columns.ingredient);

  useLayoutEffect(() => {
    if (previousQuery.current === key) return;
    previousQuery.current = key;
    openAfterSearch.current = null;
    viewport.current?.scrollTo({ top: 0 });
    setExpanded(null);
    rows.measure();
  }, [key, rows]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const timer = window.setTimeout(async () => {
      try {
        const result = await inventoryPage(term, view, offset, 100, controller.signal, field, sort);
        if (controller.signal.aborted) return;
        setPage({ ...result, key, start: offset });
        // A barcode reader can send Enter before the debounced request finishes.
        if (openAfterSearch.current === key) {
          openAfterSearch.current = null;
          if (result.count === 1 && result.items[0]) setExpanded(result.items[0].id);
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(String(cause));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, term && offset === 0 ? 120 : 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [term, view, field, sort, key, offset, revision, retry]);

  useEffect(() => {
    if (modalOpen) return;
    function shortcut(event: KeyboardEvent) {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key === "Escape") {
        if (document.activeElement === input.current) { setSearch(""); input.current?.blur(); }
        else if (showColumns) setShowColumns(false);
        else setExpanded(null);
      }
      if (event.key !== "/") return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input,textarea,select"))) return;
      event.preventDefault();
      input.current?.focus();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [modalOpen, showColumns]);

  useLayoutEffect(() => {
    if (expanded === null) return;
    const box = viewport.current;
    const group = box?.querySelector("tbody.is-expanded");
    if (!box || !group) return;
    const bounds = box.getBoundingClientRect();
    const row = group.getBoundingClientRect();
    const top = bounds.top + (box.querySelector("thead")?.clientHeight ?? 0);
    if (row.top < top || row.bottom > bounds.bottom) {
      box.scrollTop += Math.min(row.top - top, row.bottom - bounds.bottom);
    }
  }, [expanded]);

  function changeColumn(key: keyof typeof columns) {
    const next = { ...columns, [key]: !columns[key] };
    setColumns(next);
    try { localStorage.setItem(columnsKey, JSON.stringify(next)); } catch { /* Keep the session selection. */ }
  }

  const filters: [StockFilter, string][] = [
    ["all", t("All medicines")], ["low", t("Low stock")],
    ["out", bi("Out of stock", "نافد")], ["expiring", bi("Expiring soon", "قرب الانتهاء")],
  ];
  if (actions.canManage && (page?.counts.inactive || view === "inactive")) {
    filters.push(["inactive", bi("Inactive", "الموقوفة")]);
  }
  const fields: Record<string, string> = {
    all: bi("All fields", "كل الحقول"), name: t("Medicine name"), barcode: t("Barcode"),
    ingredient: bi("Active ingredient", "المادة الفعالة"), company: bi("Company", "الشركة"),
  };
  const choices: [keyof typeof columns, string][] = [
    ["company", bi("Company & barcode", "الشركة والباركود")], ["ingredient", fields.ingredient],
    ["cost", bi("Purchase price", "سعر الشراء")], ["minimum", t("Threshold")],
  ];
  const amount = new Intl.NumberFormat(locale(), { numberingSystem: "latn", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const summary = page?.summary;

  return <section className="inventory-panel" aria-label={t("Inventory")}>
    <div className="stock-controls">
      <div className="stock-search">
        <label><ScanBarcode size={19}/>
          <input type="search" ref={input} value={search} maxLength={120} autoComplete="off"
            aria-label={t("Search medicines")} onChange={e => setSearch(englishDigits(e.target.value))}
            placeholder={field === "all" ? bi("Search by name, barcode or ingredient", "ابحث بالاسم أو الباركود أو المادة الفعالة") : fields[field]}
            onKeyDown={event => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              if (!current) openAfterSearch.current = key;
              else if (current.count === 1 && current.items[0]) setExpanded(current.items[0].id);
            }}/>
          {!search && <kbd>/</kbd>}
        </label>
        <select value={field} aria-label={bi("Search field", "نوع البحث")} onChange={e => setField(e.target.value)}>
          {Object.entries(fields).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
        <select value={sort} aria-label={bi("Sort products", "ترتيب الأصناف")} onChange={e => setSort(e.target.value)}>
          <option value="default">{bi("In stock first", "المتوفر أولًا")}</option>
          <option value="stock">{bi("Lowest stock", "الأقل رصيدًا")}</option>
          <option value="expiry">{bi("Earliest expiry", "الأقرب انتهاءً")}</option>
          <option value={prefs.language === "ar" ? "name_ar" : "name"}>{bi("Name A–Z", "الاسم من أ إلى ي")}</option>
          <option value="price">{bi("Lowest price", "السعر الأقل")}</option>
        </select>
      </div>
      <div className="stock-filters">
        <div role="group" aria-label={t("Filter inventory")}>
          {filters.map(([value, label]) => <button key={value} type="button" aria-pressed={view === value}
            onClick={() => setView(value)}>{label}
            <span>{current?.counts[value]?.toLocaleString(locale()) ?? "…"}</span>
          </button>)}
        </div>
        <button className="button button-secondary" type="button" aria-expanded={showColumns}
          aria-controls="stock-columns" onClick={() => setShowColumns(!showColumns)}>
          {showColumns ? <X size={15}/> : <Columns3 size={15}/>}{bi("Columns", "الأعمدة")}
        </button>
      </div>
      {showColumns && <div className="stock-options" id="stock-columns">
        {choices.map(([key, label]) => <label key={key}>
          <input type="checkbox" checked={columns[key]} onChange={() => changeColumn(key)}/>{label}</label>)}
      </div>}
    </div>

    <div className="stock-results">
      {error && <div className="inline-error" role="alert">{error} <button className="text-button"
        onClick={() => setRetry(n => n + 1)}>{bi("Retry", "إعادة المحاولة")}</button></div>}
      <div ref={viewport} className="inventory-scroll" tabIndex={0} role="region"
        aria-label={t("Inventory")} aria-busy={loading}>
        {current && count > 0 ? <table className="inventory-table" aria-rowcount={count + 1}>
          <thead><tr>
            <th scope="col">{t("Medicine")}</th>
            {columns.company && <th scope="col" className="col-company">{choices[0][1]}</th>}
            {columns.ingredient && <th scope="col" className="col-ingredient">{fields.ingredient}</th>}
            <th scope="col" className="col-balance">{bi("Balance", "الرصيد")}</th>
            <th scope="col" className="col-price">{bi("Sale (EGP)", "البيع (ج.م)")}</th>
            <th scope="col" className="col-expiry">{bi("Expiry", "الصلاحية")}</th>
            <th scope="col" className="col-status">{t("Status")}</th>
            <th scope="col" className="col-tools">{t("Actions")}</th>
          </tr></thead>
          {visible.length > 0 && <tbody aria-hidden="true" className="inventory-spacer"><tr>
            <td colSpan={span} style={{ height: visible[0].start }}/></tr></tbody>}
          {visible.map(row => {
            const item = current.items[row.index - current.start];
            if (!item) return <tbody key={row.index} className="inventory-placeholder">
              <tr><td colSpan={span} style={{ height: row.size }}>{t("Loading medicine catalog…")}</td></tr>
            </tbody>;
            const open = expanded === item.id;
            const toggle = () => setExpanded(open ? null : item.id);
            const detailLabel = bi("Details and actions", "تفاصيل وإجراءات") + " " + item.name;
            const activeId = open ? "stock-detail-" + item.id : undefined;
            const directAction = actions.canManage ? t("Edit") : t("Print barcode label");
            return <tbody key={row.index} ref={rows.measureElement} data-index={row.index}
              className={open ? "stock-entry is-expanded" : "stock-entry"}>
              <tr aria-rowindex={row.index + 2}>
                <td className="stock-name">
                  <button type="button" aria-expanded={open} aria-controls={activeId} onClick={toggle}>
                    <MedicineName item={item}/>
                  </button>
                </td>
                {columns.company && <td className="stock-company">
                  {item.manufacturer && <bdi>{item.manufacturer}</bdi>}
                  <small><bdi dir="ltr">{item.barcode}</bdi></small>
                </td>}
                {columns.ingredient && <td className="stock-ingredient">{item.generic_name && item.is_active ?
                  <button onClick={() => actions.onInsight("matching", item)}
                    title={item.generic_name}><bdi>{item.generic_name.replaceAll("+", "+\u200b")}</bdi></button> : <bdi>{item.generic_name || "—"}</bdi>}</td>}
                <td className="stock-balance"><strong>{balanceText(item)}</strong>
                  {columns.minimum && <small>{t("Threshold")} {item.min_stock}</small>}
                </td>
                <td>{item.unit_price > 0 ? <strong><bdi>{amount.format(item.unit_price)}</bdi></strong> :
                  <small>{bi("Unpriced", "غير مسعّر")}</small>}
                  {columns.cost && <small>{bi("Cost", "شراء")} <bdi>{item.unit_cost == null ? "—" : amount.format(item.unit_cost)}</bdi></small>}
                </td>
                <td>{item.expiry_date ? <time dateTime={item.expiry_date} dir="ltr">
                  {item.expiry_date.split("-").reverse().join("/")}</time> : "—"}</td>
                <td><StockStatus item={item} today={current.summary.today}/></td>
                <td><div className="stock-tools">
                  {item.is_active && <button title={directAction} aria-label={directAction + " " + item.name}
                    onClick={() => actions.canManage ? actions.onEdit(item) : actions.onLabel(item)}>
                    {actions.canManage ? <Pencil size={16}/> : <Barcode size={17}/>}
                  </button>}
                  <button aria-label={detailLabel} title={bi("Details and actions", "تفاصيل وإجراءات")}
                    aria-expanded={open} aria-controls={activeId} onClick={toggle}>
                    {open ? <ChevronUp size={18}/> : <Ellipsis size={18}/>}
                  </button>
                </div></td>
              </tr>
              {open && <tr className="stock-expanded"><td colSpan={span}>
                <MedicineDetails item={item} actions={actions}/>
              </td></tr>}
            </tbody>;
          })}
          {visible.length > 0 && <tbody aria-hidden="true" className="inventory-spacer"><tr>
            <td colSpan={span} style={{ height: Math.max(0, rows.getTotalSize() - visible[visible.length - 1].end) }}/>
          </tr></tbody>}
        </table> : loading ? <div className="table-loading" role="status">{t("Loading medicine catalog…")}</div> :
          !error && <div className="empty-state">
            <span className="empty-state-icon"><CircleAlert size={22}/></span>
            <strong>{t("No medicines match these filters")}</strong>
            <button className="text-button" onClick={() => {
              setSearch(""); setView("all"); setField("all"); input.current?.focus();
            }}>{t("Clear filters")}</button>
          </div>}
      </div>
      <footer className="stock-footer">
        <span aria-live="polite">{bi("Matching products", "الأصناف المطابقة")} <strong>{current?.count.toLocaleString(locale()) ?? "…"}</strong></span>
        {summary && <span>{bi("Total counter stock", "إجمالي رصيد الكاونتر")} <strong>{summary.units.toLocaleString(locale())}</strong> {bi("packs", "عبوة")}
          {summary.loose > 0 && <> + <strong>{summary.loose.toLocaleString(locale())}</strong> {bi("loose units", "وحدة مفردة")}</>}
        </span>}
      </footer>
    </div>
  </section>;
}
