import { useEffect, useRef, useState } from "react";
import { request } from "../api";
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

export function ReceiptSettings() {
  const [draft,setDraft]=useState<Layout|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [load,setLoad]=useState(0);
  const preview=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const c=new AbortController();
    request<Layout>("/receipt-layout",{signal:c.signal}).then(data=>{if(!c.signal.aborted){setDraft(data);setError("");}})
      .catch(e=>{if(!c.signal.aborted)setError(String(e));});
    return ()=>c.abort();
  },[load]);
  function change(patch:Partial<Layout>){ setDraft(d=>d && {...d,...patch});setNotice(""); }
  async function save() {
    if(!draft || busy)return;
    setBusy(true);setError("");setNotice("");
    try {setDraft(await request<Layout>("/receipt-layout",{method:"PUT",body:JSON.stringify(draft)}));setNotice(bi("Receipt layout saved.","تم حفظ تصميم الفاتورة."));}
    catch(e){setError(String(e));} finally{setBusy(false);}
  }
  function move(section:Section,by:number){
    if(!draft)return;
    const order=[...draft.order],i=order.indexOf(section);
    [order[i],order[i+by]]=[order[i+by],order[i]];change({order});
  }
  const sample:Sale={id:0,invoice_number:"INV-00001",payment_method:"CASH",created_at:new Date().toISOString(),
    customer_name:receiptText("Sample customer","عميل تجريبي"),customer_phone:null,subtotal:100,discount:5,tax:0,total:95,amount_received:100,change_due:5,
    items:[{medicine_id:0,medicine_name:receiptText("Sample product","صنف تجريبي"),barcode:"0123456789012",unit_price:50,quantity:2,line_total:100}]};
  return <section className="station-panel receipt-settings">
    <h2>{bi("Receipt design","تصميم الفاتورة")}</h2>
    {error && <p role="alert">{error}{!draft && <button className="button button-secondary" onClick={()=>setLoad(n=>n+1)}>{bi("Retry","إعادة المحاولة")}</button>}</p>}
    {draft && <div className="receipt-editor"><div>
      <fieldset disabled={busy}><legend>{bi("Pharmacy and printed text","بيانات الصيدلية والنص المطبوع")}</legend>
        {(Object.keys(textFields) as (keyof typeof textFields)[]).map(key=><label key={key}>{translated(textFields[key])}
          <textarea aria-label={translated(textFields[key])} rows={key==="footer"||key==="header"?3:1} maxLength={{name:100,address:300,phone:100,registration:150,header:1000,footer:1500}[key]}
            placeholder={key==="footer"?defaultFooter():undefined}
            value={draft[key] ?? ""} onChange={e=>change({[key]:e.target.value})}/></label>)}
        <div className="station-fields"><label>{bi("Font size","حجم الخط")}<select value={draft.font_size}
          onChange={e=>change({font_size:Number(e.target.value)})}>{[8,9,10,11,12,13,14,15].map(n=><option key={n}>{n}</option>)}</select></label>
          <label>{bi("Header and footer alignment","محاذاة الترويسة والتذييل")}<select value={draft.alignment} onChange={e=>change({alignment:e.target.value as Layout["alignment"]})}>
            <option value="start">{bi("Start","البداية")}</option><option value="center">{bi("Center","المنتصف")}</option><option value="end">{bi("End","النهاية")}</option></select></label></div>
        <details><summary>{bi("Visible fields","البيانات الظاهرة")}</summary><div className="access-options">
          {optionalFields.map(key=><label key={key}><input type="checkbox" checked={!draft.hidden.includes(key)}
            onChange={e=>change({hidden:e.target.checked?draft.hidden.filter(k=>k!==key):[...draft.hidden,key]})}/>
            {key==="barcode"?bi("Product barcode","باركود الصنف"):key in textFields?translated(textFields[key as keyof typeof textFields]):labelText(key as LabelKey)}</label>)}</div></details>
        <details><summary>{bi("Section order","ترتيب أجزاء الفاتورة")}</summary>{draft.order.map((s,i)=><div className="receipt-order" key={s}>
          <span>{translated(sectionNames[s])}</span><button type="button" aria-label={bi("Move up ","تقديم ")+translated(sectionNames[s])} disabled={!i} onClick={()=>move(s,-1)}>↑</button>
          <button type="button" aria-label={bi("Move down ","تأخير ")+translated(sectionNames[s])} disabled={i===draft.order.length-1} onClick={()=>move(s,1)}>↓</button></div>)}</details>
        <details><summary>{bi("Printed titles and labels","تغيير عناوين الفاتورة والبنود")}</summary><div className="station-fields">
          {(Object.keys(receiptLabels) as LabelKey[]).map(key=><label key={key}>{labelText(key)}<input value={draft.labels[key] ?? ""} placeholder={printedLabel(key)} maxLength={64} onChange={e=>{
            const labels={...draft.labels}; if(e.target.value)labels[key]=e.target.value;else delete labels[key]; change({labels});
          }}/></label>)}</div></details>
        <div className="station-actions"><button className="button button-secondary" onClick={()=>change({...standardLayout})}>{bi("Restore defaults","استعادة التصميم الأصلي")}</button>
          <button className="button button-primary" onClick={()=>void save()}>{bi("Save receipt design","حفظ تصميم الفاتورة")}</button></div>
      </fieldset>{notice && <p role="status">{notice}</p>}</div>
      <div className="receipt-editor-preview"><h3>{bi("Print preview","معاينة الطباعة")}</h3>
        <div ref={preview}><ReceiptPaper layout={draft} sale={sample} operator={receiptText("Sample cashier","كاشير تجريبي")}/></div>
        <button className="button button-secondary" onClick={()=>printDocument("receipt",preview.current?.firstElementChild??null).catch(e=>setError(String(e)))}>{bi("Print sample","طباعة نموذج")}</button>
      </div></div>}
  </section>;
}
