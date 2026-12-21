import { englishDigits } from "../digits";
import { InventoryTable } from "../components/InventoryTable";
import { t } from "../i18n";
import { packSize, stockPieces, unitLabel, pieceLabel } from "../packageUnits";
import { POSAlternatives } from "../components/POSAlternatives";
import { StockInsights, type StockView } from "../components/StockInsights";
import { StocktakePage } from "./StocktakePage";
import { ClipboardCheck, PackagePlus, Printer, RefreshCw, X } from "lucide-react";
import { Activity, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import JsBarcode from "jsbarcode";
import { addMedicine, discontinueMedicine, reactivateMedicine, updateMedicine, request } from "../api";
import { bi, prefs } from "../preferences";
import { printDocument } from "../printing";
import { packageBarcode } from "../barcodes";
import type { Medicine, NewMedicine } from "../types";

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
  const [counting, setCounting] = useState(false);
  const [revision, setRevision] = useState(0);

  const [showMedicineForm, setShowMedicineForm] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState<Medicine | null>(null);
  const [draft, setDraft] = useState<NewMedicine>(emptyMedicine);
  const [labelMedicine, setLabelMedicine] = useState<Medicine | null>(null);
  const [labelPharmacy, setLabelPharmacy] = useState("");
  const [labelLots, setLabelLots] = useState<{id: number; batch: string; expires: string; warehouse: string}[]>([]);
  const [labelLot, setLabelLot] = useState("");
  const [lotsReady, setLotsReady] = useState(false);
  const counterExpiry = labelMedicine && stockPieces(labelMedicine) ? labelMedicine.expiry_date : null;
  const labelExpiry = labelLot ? labelLots.find(l => String(l.id) === labelLot)?.expires ?? null : counterExpiry;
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
      barcode: englishDigits(value),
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
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const barcodePreview = useRef<SVGSVGElement>(null);

  function refresh() {
    setRevision(value => value + 1);
  }

  useEffect(() => {
    if (!labelMedicine) return;
    const controller = new AbortController();
    request<{name:string}>("/receipt-layout/label", {signal:controller.signal})
      .then(({name}) => {
        if (!controller.signal.aborted) setLabelPharmacy(current => current || name);
      })
      .catch(() => { /* A name can still be entered for this label. */ });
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
        lineColor: "#000",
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
    setLabelLots([]); setLabelLot(""); setLotsReady(false); setLabelPharmacy("");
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
          : bi(`Medicine added with internal barcode ${savedMedicine.barcode}.`, `تمت إضافة الصنف بالباركود الداخلي ${savedMedicine.barcode}.`));
      refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : t("Could not save medicine."));
    } finally {
      setSaving(false);
    }
  }

  async function changeAvailability(medicine: Medicine) {
    const question = medicine.is_active
      ? bi(`Discontinue ${medicine.name}? It will be removed from inventory search and checkout. Existing invoices will be kept.`,
        `إيقاف الصنف «${medicine.name}»؟ سيختفي من بحث المخزون ونقطة البيع، وستظل الفواتير السابقة محفوظة.`)
      : bi(`Reactivate ${medicine.name} in inventory and checkout?`, `إعادة تفعيل «${medicine.name}» في المخزون ونقطة البيع؟`);
    if (!window.confirm(question)) return;
    setError("");
    setMessage("");
    try {
      if (medicine.is_active) {
        await discontinueMedicine(medicine.id);
        setMessage(bi(`${medicine.name} was discontinued. Historical invoices remain available.`, `تم إيقاف «${medicine.name}» مع الاحتفاظ بالفواتير السابقة.`));
      } else {
        await reactivateMedicine(medicine.id);
        setMessage(bi(`${medicine.name} is active again.`, `تمت إعادة تفعيل «${medicine.name}».`));
      }
      refresh();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : bi("Could not update product status.", "تعذّر تغيير حالة الصنف."));
    }
  }

  return <>
    {insight && <StockInsights initial={insight.view} medicine={insight.medicine} onBack={() => setInsight(null)}/>}
    {counting && canManage && <StocktakePage onBack={() => { setCounting(false); refresh(); }}/>}
    <Activity mode={insight || (counting && canManage) ? "hidden" : "visible"}>
    <div className="page-stack inventory-page">
      {alternativeSource && <POSAlternatives source={alternativeSource} onClose={()=>setAlternativeSource(null)}/>}
      <div className="page-heading inventory-heading">
        <div>
          <h1>{bi("Medicine inventory", "مخزون الأدوية")}</h1>
        </div>
        <div className="heading-actions">
          <button className="button button-secondary" onClick={()=>setInsight({view:"reference"})}>{bi("Product reference","دليل الأصناف")}</button>
          <button className="button button-secondary" onClick={()=>setInsight({view:"forecast"})}>{bi("Stock forecast","توقع النفاد")}</button>
          <button className="button button-secondary" type="button" onClick={() => void refresh()}>
            <RefreshCw size={16} /> {t("Refresh list")} </button>
          {canManage && <button className="button button-secondary" type="button" onClick={() => setCounting(true)}>
            <ClipboardCheck size={16} /> {bi("Physical stocktake", "جرد البضاعة")}</button>}
          {canManage && <button className="button button-primary" type="button" onClick={openAddForm}>
            <PackagePlus size={17} /> {t("Add medicine")} </button>}
        </div>
      </div>

      {message && <p className="inline-success" role="status">{message}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}

      <InventoryTable
        revision={revision}
        modalOpen={showMedicineForm || !!labelMedicine || !!alternativeSource}
        canManage={canManage}
        onEdit={openEditForm}
        onLabel={openLabelDialog}
        onAlternatives={setAlternativeSource}
        onInsight={(view, medicine) => setInsight({ view, medicine })}
        onAvailability={changeAvailability}
      />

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
                  <p>{englishDigits(labelMedicine.name)}{labelMedicine.dosage ? ` · ${labelMedicine.dosage}` : ""}</p>
                </div>
                <button className="icon-button" type="button" aria-label={t("Close label dialog")} onClick={() => setLabelMedicine(null)}><X size={19} /></button>
              </div>
              <div className="label-dialog-content">
                <label className="label-copy-control label-pharmacy-field">{bi("Pharmacy name", "اسم الصيدلية")}
                  <input dir="auto" maxLength={100} value={labelPharmacy} onChange={e => setLabelPharmacy(e.target.value)}
                    placeholder={bi("Name on this label", "الاسم المطبوع على الملصق")} />
                </label>
                {labelLots.length > 0 && <label className="label-copy-control">{bi("Label stock / batch", "مكان العبوات والتشغيلة")}
                  <select value={labelLot} onChange={e => setLabelLot(e.target.value)}>
                    <option value="">{counterExpiry ? bi("Sales counter", "كاونتر البيع") + " · " + counterExpiry : bi("Choose a batch", "اختر التشغيلة")}</option>
                    {labelLots.map(l => <option value={l.id} key={l.id}>{l.warehouse} · {englishDigits(l.batch)} · {l.expires}</option>)}
                  </select></label>}
                {lotsReady && !labelExpiry && <p className="inline-error" role="status">{labelLots.length
                  ? bi("Select a batch to print its expiry.", "اختار التشغيلة عشان تطبع تاريخ الصلاحية.")
                  : bi("No dated stock. Record the batch expiry before printing.", "مفيش رصيد بتاريخ صلاحية. سجّل صلاحية التشغيلة قبل الطباعة.")}</p>}
                <div className="label-preview-card" aria-label={t("Barcode label preview")}>
                  <span className="label-pharmacy" dir="auto">{englishDigits(labelPharmacy.trim())}</span>
                  <strong dir="auto">{englishDigits(labelMedicine.name)}</strong>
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
                  <button className="button button-primary" type="button" disabled={!barcodeReady || !lotsReady || !labelPharmacy.trim() || !labelExpiry} onClick={() => printDocument("label",document.querySelector(".label-print-sheet")).catch(e=>setBarcodeError(String(e)))}>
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
                  <span className="label-pharmacy" dir="auto">{englishDigits(labelPharmacy.trim())}</span>
                  <strong dir="auto">{englishDigits(labelMedicine.name)}</strong>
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
    </Activity>
  </>;
}

function LabelExpiry({ date }: { date: string | null }) {
  return <span className="label-expiry">{bi("EXP", "انتهاء الصلاحية")} <bdi dir="ltr">{date ? date.split("-").reverse().join("/") : "—"}</bdi></span>;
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
