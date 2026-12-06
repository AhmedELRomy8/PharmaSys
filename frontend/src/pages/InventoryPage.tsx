import { Archive, CalendarClock, CircleAlert, Download, PackagePlus, Pencil, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { addMedicine, discontinueMedicine, listMedicines, updateMedicine } from "../api";
import { formatCurrency, formatDate } from "../format";
import type { Medicine, NewMedicine } from "../types";

type InventoryFilter = "All medicines" | "Low stock" | "Expiring soon";

const emptyMedicine: NewMedicine = {
  barcode: "",
  name: "",
  generic_name: "",
  dosage: "",
  dosage_form: "Tablet",
  package_unit: "Box",
  manufacturer: "",
  unit_price: 0,
  unit_cost: null,
  stock_quantity: 0,
  min_stock: 10,
  expiry_date: "",
};

export function InventoryPage() {
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<InventoryFilter>("All medicines");
  const [showMedicineForm, setShowMedicineForm] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState<Medicine | null>(null);
  const [draft, setDraft] = useState<NewMedicine>(emptyMedicine);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);

  async function refresh() {
    setLoading(true);
    try {
      setMedicines(await listMedicines());
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load inventory.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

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
        setSearch("");
        searchInput.current?.blur();
      }
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  const visibleMedicines = useMemo(() => {
    const query = search.trim().toLowerCase();
    return medicines.filter((medicine) => {
      const matchesSearch = !query || [
        medicine.name,
        medicine.generic_name,
        medicine.barcode,
        medicine.manufacturer,
      ].some((value) => value.toLowerCase().includes(query));
      const low = isLowStock(medicine);
      const expiring = isExpiringSoon(medicine.expiry_date);
      const matchesFilter =
        filter === "All medicines" ||
        (filter === "Low stock" && low) ||
        (filter === "Expiring soon" && expiring);
      return matchesSearch && matchesFilter;
    });
  }, [filter, medicines, search]);

  function openAddForm() {
    setEditingMedicine(null);
    setDraft(emptyMedicine);
    setError("");
    setMessage("");
    setShowMedicineForm(true);
  }

  function openEditForm(medicine: Medicine) {
    setEditingMedicine(medicine);
    setDraft({
      barcode: medicine.barcode,
      name: medicine.name,
      generic_name: medicine.generic_name,
      dosage: medicine.dosage,
      dosage_form: medicine.dosage_form,
      package_unit: medicine.package_unit,
      manufacturer: medicine.manufacturer,
      unit_price: medicine.unit_price,
      unit_cost: medicine.unit_cost,
      stock_quantity: medicine.stock_quantity,
      min_stock: medicine.min_stock,
      expiry_date: medicine.expiry_date,
    });
    setError("");
    setMessage("");
    setShowMedicineForm(true);
  }

  async function handleSaveMedicine(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const wasEditing = editingMedicine !== null;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      if (editingMedicine) await updateMedicine(editingMedicine.id, draft);
      else await addMedicine(draft);
      setDraft(emptyMedicine);
      setEditingMedicine(null);
      setShowMedicineForm(false);
      setMessage(wasEditing ? "Medicine details updated." : "Medicine added to the catalog.");
      await refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save medicine.");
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
      setError(updateError instanceof Error ? updateError.message : "Could not discontinue this medicine.");
    }
  }

  const stockUnits = medicines.filter((medicine) => !isExpired(medicine.expiry_date))
    .reduce((total, medicine) => total + medicine.stock_quantity, 0);
  const lowStock = medicines.filter(isLowStock).length;
  const expiring = medicines.filter((medicine) => isExpiringSoon(medicine.expiry_date)).length;

  return (
    <div className="page-stack">
      <div className="page-heading inventory-heading">
        <div>
          <p className="eyebrow">CATALOG & STOCK</p>
          <h1>Inventory</h1>
          <p className="page-subtitle">A clear view of medicine availability, pricing, and expiry.</p>
        </div>
        <div className="heading-actions">
          <button className="button button-secondary" type="button" onClick={() => void refresh()}>
            <Download size={16} /> Refresh list
          </button>
          <button className="button button-primary" type="button" onClick={openAddForm}>
            <PackagePlus size={17} /> Add medicine
          </button>
        </div>
      </div>

      <section className="inventory-summary" aria-label="Inventory summary">
        <SummaryTile label="Medicine types" value={String(medicines.length)} sublabel="Active catalog" />
        <SummaryTile label="Units in stock" value={new Intl.NumberFormat("en-EG").format(stockUnits)} sublabel="Total catalog stock" />
        <SummaryTile label="Low stock" value={String(lowStock)} sublabel="At or below threshold" tone={lowStock ? "warning" : undefined} />
        <SummaryTile label="Expiring soon" value={String(expiring)} sublabel="Within 90 days" tone={expiring ? "warning" : undefined} />
      </section>

      {message && <p className="inline-success" role="status">{message}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}

      <section className="panel inventory-panel">
        <div className="inventory-toolbar">
          <div className="inventory-tabs" role="group" aria-label="Filter inventory">
            {(["All medicines", "Low stock", "Expiring soon"] as const).map((option) => (
              <button
                key={option}
                type="button"
                className={filter === option ? "inventory-tab inventory-tab-active" : "inventory-tab"}
                aria-pressed={filter === option}
                onClick={() => setFilter(option)}
              >
                {option}
                {option === "Low stock" && lowStock > 0 && <span className="tab-count">{lowStock}</span>}
              </button>
            ))}
          </div>
          <label className="table-search">
            <Search size={16} />
            <span className="visually-hidden">Search medicines</span>
            <input ref={searchInput} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, barcode, or generic" />
            <kbd>/</kbd>
          </label>
        </div>

        {loading ? (
          <div className="table-loading" aria-live="polite">Loading medicine catalog…</div>
        ) : visibleMedicines.length ? (
          <div className="table-wrap">
            <table className="data-table inventory-table">
              <thead>
                <tr>
                  <th>Medicine</th>
                  <th>Barcode</th>
                  <th>Stock</th>
                  <th>Price</th>
                  <th>Expiry date</th>
                  <th>Status</th>
                  <th className="align-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleMedicines.map((medicine) => {
                  const expired = isExpired(medicine.expiry_date);
                  const low = isLowStock(medicine);
                  const soon = !expired && isExpiringSoon(medicine.expiry_date);
                  return (
                    <tr key={medicine.id}>
                      <td>
                        <div className="medicine-table-name">
                          <span className="medicine-avatar"><MedicineGlyph form={medicine.dosage_form} /></span>
                          <span>
                            <strong>{medicine.name}</strong>
                            <small>{medicine.dosage} · {medicine.package_unit}</small>
                          </span>
                        </div>
                      </td>
                      <td><span className="barcode-text">{medicine.barcode}</span></td>
                      <td>
                        <strong className={low ? "stock-low" : "stock-normal"}>{medicine.stock_quantity}</strong>
                        <small className="stock-threshold">Threshold {medicine.min_stock}</small>
                      </td>
                      <td className="price-cell">
                        <strong>{formatCurrency(medicine.unit_price)}</strong>
                        <small className={medicine.unit_cost === null ? "cost-cell-detail cost-untracked" : "cost-cell-detail"}>
                          {medicine.unit_cost === null ? "Cost not recorded" : `Cost ${formatCurrency(medicine.unit_cost)}`}
                        </small>
                      </td>
                      <td><span className="table-muted"><CalendarClock size={14} /> {formatDate(medicine.expiry_date)}</span></td>
                      <td>
                        <span className={"status-badge " + (expired ? "status-danger" : low || soon ? "status-warning" : "status-good")}>
                          <span className="badge-dot" />
                          {expired ? "Expired" : low ? "Low stock" : soon ? "Expiring" : "In stock"}
                        </span>
                      </td>
                      <td className="align-right inventory-actions">
                        <button type="button" className="button button-small button-secondary" onClick={() => openEditForm(medicine)} aria-label={`Edit ${medicine.name}`}>
                          <Pencil size={14} /> Edit
                        </button>
                        <button type="button" className="button button-small button-quiet-danger" onClick={() => void handleDiscontinue(medicine)} aria-label={`Discontinue ${medicine.name}`}>
                          <Archive size={14} /> Discontinue
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <span className="empty-state-icon"><CircleAlert size={22} /></span>
            <strong>No medicines match these filters</strong>
            <span>Try a different search or clear the active filter.</span>
            <button className="text-button" onClick={() => { setSearch(""); setFilter("All medicines"); }}>Clear filters</button>
          </div>
        )}
        <div className="table-footer">
          <span>Showing <strong>{visibleMedicines.length}</strong> of <strong>{medicines.length}</strong> medicines</span>
          <span>Inventory updates after each completed sale</span>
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
                <p className="eyebrow">CATALOG MANAGEMENT</p>
                <h2 id="medicine-form-title">{editingMedicine ? "Edit medicine" : "Add a medicine"}</h2>
                <p>{editingMedicine ? "Update catalog details while keeping existing invoices intact." : "Enter product details and the starting stock level."}</p>
              </div>
              <button className="icon-button" type="button" aria-label="Close medicine form" onClick={() => setShowMedicineForm(false)}><X size={19} /></button>
            </div>
            <form className="medicine-form" onSubmit={handleSaveMedicine}>
              <label className="field-span-two">Medicine name<input required minLength={2} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
              <label>Generic name<input value={draft.generic_name} onChange={(e) => setDraft({ ...draft, generic_name: e.target.value })} /></label>
              <label>Barcode<input required minLength={3} value={draft.barcode} onChange={(e) => setDraft({ ...draft, barcode: e.target.value })} /></label>
              <label>Strength / dosage<input placeholder="e.g. 500 mg" value={draft.dosage} onChange={(e) => setDraft({ ...draft, dosage: e.target.value })} /></label>
              <label>Dosage form
                <select value={draft.dosage_form} onChange={(e) => setDraft({ ...draft, dosage_form: e.target.value })}>
                  <option>Tablet</option><option>Capsule</option><option>Syrup</option><option>Injection</option><option>Drop</option><option>Cream</option><option>Gel</option>
                </select>
              </label>
              <label>Package unit<input required value={draft.package_unit} onChange={(e) => setDraft({ ...draft, package_unit: e.target.value })} /></label>
              <label>Manufacturer<input value={draft.manufacturer} onChange={(e) => setDraft({ ...draft, manufacturer: e.target.value })} /></label>
              <label>Unit price (EGP)<input required type="number" min="0.01" step="0.01" value={draft.unit_price || ""} onChange={(e) => setDraft({ ...draft, unit_price: Number(e.target.value) })} /></label>
              <label>Unit cost (EGP)
                <input type="number" min="0.01" step="0.01" value={draft.unit_cost ?? ""} onChange={(e) => setDraft({ ...draft, unit_cost: e.target.value === "" ? null : Number(e.target.value) })} aria-describedby="medicine-cost-help" />
                <small id="medicine-cost-help">Optional purchase cost per package; used for gross profit reports.</small>
              </label>
              <label>{editingMedicine ? "Stock quantity" : "Starting stock"}<input required type="number" min="0" step="1" value={draft.stock_quantity} onChange={(e) => setDraft({ ...draft, stock_quantity: Number(e.target.value) })} /></label>
              <label>Low-stock threshold<input required type="number" min="0" step="1" value={draft.min_stock} onChange={(e) => setDraft({ ...draft, min_stock: Number(e.target.value) })} /></label>
              <label className="field-span-two">Expiry date<input required type="date" min={new Date().toISOString().slice(0, 10)} value={draft.expiry_date} onChange={(e) => setDraft({ ...draft, expiry_date: e.target.value })} /></label>
              {error && <p className="form-error field-span-two" role="alert">{error}</p>}
              <div className="modal-actions field-span-two">
                <button className="button button-secondary" type="button" onClick={() => setShowMedicineForm(false)}>Cancel</button>
                <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving…" : editingMedicine ? "Save changes" : "Save medicine"}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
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

function isExpiringSoon(dateText: string): boolean {
  const expiry = new Date(dateText + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const daysAway = (expiry.getTime() - today.getTime()) / 86_400_000;
  return daysAway > 0 && daysAway <= 90;
}

function isExpired(dateText: string): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return new Date(dateText + "T00:00:00") <= today;
}

function isLowStock(medicine: Medicine): boolean {
  return !isExpired(medicine.expiry_date) && medicine.stock_quantity <= medicine.min_stock;
}
