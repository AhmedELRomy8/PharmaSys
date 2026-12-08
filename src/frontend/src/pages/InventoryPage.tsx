import { useVirtualizer } from "@tanstack/react-virtual";
import { t } from "../i18n";
import { balanceText, packSize, stockPieces, unitLabel, pieceLabel } from "../packageUnits";
import { POSAlternatives } from "../components/POSAlternatives";
import { StockInsights, type StockView } from "../components/StockInsights";
import { StocktakePage } from "./StocktakePage";
import { Archive, ClipboardCheck, Barcode, CalendarClock, CircleAlert, Download, PackagePlus, Pencil, Printer, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import JsBarcode from "jsbarcode";
import { addMedicine, discontinueMedicine, inventoryPage, updateMedicine, request } from "../api";
import { bi, locale, prefs } from "../preferences";
import { printDocument } from "../printing";
import { packageBarcode } from "../barcodes";
import { formatCurrency, formatDate } from "../format";
import type { Medicine, NewMedicine } from "../types";

type InventoryFilter = "All medicines" | "Low stock" | "Expiring soon";

interface InventoryPageProps {
  canManage: boolean;
}

const emptyMedicine: NewMedicine = {
  barcode: "",
  name: "",
  generic_name: "",
  dosage: "",
  dosage_form: "Tablet",
  package_unit: "Box",
  strips_per_pack: 1, pieces_per_strip: 1, loose_units: 0,
  manufacturer: "",
  unit_price: 0,
  unit_cost: null,
  stock_quantity: 0,
  min_stock: 10,
  expiry_date: "",
};

export function InventoryPage({ canManage }: InventoryPageProps) {
  const [alternativeSource,setAlternativeSource] = useState<Medicine | null>(null);
  const [insight,setInsight]=useState<{view:StockView;medicine?:Medicine}|null>(null);
  const [searchField,setSearchField]=useState("all");
  const [counting, setCounting] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const [windowData, setWindowData] = useState({ key: "", start: 0, items: [] as Medicine[], count: 0 });
  const [search, setSearch] = useState("");
  const [revision, setRevision] = useState(0);
  const [summary, setSummary] = useState({total: 0, units: 0, loose:0, low: 0, expiring: 0});
  const [filter, setFilter] = useState<InventoryFilter>("All medicines");
  const view = filter === "Low stock" ? "low" : filter === "Expiring soon" ? "expiring" : "all";
  const term = search.trim();
  const queryKey = JSON.stringify([term, view, searchField]);
  const matched = queryKey === windowData.key ? windowData.count : 0;
  const rows = useVirtualizer({
    count: matched, getScrollElement: () => viewport.current,
    estimateSize: () => 70, overscan: 6, useFlushSync: false,
  });
  const virtualRows = rows.getVirtualItems();
  // Overlap adjacent API windows so normal wheel scrolling can render cached rows immediately.
  const offset = Math.max(0, Math.floor((rows.range?.startIndex ?? 0) / 40) * 40 - 20);

  const [showMedicineForm, setShowMedicineForm] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState<Medicine | null>(null);
  const [draft, setDraft] = useState<NewMedicine>(emptyMedicine);
  const [labelMedicine, setLabelMedicine] = useState<Medicine | null>(null);
  const [labelLots, setLabelLots] = useState<{id: number; batch: string; expires: string; warehouse: string}[]>([]);
  const [labelLot, setLabelLot] = useState("");
  const [lotsReady, setLotsReady] = useState(false);
  const counterExpiry = labelMedicine && stockPieces(labelMedicine) ? labelMedicine.expiry_date : null;
  const labelExpiry = labelLots.find(l => String(l.id) === labelLot)?.expires ?? counterExpiry;
  const [labelCopies, setLabelCopies] = useState(1);
  const [barcodeError, setBarcodeError] = useState("");
  const [source,setSource]=useState("");
  const lookupVersion=useRef(0);
  const filledPack = useRef<{name:string;manufacturer:string} | null>(null);
  function changeBarcode(value:string) {
    lookupVersion.current++;
    setSource("");
    const previous = filledPack.current;
    filledPack.current = null;
    setDraft(d => ({
      ...d,
      barcode: value,
      name: previous && d.name === previous.name ? "" : d.name,
      manufacturer: previous && d.manufacturer === previous.manufacturer ? "" : d.manufacturer,
    }));
  }
  async function lookupPack() {
    const version=++lookupVersion.current;
    const code=packageBarcode(draft.barcode || "");
    if (!code) return;
    try {
      const pack=await request<{source:string|null;name?:string;arabic?:string;manufacturer?:string;medicine_id?:number}>("/workstation/packs?"+new URLSearchParams({barcode:code}));
      if(version!==lookupVersion.current)return;
      if(pack.medicine_id){setSource(bi("Already in inventory. Receive new stock under Purchasing.","الصنف مسجل بالفعل. استلم الكمية الجديدة من المشتريات."));return;}
      if(!pack.source){setSource(bi("Unknown barcode. Enter the package details manually.","الباركود غير موجود. أدخل بيانات العبوة يدويًا."));setDraft(d=>({...d,barcode:code}));return;}
      const fields = {name:(prefs.language==="ar"&&pack.arabic)||pack.name||"",manufacturer:pack.manufacturer||""};
      filledPack.current = fields;
      setDraft(d=>({...d,barcode:code,...fields}));
      setSource(pack.source+" · "+bi("Check the package before saving.","راجع بيانات العبوة قبل الحفظ."));
    }catch(e){if(version===lookupVersion.current)setSource(String(e));}
  }
  const [barcodeReady, setBarcodeReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const barcodePreview = useRef<SVGSVGElement>(null);

  function refresh() {
    setRevision(value => value + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const page = await inventoryPage(term, view, offset, 100, controller.signal, searchField);
        if (controller.signal.aborted) return;
        setWindowData({key: queryKey, start: offset, items: page.items, count: page.count});
        setSummary(page.summary);
        setError("");
      } catch (e) {
        if (!controller.signal.aborted) setError(String(e));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, term && offset === 0 ? 120 : 0);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [term, view, offset, revision, queryKey, searchField]);

  useEffect(() => {
    if (!labelMedicine) return;
    const controller = new AbortController();
    request<typeof labelLots>("/medicines/" + labelMedicine.id + "/label-lots", {signal: controller.signal}).then(items => {
      if (controller.signal.aborted) return;
      setLabelLots(items);
      if (!stockPieces(labelMedicine) && items.length === 1) setLabelLot(String(items[0].id));
      setLotsReady(true);
    }).catch(e => { if (!controller.signal.aborted) setBarcodeError(String(e)); });
    return () => controller.abort();
  }, [labelMedicine]);

  useEffect(() => {
    if (!labelMedicine || !barcodePreview.current) return;
    setBarcodeReady(false);
    setBarcodeError("");
    try {
      JsBarcode(barcodePreview.current, labelMedicine.barcode, {
        format: "CODE128",
        displayValue: false,
        lineColor: "#111827",
        width: 1.55,
        height: 54,
        margin: 0,
      });
      setBarcodeReady(true);
    } catch {
      barcodePreview.current.replaceChildren();
      setBarcodeError(t("This barcode contains characters that cannot be printed as Code 128."));
    }
  }, [labelMedicine]);

  useEffect(() => {
    if (!labelMedicine) return;
    document.body.classList.add("printing-label-sheet");
    return () => document.body.classList.remove("printing-label-sheet");
  }, [labelMedicine]);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      const target = event.target;
      const isEditing = target instanceof HTMLElement && (
        target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
      );
      if (event.key === "/" && !isEditing) {
        event.preventDefault();
        searchInput.current?.focus();
      }
      if (event.key === "Escape" && document.activeElement === searchInput.current) {
        setSearch(""); viewport.current?.scrollTo({ top: 0 });
        searchInput.current?.blur();
      }
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  function openAddForm() {
    filledPack.current = null;
    lookupVersion.current++;setSource("");
    setEditingMedicine(null);
    setDraft(emptyMedicine);
    setError("");
    setMessage("");
    setShowMedicineForm(true);
  }

  function openEditForm(medicine: Medicine) {
    filledPack.current = null;
    lookupVersion.current++;
    setEditingMedicine(medicine);
    setDraft({
      barcode: medicine.barcode,
      name: medicine.name,
      generic_name: medicine.generic_name,
      dosage: medicine.dosage,
      dosage_form: medicine.dosage_form,
      package_unit: medicine.package_unit,
      strips_per_pack: medicine.strips_per_pack, pieces_per_strip: medicine.pieces_per_strip, loose_units:medicine.loose_units,
      manufacturer: medicine.manufacturer,
      unit_price: medicine.unit_price,
      unit_cost: medicine.unit_cost,
      stock_quantity: medicine.stock_quantity,
      min_stock: medicine.min_stock,
      expiry_date: medicine.expiry_date ?? "",
    });
    setError("");
    setMessage("");
    setShowMedicineForm(true);
  }

  function openLabelDialog(medicine: Medicine) {
    setLabelLots([]); setLabelLot(""); setLotsReady(false);
    setLabelMedicine(medicine);
    setLabelCopies(1);
    setBarcodeError("");
  }

  async function handleSaveMedicine(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wasEditing = editingMedicine !== null;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const changed = Object.fromEntries(Object.entries(draft).filter(([k,v]) =>
        !editingMedicine || v !== (editingMedicine[k as keyof Medicine] ?? (k === "expiry_date" ? "" : null))));
      let savedMedicine = editingMedicine;
      if (!savedMedicine) savedMedicine = await addMedicine(draft);
      else if (Object.keys(changed).length) savedMedicine = await updateMedicine(savedMedicine.id, changed);
      setDraft(emptyMedicine);
      setEditingMedicine(null);
      setShowMedicineForm(false);
      setMessage(wasEditing
        ? t("Medicine details updated.")
        : draft.barcode?.trim()
          ? t("Medicine added to the catalog.")
          : `Medicine added with internal barcode ${savedMedicine.barcode}.`);
      await refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : t("Could not save medicine."));
    } finally {
      setSaving(false);
    }
  }

  async function handleDiscontinue(medicine: Medicine) {
    const confirmed = window.confirm(
      `Discontinue ${medicine.name}? It will be removed from inventory search and checkout. Existing invoices will be kept.`,
    );
    if (!confirmed) return;
    setError("");
    setMessage("");
    try {
      await discontinueMedicine(medicine.id);
      setMessage(`${medicine.name} was discontinued. Historical invoices remain available.`);
      await refresh();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : t("Could not discontinue this medicine."));
    }
  }

  if(insight)return <StockInsights initial={insight.view} medicine={insight.medicine} onBack={()=>setInsight(null)}/>;
  if (counting && canManage) return <StocktakePage onBack={() => { setCounting(false); refresh(); }} />;

  const {total, units: stockUnits, low: lowStock, expiring} = summary;

  return (
    <div className="page-stack inventory-page">
      {alternativeSource && <POSAlternatives source={alternativeSource} onClose={()=>setAlternativeSource(null)}/>}
      <div className="page-heading inventory-heading">
        <div>
          <p className="eyebrow">{t("CATALOG & STOCK")}</p>
          <h1>{t("Inventory")}</h1>
          <p className="page-subtitle">{canManage ? t("A clear view of medicine availability, pricing, and expiry.") : t("Find medicines and print barcode labels for the pharmacy floor.")}</p>
        </div>
        <div className="heading-actions">
          <button className="button button-secondary" onClick={()=>setInsight({view:"reference"})}>{bi("Product reference","دليل الأصناف")}</button>
          <button className="button button-secondary" onClick={()=>setInsight({view:"forecast"})}>{bi("Stock forecast","توقع النفاد")}</button>
          <button className="button button-secondary" type="button" onClick={() => void refresh()}>
            <Download size={16} /> {t("Refresh list")} </button>
          {canManage && <button className="button button-secondary" type="button" onClick={() => setCounting(true)}>
            <ClipboardCheck size={16} /> {bi("Physical stocktake", "جرد البضاعة")}</button>}
          {canManage && <button className="button button-primary" type="button" onClick={openAddForm}>
            <PackagePlus size={17} /> {t("Add medicine")} </button>}
        </div>
      </div>

      <section className="inventory-summary" aria-label={t("Inventory summary")}>
        <SummaryTile label={t("Medicine types")} value={total.toLocaleString(locale())} sublabel={t("Active catalog")} />
        <SummaryTile label={t("Units in stock")} value={new Intl.NumberFormat(locale()).format(stockUnits)} sublabel={summary.loose ? bi("Plus loose units","بالإضافة إلى وحدات مفردة") + " · " + summary.loose : t("Total catalog stock")} />
        <SummaryTile label={t("Low stock")} value={String(lowStock)} sublabel={t("At or below threshold")} tone={lowStock ? "warning" : undefined} />
        <SummaryTile label={t("Expiring soon")} value={String(expiring)} sublabel={t("Within 90 days")} tone={expiring ? "warning" : undefined} />
      </section>

      {message && <p className="inline-success" role="status">{message}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}

      <section className="panel inventory-panel">
        <div className="inventory-toolbar">
          <div className="inventory-tabs" role="group" aria-label={t("Filter inventory")}>
            {(["All medicines", "Low stock", "Expiring soon"] as const).map((option) => (
              <button
                key={t(option)}
                type="button"
                className={filter === option ? "inventory-tab inventory-tab-active" : "inventory-tab"}
                aria-pressed={filter === option}
                onClick={() => { setFilter(option); viewport.current?.scrollTo({ top: 0 }); }}
              >
                {t(option)}
                {option === "Low stock" && lowStock > 0 && <span className="tab-count">{lowStock}</span>}
              </button>
            ))}
          </div>
          <select className="inventory-search-field" aria-label={bi("Search field","نوع البحث")} value={searchField} onChange={e=>{setSearchField(e.target.value);viewport.current?.scrollTo({top:0})}}>
            <option value="all">{bi("All fields","كل الحقول")}</option><option value="ingredient">{bi("Active ingredient","المادة الفعالة")}</option><option value="company">{bi("Company","الشركة")}</option>
          </select>
          <label className="table-search">
            <Search size={16} />
            <span className="visually-hidden">{t("Search medicines")}</span>
            <input ref={searchInput} value={search} maxLength={120} onChange={(event) => { setSearch(event.target.value); viewport.current?.scrollTo({ top: 0 }); }} placeholder={searchField==="ingredient"?bi("Active ingredient","المادة الفعالة"):searchField==="company"?bi("Company","الشركة"):t("Name, barcode, or generic")} />
            <kbd>/</kbd>
          </label>
        </div>

        <div ref={viewport} className="table-wrap inventory-scroll" tabIndex={0}
          role="region" aria-label={t("Inventory")} aria-busy={loading}>
          {matched > 0 ? <table className="data-table inventory-table" aria-rowcount={matched + 1}>
              <thead>
                <tr>
                  <th>{t("Medicine")}</th>
                  <th>{t("Barcode")}</th>
                  <th>{t("Stock")}</th>
                  <th>{t("Price")}</th>
                  <th>{bi("Active ingredients", "المادة الفعالة")}</th>
                  <th>{t("Expiry date")}</th>
                  <th>{t("Status")}</th>
                  <th className="align-right">{t("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {virtualRows.length > 0 && <tr aria-hidden="true" className="inventory-spacer"><td colSpan={8} style={{height: virtualRows[0].start}} /></tr>}
                {virtualRows.map(row => {
                  const medicine = windowData.items[row.index - windowData.start];
                  if (!medicine) return <tr key={row.index} aria-rowindex={row.index + 2} className="inventory-placeholder"><td colSpan={8} style={{height: row.size}}>{t("Loading medicine catalog…")}</td></tr>;
                  const expired = isExpired(medicine.expiry_date);
                  const low = isLowStock(medicine);
                  const soon = !expired && isExpiringSoon(medicine.expiry_date);
                  return (
                    <tr key={row.index} data-index={row.index} ref={rows.measureElement} aria-rowindex={row.index + 2}>
                      <td>
                        <div className="medicine-table-name">
                          <span className="medicine-avatar"><MedicineGlyph form={medicine.dosage_form} /></span>
                          <span>
                            <button type="button" className="inventory-product-link" onClick={()=>setInsight({view:medicine.generic_name?"matching":"forecast",medicine})}>{medicine.name}</button>
                            <small>{[medicine.manufacturer, medicine.dosage, t(medicine.dosage_form)].filter(Boolean).join(" · ")}</small>
                          </span>
                        </div>
                      </td>
                      <td><span className="barcode-text">{medicine.barcode}</span></td>
                      <td>
                        <strong className={low ? "stock-low" : "stock-normal"}>{balanceText(medicine)}</strong>
                        <small className="stock-threshold">{t("Threshold")} {medicine.min_stock}</small>
                      </td>
                      <td className="price-cell">
                        <strong>{medicine.unit_price > 0 ? formatCurrency(medicine.unit_price) : bi("Price pending", "السعر غير محدد")}</strong>
                        <small className={medicine.unit_cost === null ? "cost-cell-detail cost-untracked" : "cost-cell-detail"}>
                          {medicine.unit_cost === null ? t("Cost not recorded") : `${t("Cost")} ${formatCurrency(medicine.unit_cost)}`}
                        </small>
                      </td>
                      <td className="inventory-ingredient">{medicine.generic_name ?
                        <button type="button" className="inventory-product-link" title={medicine.generic_name} onClick={()=>setInsight({view:"matching",medicine})}><bdi>{medicine.generic_name}</bdi></button> : "—"}</td>
                      <td><span className="table-muted"><CalendarClock size={14} /> {medicine.expiry_date ? formatDate(medicine.expiry_date) : "—"}</span></td>
                      <td>
                        <span className={"status-badge " + (!medicine.expiry_date ? "" : expired ? "status-danger" : low || soon ? "status-warning" : "status-good")}>
                          <span className="badge-dot" />
                          {!stockPieces(medicine) ? bi("Out of stock","نفد من الكاونتر") : !medicine.expiry_date ? bi("Awaiting receipt", "بانتظار الاستلام") : expired ? t("Expired") : low ? t("Low stock") : soon ? t("Expiring") : t("In stock")}
                        </span>
                        {(!stockPieces(medicine) || expired) && <button type="button" className="inventory-alternatives-link"
                          onClick={()=>setAlternativeSource(medicine)}>{bi("View alternatives","عرض البدائل")}</button>}
                      </td>
                      <td className="align-right inventory-actions">
                        <button type="button" className="button button-small button-secondary" onClick={() => openLabelDialog(medicine)} aria-label={`Print barcode label for ${medicine.name}`}>
                          <Barcode size={14} /> {t("Label")} </button>
                        {canManage && <button type="button" className="button button-small button-secondary" onClick={() => openEditForm(medicine)} aria-label={`Edit ${medicine.name}`}>
                          <Pencil size={14} /> {t("Edit")} </button>}
                        {canManage && <button type="button" className="button button-small button-quiet-danger" onClick={() => void handleDiscontinue(medicine)} aria-label={`Discontinue ${medicine.name}`}>
                          <Archive size={14} /> {t("Discontinue")} </button>}
                      </td>
                    </tr>
                  );
                })}
                {virtualRows.length > 0 && <tr aria-hidden="true" className="inventory-spacer"><td colSpan={8} style={{height: Math.max(0, rows.getTotalSize() - virtualRows[virtualRows.length - 1].end)}} /></tr>}
              </tbody>
            </table> : loading ? <div className="table-loading" role="status">{t("Loading medicine catalog…")}</div> : (
          <div className="empty-state">
            <span className="empty-state-icon"><CircleAlert size={22} /></span>
            <strong>{t("No medicines match these filters")}</strong>
            <span>{t("Try a different search or clear the active filter.")}</span>
            <button className="text-button" onClick={() => { setSearch(""); viewport.current?.scrollTo({ top: 0 }); setFilter("All medicines"); }}>{t("Clear filters")}</button>
          </div>
        )}
        </div>
        <div className="table-footer">
          <span>{bi("Matching products", "الأصناف المطابقة")} <strong>{matched.toLocaleString(locale())}</strong></span>
        </div>
      </section>

      {showMedicineForm && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setShowMedicineForm(false)}>
          <section
            className="modal-card medicine-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="medicine-form-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">{t("CATALOG MANAGEMENT")}</p>
                <h2 id="medicine-form-title">{editingMedicine ? t("Edit medicine") : t("Add a medicine")}</h2>
                <p>{editingMedicine ? t("Update catalog details while keeping existing invoices intact.") : t("Enter product details and the starting stock level.")}</p>
              </div>
              <button className="icon-button" type="button" aria-label={t("Close medicine form")} onClick={() => setShowMedicineForm(false)}><X size={19} /></button>
            </div>
            <form className="medicine-form" onSubmit={handleSaveMedicine}>
              <label className="field-span-two">{t("Medicine name")}<input required minLength={2} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
              <label>{bi("Active ingredients","المادة الفعالة")}<input value={draft.generic_name} onChange={(e) => setDraft({ ...draft, generic_name: e.target.value })} /></label>
              <label>{t("Barcode")} <input autoFocus={!editingMedicine} required={Boolean(editingMedicine)} minLength={editingMedicine ? 3 : undefined} value={draft.barcode ?? ""} onChange={e=>changeBarcode(e.target.value)} onKeyDown={e=>{if(!editingMedicine&&e.key==="Enter"){e.preventDefault();void lookupPack();}}} aria-describedby={!editingMedicine ? "barcode-help" : undefined} />
                {!editingMedicine&&<button type="button" className="button button-secondary" onClick={lookupPack}>{bi("Find package by barcode","بحث بباركود العبوة")}</button>}
                {source&&!editingMedicine&&<small role="status">{source}</small>}
                {!editingMedicine && <small id="barcode-help">{t("Leave blank to assign a unique internal barcode.")}</small>}
              </label>
              <label>{t("Strength / dosage")}<input placeholder={t("e.g. 500 mg")} value={draft.dosage} onChange={(e) => setDraft({ ...draft, dosage: e.target.value })} /></label>
              <label>{t("Dosage form")} <select value={draft.dosage_form} onChange={e => {const form=e.target.value;setDraft({...draft, dosage_form:form,
                package_unit: ["Syrup","Drop","Suspension","Spray"].includes(form) ? "Bottle" : ["Cream","Gel","Ointment"].includes(form) ? "Tube" : "Box",
                strips_per_pack:1,pieces_per_strip:1});}}>
                  <option value="">{bi("Unspecified", "غير محدد")}</option><option value="Tablet">{t("Tablet")}</option><option value="Capsule">{t("Capsule")}</option><option value="Syrup">{t("Syrup")}</option><option value="Injection">{t("Injection")}</option><option value="Drop">{t("Drop")}</option><option value="Cream">{t("Cream")}</option><option value="Gel">{t("Gel")}</option>
                  {Object.entries({Suspension:"معلّق",Spray:"بخاخ",Ointment:"مرهم",Ampoule:"أمبول",Sachet:"أكياس",Suppository:"لبوس",Vial:"فيال"}).map(([k,v])=><option key={k} value={k}>{bi(k,v)}</option>)}
                  {draft.dosage_form && !["Tablet","Capsule","Syrup","Injection","Drop","Cream","Gel","Suspension","Spray","Ointment","Ampoule","Sachet","Suppository","Vial"].includes(draft.dosage_form) && <option>{draft.dosage_form}</option>}
                </select>
              </label>
              <label>{bi("Whole package", "وحدة العبوة الكاملة")}<select value={draft.package_unit} onChange={e=>setDraft({...draft,package_unit:e.target.value})}>
                {Array.from(new Set(["Box","Bottle","Tube","Pack",draft.package_unit].filter(Boolean))).map(k=><option key={k} value={k}>{unitLabel(k)}</option>)}</select></label>
              {["Tablet","Capsule"].includes(draft.dosage_form) && <label>{bi("Strips per pack","عدد الشرائط في العلبة")}<input required type="number" min="1" max="1000" value={draft.strips_per_pack || ""} onChange={e=>setDraft({...draft,strips_per_pack:Number(e.target.value)})}/></label>}
              {["Tablet","Capsule","Injection","Ampoule","Sachet","Suppository","Vial"].includes(draft.dosage_form) && <label>{draft.strips_per_pack>1 ? bi("Pieces per strip","عدد الحبات في الشريط") : bi("Pieces per pack","عدد الوحدات في العبوة")}<input required type="number" min="1" max="1000" value={draft.pieces_per_strip || ""} onChange={e=>setDraft({...draft,pieces_per_strip:Number(e.target.value)})}/></label>}
              {packSize(draft)>1 && <label>{bi("Loose units","الوحدات المفردة خارج العبوات الكاملة")} · {unitLabel(pieceLabel(draft))}<input type="number" min="0" max={packSize(draft)-1} value={draft.loose_units} onChange={e=>setDraft({...draft,loose_units:Number(e.target.value)})}/></label>}
              <label>{t("Manufacturer")}<input value={draft.manufacturer} onChange={(e) => setDraft({ ...draft, manufacturer: e.target.value })} /></label>
              <label>{bi("Full pack price (EGP)","سعر العبوة الكاملة بالجنيه")}<input required={!editingMedicine || draft.stock_quantity > 0 || draft.loose_units > 0} type="number" min="0.01" step="0.01" value={draft.unit_price || ""} onChange={(e) => setDraft({ ...draft, unit_price: Number(e.target.value) })} /></label>
              <label>{t("Unit cost (EGP)")} <input type="number" min="0.01" step="0.01" value={draft.unit_cost ?? ""} onChange={(e) => setDraft({ ...draft, unit_cost: e.target.value === "" ? null : Number(e.target.value) })} aria-describedby="medicine-cost-help" />
                <small id="medicine-cost-help">{t("Optional purchase cost per package; used for gross profit reports.")}</small>
              </label>
              <label>{bi("Whole packs in stock","عدد العبوات الكاملة")}<input required type="number" min="0" step="1" value={draft.stock_quantity} onChange={(e) => setDraft({ ...draft, stock_quantity: Number(e.target.value) })} /></label>
              <label>{t("Low-stock threshold")}<input required type="number" min="0" step="1" value={draft.min_stock} onChange={(e) => setDraft({ ...draft, min_stock: Number(e.target.value) })} /></label>
              <label className="field-span-two">{t("Expiry date")}<input required={!editingMedicine || draft.stock_quantity > 0 || draft.loose_units > 0} type="date" min={editingMedicine?.expiry_date === draft.expiry_date ? undefined : new Date().toISOString().slice(0, 10)} value={draft.expiry_date} onChange={(e) => setDraft({ ...draft, expiry_date: e.target.value })} /></label>
              {error && <p className="form-error field-span-two" role="alert">{error}</p>}
              <div className="modal-actions field-span-two">
                <button className="button button-secondary" type="button" onClick={() => setShowMedicineForm(false)}>{t("Cancel")}</button>
                <button className="button button-primary" type="submit" disabled={saving}>{saving ? t("Saving…") : editingMedicine ? t("Save changes") : t("Save medicine")}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      {labelMedicine && (
        <>
          <div className="modal-backdrop" role="presentation" onMouseDown={() => setLabelMedicine(null)}>
            <section className="modal-card label-modal" role="dialog" aria-modal="true" aria-labelledby="label-dialog-title" onMouseDown={(event) => event.stopPropagation()}>
              <div className="modal-heading">
                <div>
                  <p className="eyebrow">{t("INVENTORY LABELS")}</p>
                  <h2 id="label-dialog-title">{t("Print barcode label")}</h2>
                  <p>{labelMedicine.name}{labelMedicine.dosage ? ` · ${labelMedicine.dosage}` : ""}</p>
                </div>
                <button className="icon-button" type="button" aria-label={t("Close label dialog")} onClick={() => setLabelMedicine(null)}><X size={19} /></button>
              </div>
              <div className="label-dialog-content">
                {labelLots.length > 0 && <label className="label-copy-control">{bi("Label stock / batch", "مكان العبوات والتشغيلة")}
                  <select value={labelLot} onChange={e => setLabelLot(e.target.value)}>
                    <option value="">{counterExpiry ? bi("Sales counter", "كاونتر البيع") + " · " + counterExpiry : bi("Choose a batch", "اختر التشغيلة")}</option>
                    {labelLots.map(l => <option value={l.id} key={l.id}>{l.warehouse} · {l.batch} · {l.expires}</option>)}
                  </select></label>}
                <div className="label-preview-card" aria-label={t("Barcode label preview")}>
                  <strong dir="auto">{labelMedicine.name}</strong>
                  <LabelExpiry date={labelExpiry} />
                  <svg ref={barcodePreview} className="label-preview-barcode" role="img" aria-label={`Code 128 barcode ${labelMedicine.barcode}`} />
                  <code>{labelMedicine.barcode}</code>
                </div>
                {barcodeError && <p className="inline-error" role="alert">{barcodeError}</p>}
                <label className="label-copy-control">{t("Number of labels")} <input type="number" min="1" max="24" step="1" value={labelCopies} onChange={(event) => setLabelCopies(Math.max(1, Math.min(24, Number(event.target.value) || 1)))} />
                </label>
                <p className="label-print-help">{prefs.labelSize==="A4"?t("A4 · 3 × 8 · 64 × 34 mm"):prefs.labelSize+t(" mm")} · {bi("Print at 100% scale.","اطبع بالمقاس الفعلي.")}</p>
                <div className="modal-actions">
                  <button className="button button-secondary" type="button" onClick={() => setLabelMedicine(null)}>{t("Cancel")}</button>
                  <button className="button button-primary" type="button" disabled={!barcodeReady || !lotsReady || (labelLots.length > 0 && !labelExpiry)} onClick={() => printDocument("label",document.querySelector(".label-print-sheet")).catch(e=>setBarcodeError(String(e)))}>
                    <Printer size={16} /> {t("Print")} {labelCopies} {labelCopies === 1 ? t("label") : t("labels")}
                  </button>
                </div>
              </div>
            </section>
          </div>
          {createPortal(
            <div className="label-print-sheet" aria-hidden="true">
              {Array.from({ length: labelCopies }, (_, index) => (
                <div className="print-label" key={`${labelMedicine.id}-${index}`}>
                  <strong dir="auto">{labelMedicine.name}</strong>
                  <LabelExpiry date={labelExpiry} />
                  <LabelBarcode value={labelMedicine.barcode} />
                  <code>{labelMedicine.barcode}</code>
                </div>
              ))}
            </div>,
            document.body,
          )}
        </>
      )}
    </div>
  );
}

function LabelExpiry({ date }: { date: string | null }) {
  return <span className="label-expiry">{bi("Expiry", "الصلاحية")} · <bdi>{date || bi("Not recorded", "غير مسجّلة")}</bdi></span>;
}

function LabelBarcode({ value }: { value: string }) {
  const svg = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!svg.current) return;
    try {
      JsBarcode(svg.current, value, {
        format: "CODE128",
        displayValue: false,
        lineColor: "#000000",
        width: 1.45,
        height: 54,
        margin: 0,
      });
    } catch {
      svg.current.replaceChildren();
    }
  }, [value]);

  return <svg ref={svg} className="print-label-barcode" role="img" aria-label={`Code 128 barcode ${value}`} />;
}

function SummaryTile({ label, value, sublabel, tone }: { label: string; value: string; sublabel: string; tone?: "warning" }) {
  return (
    <article className={"inventory-summary-tile" + (tone ? " summary-warning" : "")}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{sublabel}</small>
    </article>
  );
}

function MedicineGlyph({ form }: { form: string }) {
  return <span className="medicine-glyph" aria-label={form}>{form.toLowerCase().includes("syrup") ? "S" : form.toLowerCase().includes("cream") || form.toLowerCase().includes("gel") ? "G" : "T"}</span>;
}

function isExpiringSoon(dateText: string | null): boolean {
  const expiry = new Date(dateText + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const daysAway = (expiry.getTime() - today.getTime()) / 86_400_000;
  return daysAway > 0 && daysAway <= 90;
}

function isExpired(dateText: string | null): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(dateText + "T00:00:00") <= today;
}

function isLowStock(medicine: Medicine): boolean {
  return !!medicine.expiry_date && !isExpired(medicine.expiry_date) && (medicine.stock_quantity < medicine.min_stock || (medicine.stock_quantity === medicine.min_stock && !medicine.loose_units));
}
