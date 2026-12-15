import { englishDigits } from "../digits";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { request } from "../api";
import { bi } from "../preferences";
import { formatCurrency } from "../format";

export interface Customer { id: number; name: string; phone: string; balance: number }
interface Invoice { id: number; invoice_number: string; balance_due: number }
type Account = { balance: number; invoices: Invoice[] };

export function CustomerAccounts({selected, onChoose, onClose}: {
  selected: Customer|null; onChoose: (customer:Customer|null)=>void; onClose:()=>void;
}) {
  const [query,setQuery]=useState("");
  const [after,setAfter]=useState(0);
  const [rows,setRows]=useState<Customer[]>([]);
  const [active,setActive]=useState<Customer|null>(selected);
  const [archived,setArchived]=useState(false);
  const [creating,setCreating]=useState(false);
  const [name,setName]=useState("");
  const [phone,setPhone]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [account,setAccount]=useState<Account|null>(null);
  const [before,setBefore]=useState(0);
  const [invoice,setInvoice]=useState("");
  const [amount,setAmount]=useState("");
  const [revision,refresh]=useState(0);
  const [notice,setNotice]=useState("");
  const payment=useRef({signature:"",id:""});
  useEffect(()=>{
    const c=new AbortController();
    const timer=setTimeout(()=>request<Customer[]>("/customers?q="+encodeURIComponent(query)+"&after="+after+"&archived="+archived,{signal:c.signal})
      .then(v=>{if(!c.signal.aborted)setRows(v)}).catch(e=>{if(!c.signal.aborted)setError(String(e))}),120);
    return ()=>{clearTimeout(timer);c.abort()};
  },[query,after,revision,archived]);
  useEffect(()=>{
    setAccount(null);setInvoice("");setAmount("");
    if(!active)return;
    const c=new AbortController();
    request<Account>("/customers/"+active.id+"/invoices"+(before?"?before="+before:""),{signal:c.signal})
      .then(v=>{if(!c.signal.aborted){setAccount(v);setInvoice(v.invoices[0]?.id.toString()||"")}})
      .catch(e=>{if(!c.signal.aborted)setError(String(e))});
    return ()=>c.abort();
  },[active,before,revision]);
  async function create(e:FormEvent) {
    e.preventDefault();if(busy)return;setBusy(true);setError("");
    try {
      if(active){
        await request("/customers/"+active.id,{method:"PUT",body:JSON.stringify({name,phone})});
        const changed={...active,name:name.trim(),phone:phone.trim(),balance:Number(account?.balance??active.balance)};
        if(selected?.id===active.id)onChoose(changed);
        else {setActive(changed);setCreating(false);refresh(v=>v+1);setNotice(bi("Details saved","تم تعديل البيانات"))}
      }else{
        const c=await request<Customer>("/customers",{method:"POST",body:JSON.stringify({name,phone})});onChoose(c)
      }
    }
    catch(err){setError(String(err))}finally{setBusy(false)}
  }
  async function changeStatus(c:Customer,restore=false){
    if(busy||(!restore&&!window.confirm(bi("Remove ","حذف ")+c.name+bi("? Past sales will be kept.","؟ الفواتير السابقة هتفضل محفوظة."))))return;
    setBusy(true);setError("");setNotice("");
    try{
      const result=await request<{archived?:boolean}>("/customers/"+c.id+(restore?"/restore":""),
        {method:restore?"POST":"DELETE"});
      if(!restore&&selected?.id===c.id){onChoose(null);return}
      setNotice(restore?bi("Customer restored","تم استرجاع العميل"):result.archived?bi("Customer archived","تمت أرشفة العميل"):bi("Customer removed","تم حذف العميل"));
      setActive(null);setAfter(0);setBefore(0);setRows([]);refresh(v=>v+1)
    }catch(err){setError(String(err))}finally{setBusy(false)}
  }
  async function collect(e:FormEvent) {
    e.preventDefault();if(!active || !invoice || busy)return;
    setBusy(true);setError("");setNotice("");
    const signature=[active.id,invoice,amount].join("/");
    if(payment.current.signature!==signature)payment.current={signature,id:crypto.randomUUID()};
    try {
      await request("/customers/"+active.id+"/invoices/"+invoice+"/payments",{method:"POST",body:JSON.stringify({request_id:payment.current.id,amount})});
      payment.current.signature="";setNotice(bi("Payment recorded.","تم تسجيل التحصيل."));setBefore(0);refresh(v=>v+1);
    }catch(err){setError(String(err))}finally{setBusy(false)}
  }
  const chosenInvoice=account?.invoices.find(i=>String(i.id)===invoice);
  return <div className="modal-backdrop"><section className="modal-card station-panel account-dialog" role="dialog" aria-modal="true" aria-labelledby="account-title">
    <header className="station-actions"><h2 id="account-title">{bi("Customer accounts","حسابات العملاء")}</h2>
      <button className="button button-secondary" disabled={busy} onClick={onClose}>{bi("Close","إغلاق")}</button></header>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {creating ? <form onSubmit={create}>
      <label>{bi("Customer name","اسم العميل")}<input autoFocus required minLength={2} maxLength={160} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>{bi("Phone (optional)","الهاتف (اختياري)")}<input type="tel" maxLength={40} value={englishDigits(phone)} onChange={e=>setPhone(englishDigits(e.target.value))}/></label>
      <div className="station-actions"><button className="button button-secondary" type="button" disabled={busy} onClick={()=>setCreating(false)}>{bi("Back","رجوع")}</button>
      <button className="button button-primary" disabled={busy}>{active?bi("Save changes","حفظ التعديل"):bi("Save and select","حفظ واختيار")}</button></div>
    </form> : active ? <>
      <div className="station-actions"><div><strong>{active.name}</strong> <bdi>{englishDigits(active.phone)}</bdi></div>
        <button className="button button-secondary" disabled={busy} onClick={()=>{setName(active.name);setPhone(active.phone);setCreating(true);setError("");setNotice("")}}>{bi("Edit customer","تعديل العميل")}</button>
        <button className="button button-secondary" disabled={busy} onClick={()=>changeStatus(active)}>{bi("Delete","حذف")}</button></div>
      {account && <><p>{bi("Outstanding balance","الرصيد المستحق")} <strong>{formatCurrency(Number(account.balance))}</strong></p>
      {account.invoices.length>0 && <form onSubmit={collect}>
        <label>{bi("Outstanding invoice","الفاتورة المستحقة")}<select value={invoice} onChange={e=>{setInvoice(e.target.value);setAmount("")}}>
          {account.invoices.map(i=><option key={i.id} value={i.id}>{i.invoice_number} · {formatCurrency(Number(i.balance_due))}</option>)}</select></label>
        <div className="station-actions">{before>0&&<button type="button" className="button button-secondary" onClick={()=>setBefore(0)}>{bi("Latest invoices","أحدث الفواتير")}</button>}
          {account.invoices.length===30&&<button type="button" className="button button-secondary" onClick={()=>setBefore(account.invoices[29].id)}>{bi("Older invoices","فواتير أقدم")}</button>}</div>
        <label>{bi("Cash payment","المبلغ المحصّل نقدًا")}<input type="number" step=".01" min=".01" max={chosenInvoice?.balance_due} required value={amount} onChange={e=>setAmount(e.target.value)}/></label>
        <div className="station-actions"><button className="button button-secondary" type="button" disabled={busy||!chosenInvoice}
          onClick={()=>setAmount(Number(chosenInvoice?.balance_due).toFixed(2))}>{bi("Pay in full","تحصيل المتبقي بالكامل")}</button>
        <button className="button button-primary" disabled={busy}>{bi("Record payment","تسجيل التحصيل")}</button></div>
      </form>}</>}
      <div className="station-actions"><button disabled={busy} className="button button-secondary" onClick={()=>{setActive(null);setBefore(0);setNotice("")}}>{bi("All customers","كل العملاء")}</button>
        <button disabled={!account || busy} className="button button-primary" onClick={()=>onChoose({...active,balance:Number(account!.balance)})}>{bi("Use for sale","اختيار للبيع")}</button></div>
    </> : <>
      <label>{bi("Search by name or phone","ابحث بالاسم أو الهاتف")}<input autoFocus type="search" value={query} onChange={e=>{setQuery(e.target.value);setAfter(0);setRows([])}}/></label>
      <div className="station-actions"><button className="button button-secondary" onClick={()=>onChoose(null)}>{bi("Walk-in customer","عميل نقدي")}</button>
        <button className="button button-secondary" disabled={busy} onClick={()=>{setArchived(v=>!v);setRows([]);setAfter(0);setQuery("");setNotice("");setError("")}}>{archived?bi("Active customers","العملاء النشطين"):bi("Archived","الأرشيف")}</button>
        <button className="button button-primary" onClick={()=>{setName("");setPhone("");setCreating(true);setError("");setNotice("")}}>{bi("New customer","عميل جديد")}</button></div>
      <div className="account-results">{rows.map(c=><button className="account-result" key={c.id} disabled={busy} onClick={()=>{if(archived){void changeStatus(c,true);return}setActive(c);setBefore(0);setError("")}}>
        <span><strong>{c.name}</strong> <bdi>{englishDigits(c.phone)}</bdi></span><bdi>{archived?bi("Restore customer","استرجاع العميل"):formatCurrency(Number(c.balance))}</bdi></button>)}</div>
      <div className="station-actions">{after>0&&<button className="button button-secondary" onClick={()=>setAfter(0)}>{bi("First customers","أول القائمة")}</button>}
        {rows.length===30&&<button className="button button-secondary" onClick={()=>setAfter(rows[29].id)}>{bi("More customers","عملاء آخرون")}</button>}</div>
    </>}
  </section></div>;
}
