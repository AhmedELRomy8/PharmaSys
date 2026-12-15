import { englishDigits } from "../digits";
import { useEffect, useState } from "react";
import { pieceLabel, unitLabel } from "../packageUnits";
import { request } from "../api";
import { formatDate } from "../format";
import { bi } from "../preferences";
import type { Medicine } from "../types";

export type StockView = "forecast" | "reference" | "matching";
type Product = {id:number;name:string;arabic?:string;ingredient?:string;company?:string;route?:string;manufacturer?:string;
  loose_units?:number;pieces_per_strip?:number;dosage?:string;dosage_form?:string;stock_quantity?:number;expiry_date?:string|null;available?:boolean};
type Prediction = {id:number;name:string;stock:number;daily_rate:number|null;history_days:number;days_left:number|null;depletion:string|null;status:string};
function estimate(p:Prediction) {
  if(p.status==="empty")return bi("Out of stock","الرصيد صفر");
  if(p.status==="insufficient")return bi("Not enough sales history","بيانات مبيعات غير كافية");
  if(p.status==="inactive")return bi("No recent net demand","لا يوجد سحب صافٍ حديث");
  if(p.status==="beyond")return bi("Over 180 days","أكثر من 180 يومًا");
  return p.days_left+" "+bi("days","يوم")+" · "+formatDate(p.depletion!);
}
export function StockInsights({initial,medicine,onBack}:{initial:StockView;medicine?:Medicine;onBack:()=>void}) {
  const [view,setView]=useState<StockView>(initial);
  const [ingredient,setIngredient]=useState(medicine?.generic_name||"");
  const [query,setQuery]=useState("");
  const [offset,setOffset]=useState(0);
  const [results,setResults]=useState<Product[]>([]);
  const [predictions,setPredictions]=useState<Prediction[]>([]);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState("");
  const [revision,reload]=useState(0);
  const [one,setOne]=useState<number|undefined>(medicine?.id);
  useEffect(()=>{
    const c=new AbortController();setBusy(true);setError("");setResults([]);setPredictions([]);
    const timer=setTimeout(async()=>{
      try {
        if(view==="forecast") {
          const data=await request<Prediction[]>("/stock-insights/forecast"+(one?"?medicine_id="+one:""),{signal:c.signal});
          if(!c.signal.aborted)setPredictions(data);
        } else if(view!=="matching" || ingredient) {
          const params=new URLSearchParams({ingredient:ingredient,q:query,offset:String(offset)});
          const data=await request<Product[]>("/stock-insights/"+view+"?"+params,{signal:c.signal});
          if(!c.signal.aborted)setResults(data);
        }
      }catch(e){if(!c.signal.aborted)setError(String(e))}finally{if(!c.signal.aborted)setBusy(false)}
    },query?150:0);
    return()=>{clearTimeout(timer);c.abort()};
  },[view,ingredient,query,offset,one,revision]);
  function switchTo(v:StockView){setView(v);setOffset(0);setQuery("")}
  return <section className="station-page"><header className="station-actions"><h1>{bi("Stock insights","دليل الأصناف وتوقعات المخزون")}</h1>
    <button className="button button-secondary" onClick={onBack}>{bi("Back to inventory","رجوع للمخزون")}</button></header>
    <div className="station-inline">
      <button className="button button-secondary" aria-pressed={view==="reference"} onClick={()=>switchTo("reference")}>{bi("Egyptian reference","المرجع المصري")}</button>
      {ingredient&&<button className="button button-secondary" aria-pressed={view==="matching"} onClick={()=>switchTo("matching")}>{bi("Matching stock","نفس التركيب في المخزون")}</button>}
      <button className="button button-secondary" aria-pressed={view==="forecast"} onClick={()=>switchTo("forecast")}>{bi("Stock forecast","توقع النفاد")}</button>
    </div>
    <section className="station-panel">
    {view==="forecast"?<>
      <h2>{bi("Estimated counter stock depletion","النفاد المتوقع لرصيد الكاونتر")}</h2>
      <p>{bi("Uses up to 56 completed days of sales minus units returned to the counter. An estimate needs 14 days of history and sales on 3 days.","حسب آخر 56 يومًا مكتملًا من المبيعات بعد خصم ما عاد للكاونتر. يحتاج التقدير إلى 14 يومًا من التاريخ وبيع في 3 أيام على الأقل.")}</p>
      {one&&<button className="button button-secondary" onClick={()=>setOne(undefined)}>{bi("Show all forecasts","عرض توقعات بقية الأصناف")}</button>}
      <div className="station-scroll"><table><thead><tr><th>{bi("Product","الصنف")}</th><th>{bi("Stock","الرصيد")}</th><th>{bi("Units/day","وحدة/يوم")}</th><th>{bi("Estimated depletion","النفاد المتوقع")}</th></tr></thead>
      <tbody>{predictions.map(p=><tr key={p.id}><td>{p.name}</td><td>{p.stock}</td><td>{p.daily_rate??"—"}</td><td>{estimate(p)}</td></tr>)}</tbody></table></div>
      {!busy&&!error&&!predictions.length&&<p>{bi("No recorded withdrawals in this period.","لم تُسجل حركات سحب في الفترة دي.")}</p>}
    </>:<>
      <h2>{view==="matching"?bi("Matching stock","نفس التركيب في المخزون"):bi("Egyptian product reference","مرجع الأصناف المصري")}</h2>
      {ingredient&&<div className="station-inline"><strong><bdi>{ingredient}</bdi></strong><button className="button button-secondary" onClick={()=>{setIngredient("");switchTo("reference")}}>{bi("Clear composition","إلغاء فلتر التركيب")}</button></div>}
      {view==="reference"&&<label>{bi("Search product, ingredient or company","ابحث بالصنف أو المادة أو الشركة")}<input type="search" maxLength={180} value={query} onChange={e=>{setOffset(0);setQuery(englishDigits(e.target.value))}}/></label>}
      <p>{bi("Compare strength, formulation and route before dispensing. Matching ingredients alone do not establish interchangeability.","راجع التركيز والشكل وطريق الاستخدام قبل الصرف. تطابق المواد وحده لا يكفي لاعتماد بديل.")}</p>
      <div className="station-scroll"><table><thead><tr><th>{bi("Product","الصنف")}</th><th>{bi("Company","الشركة")}</th><th>{bi("Composition / form","التركيب / الشكل")}</th><th>{view==="matching"?bi("Counter stock","رصيد الكاونتر"):bi("Inventory","المخزون")}</th></tr></thead>
        <tbody>{results.map(r=><tr key={r.id}><td><bdi>{r.name}</bdi>{r.arabic&&<small>{r.arabic}</small>}</td><td>{r.company||r.manufacturer||"—"}</td>
        <td>{r.ingredient||r.dosage||"—"} <small>{r.route||r.dosage_form}</small></td><td>{view==="matching"?<>{r.stock_quantity} {unitLabel("Pack")}{!!r.loose_units && " + " + r.loose_units + " " + unitLabel(pieceLabel({pieces_per_strip:r.pieces_per_strip ?? 1,dosage_form:r.dosage_form ?? ""}))} · {r.available?bi("Available","متاح"):bi("Unavailable","غير متاح")}</>:<button className="button button-small button-secondary" onClick={()=>{setIngredient(r.ingredient!);switchTo("matching")}}>{bi("Find in stock","بحث في المخزون")}</button>}</td></tr>)}</tbody></table></div>
      {!busy&&!error&&!results.length&&<p>{bi("No matching products found.","لم يُعثر على أصناف مطابقة.")}</p>}
      {(offset>0||results.length===30)&&<div className="station-inline"><button className="button button-secondary" disabled={busy||offset===0} onClick={()=>setOffset(n=>n-30)}>{bi("Previous","السابق")}</button>
        <button className="button button-secondary" disabled={busy||results.length!==30} onClick={()=>setOffset(n=>n+30)}>{bi("Next","التالي")}</button></div>}
    </>}
    {busy&&<p role="status">{bi("Loading…","جارٍ التحميل…")}</p>}{error&&<p role="alert">{error} <button className="button button-secondary" onClick={()=>reload(n=>n+1)}>{bi("Retry","إعادة المحاولة")}</button></p>}
    </section></section>;
}
