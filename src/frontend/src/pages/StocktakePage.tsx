import { englishDigits } from "../digits";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ClipboardCheck } from "lucide-react";
import { request } from "../api";
import { balanceText, packSize, pieceLabel, unitLabel } from "../packageUnits";
import { ProductPicker } from "../components/ProductPicker";
import { formatDateTime } from "../format";
import { bi } from "../preferences";
import type { Medicine } from "../types";

type Warehouse = { id: number; name: string };
type Lot = { id: number; warehouse_id: number; batch: string; expires: string; remaining: number; reference: string | null };
type Entry = { id: number; name: string; warehouse: string | null; batch: string | null; expires: string | null;
  loose_before:number; loose_counted:number; loose_label:string; before: number; counted: number; note: string; operator: string; created_at: string };

export function StocktakePage({ onBack }: { onBack: () => void }) {
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [place, setPlace] = useState("");
  const [product, setProduct] = useState<Medicine>();
  const [lots, setLots] = useState<Lot[] | null>(null);
  const [lotKey, setLotKey] = useState("");
  const [loose,setLoose] = useState(0);
  const [count, setCount] = useState("");
  const [batch, setBatch] = useState("");
  const [expiry, setExpiry] = useState("");
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sequence, setSequence] = useState(0);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [more, setMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const lastRequest = useRef({ body: "", id: "" });
  const lot = lots?.find(item => String(item.id) === lotKey);
  const newLot = !!place && lotKey === "new";
  const expected = place ? lot?.remaining ?? 0 : product?.stock_quantity ?? 0;
  const ready = !!product && (!place || (!!lots && (!!lot || newLot)));
  const splitPack = !place && product && packSize(product) > 1;
  const difference = count === "" ? null : splitPack
    ? (Number(count) - expected) * packSize(product) + loose - product.loose_units
    : Number(count) - expected;
  const counter = bi("Sales counter", "كاونتر البيع");

  useEffect(() => {
    request<Warehouse[]>("/stocktakes/warehouses").then(setWarehouses).catch(e => setError(String(e)));
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    request<Entry[]>("/stocktakes", { signal: controller.signal }).then(rows => {
      if (!controller.signal.aborted) { setEntries(rows); setMore(rows.length === 30); }
    }).catch(e => { if (!controller.signal.aborted) setError(String(e)); });
    return () => controller.abort();
  }, [sequence]);
  useEffect(() => {
    if (!place || !product) return;
    const controller = new AbortController();
    request<Lot[]>("/stocktakes/lots/" + product.id, { signal: controller.signal }).then(response => {
      if (controller.signal.aborted) return;
      const available = response.filter(item => String(item.warehouse_id) === place);
      setLots(available);
      setLotKey(available.length ? "" : "new");
    }).catch(e => { if (!controller.signal.aborted) setError(String(e)); });
    return () => controller.abort();
  }, [place, product]);

  function selectProduct(value?: Medicine) {
    setLoose(value?.loose_units ?? 0); setProduct(value); setCount(""); setBatch(""); setCost(""); setNote("");
    setPrice(value?.unit_price ? String(value.unit_price) : "");
    setExpiry(""); setLots(null); setLotKey(""); setError("");
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!ready || busy || count === "") return;
    const values = { ...(!place && packSize(product)>1 ? {expected_loose:product.loose_units,counted_loose:loose} : {}), medicine_id: product.id, expected, counted: Number(count), note,
      warehouse_id: place ? Number(place) : null, lot_id: lot?.id ?? null,
      batch: newLot ? batch.trim() : null, expires: newLot || (!place && ((!expected && !product.loose_units) || !product.expiry_date)) ? expiry || null : null,
      retail_price: !product.unit_price && (Number(count) > 0 || (!place && loose>0)) ? price || null : null,
      unit_cost: newLot || (!place && !expected && !product.loose_units) ? cost || null : null };
    const body = JSON.stringify(values);
    if (lastRequest.current.body !== body) lastRequest.current = { body, id: crypto.randomUUID() };
    setBusy(true); setError(""); setMessage("");
    try {
      await request("/stocktakes", { method: "POST", body: JSON.stringify({ ...values, request_id: lastRequest.current.id }) });
      setMessage(product.name + " · " + bi("Count recorded", "تم تسجيل الجرد") + " · " + count);
      selectProduct(); setSequence(n => n + 1); lastRequest.current = { body: "", id: "" };
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  async function older() {
    setLoadingOlder(true);
    try {
      const rows = await request<Entry[]>("/stocktakes?before_id=" + entries[entries.length - 1].id);
      setEntries(current => [...current, ...rows.filter(row => !current.some(entry => entry.id === row.id))]);
      setMore(rows.length === 30);
    } catch (e) { setError(String(e)); } finally { setLoadingOlder(false); }
  }
  return <section className="station-page stocktake-page">
    <header className="page-heading">
      <div><h1>{bi("Physical stocktake", "جرد البضاعة")}</h1>
        <p className="page-subtitle">{bi("Count the packs on hand at one location, including stock held before installation.", "عُدّ العبوات الموجودة فعليًا في كل مكان، بما فيها البضاعة الموجودة قبل تشغيل البرنامج.")}</p></div>
      <button type="button" className="button button-secondary" disabled={busy} onClick={onBack}><ArrowLeft size={16}/>{bi("Inventory", "المخزون")}</button>
    </header>
    {message && <p className="inline-success" role="status">{message}</p>}
    {error && <p className="inline-error" role="alert">{error}</p>}
    <form className="station-panel" onSubmit={save}>
      <fieldset disabled={busy} className="count-fields">
        <label>{bi("Count location", "مكان الجرد")}<select value={place} onChange={e => { setPlace(e.target.value); selectProduct(); setSequence(n => n + 1); }}>
          <option value="">{counter}</option>{warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select></label>
        <ProductPicker key={sequence} value={product ? String(product.id) : ""} name={product?.name ?? ""} onChange={selectProduct}/>
        {place && product && <label>{bi("Warehouse lot", "تشغيلة المخزن")}<select required value={lotKey} disabled={!lots} onChange={e => { setLotKey(e.target.value); setCount(""); setExpiry(""); setBatch(""); setCost(""); }}>
          <option value="">{bi("Select a lot", "اختر التشغيلة")}</option>{lots?.map(l => <option value={l.id} key={l.id}>{englishDigits(l.batch)} · {l.expires} · {l.remaining}{l.reference ? " · " + englishDigits(l.reference) : ""}</option>)}
          <option value="new">{bi("New opening lot", "تشغيلة افتتاحية جديدة")}</option>
        </select></label>}
        {ready && <><div className="station-fields">
          {newLot && <label>{bi("Batch on pack", "رقم التشغيلة على العبوة")}<input required maxLength={100} value={batch} onChange={e => setBatch(englishDigits(e.target.value))}/></label>}
          {!place && packSize(product)>1 && <label>{bi("Counted loose units", "عدد الوحدات المفردة الفعلي")} · {unitLabel(pieceLabel(product))}
            <input type="number" required min="0" max={packSize(product)-1} value={loose} onChange={e=>setLoose(Number(e.target.value))}/></label>}
          <label>{bi("Counted packs", "عدد العبوات الفعلي")}<input required type="number" min={newLot ? 1 : 0} max="1000000000" step="1" value={count} onChange={e => setCount(e.target.value)}/></label>
          {(newLot || (!place && ((!expected && !product.loose_units) || !product.expiry_date))) && <label>{bi("Expiry on pack", "الصلاحية على العبوة")}<input required={(Number(count) > 0 || (!place && loose>0))} type="date" value={expiry} onChange={e => setExpiry(e.target.value)}/></label>}
          {!product.unit_price && (Number(count) > 0 || (!place && loose>0)) && <label>{bi("Retail price (EGP)", "سعر الجمهور (جنيه)")}<input required type="number" min="0.01" step="0.01" value={price} onChange={e => setPrice(e.target.value)}/></label>}
          {(newLot || (!place && !expected && !product.loose_units)) && <label>{bi("Unit cost (optional)", "تكلفة العبوة (اختياري)")}<input type="number" min="0.01" step="0.01" value={cost} onChange={e => setCost(e.target.value)}/></label>}
        </div>
        <label>{bi("Count note (optional)", "ملاحظة الجرد (اختياري)")}<input value={note} maxLength={200} onChange={e => setNote(e.target.value)} /></label>
        <div className="purchase-totals" aria-live="polite">
          {(lot || (!place && (expected > 0 || product.loose_units > 0))) && <span>{bi("Expiry", "الصلاحية")} <bdi>{lot?.expires ?? product.expiry_date}</bdi></span>}
          <span>{bi("On record", "الرصيد المسجّل")} <strong>{place ? expected : balanceText(product)}</strong></span>
          <span>{difference === null ? bi("Difference", "الفرق") : difference < 0 ? bi("Shortage", "عجز") : difference > 0 ? bi("Surplus", "زيادة") : bi("Matched", "مطابق")} <strong>{difference === null ? "—" : Math.abs(difference)}{difference !== null && splitPack && " " + unitLabel(pieceLabel(product))}</strong></span>
          <button className="button button-primary" disabled={count === ""}><ClipboardCheck size={16}/>{bi("Record count", "تسجيل الجرد")}</button>
        </div></>}
      </fieldset>
    </form>
    <section className="station-panel"><h2>{bi("Count history", "سجل الجرد")}</h2>
      {entries.length ? <div className="station-scroll"><table><thead><tr>{[bi("Product / lot", "الصنف / التشغيلة"),bi("Location", "المكان"),bi("Before", "قبل"),bi("Counted", "الفعلي"),bi("Difference", "الفرق"),bi("Recorded by", "سجّل الجرد"),bi("Date", "التاريخ"),bi("Note", "ملاحظة")].map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{entries.map(e => <tr key={e.id}><td>{e.name}<small>{[englishDigits(e.batch ?? ""),e.expires].filter(Boolean).join(" · ")}</small></td><td>{e.warehouse ?? counter}</td><td>{e.before}{!!e.loose_before && " + "+e.loose_before+" "+unitLabel(e.loose_label)}</td><td>{e.counted}{!!e.loose_counted && " + "+e.loose_counted+" "+unitLabel(e.loose_label)}</td><td><bdi>{e.counted > e.before ? "+" : ""}{e.counted - e.before}{e.loose_counted!==e.loose_before && " / "+(e.loose_counted-e.loose_before)+" "+unitLabel(e.loose_label)}</bdi></td><td>{e.operator}</td><td>{formatDateTime(e.created_at)}</td><td>{e.note}</td></tr>)}</tbody>
      </table></div> : <p>{bi("No counts recorded yet.", "لم يُسجّل جرد بعد.")}</p>}
      {more && <button className="button button-secondary" disabled={loadingOlder} onClick={() => void older()}>{bi("Show older counts", "عرض الجرد الأقدم")}</button>}
    </section>
  </section>;
}
