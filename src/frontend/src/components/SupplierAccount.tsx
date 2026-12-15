import { englishDigits } from "../digits";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { request } from "../api";
import { bi } from "../preferences";
import { formatDateTime } from "../format";
import { balanceLabel, payment, type Named } from "../purchasing";
import { amount, cents, currency, Modal, Pager } from "./OperationsUI";

type Movement = {
  id:number; kind:"OPENING"|"INVOICE"|"PAY"|"COLLECT"|"RETURN"; change:number; balance:number;
  total:number|null; paid:number|null; return_total:number|null; reference:string; method:string; actor:string; created_at:string;
};
type Statement = { balance:number; entries:Movement[] };

export function SupplierBalance({value}:{value:number}) {
  return <span className={value>0?"ops-negative":value<0?"ops-positive":""}>
    {balanceLabel(value)} {!!value && <bdi>{currency(Math.abs(value))}</bdi>}
  </span>
}

export function SupplierAccount({supplier,close,reload}:{supplier:Named;close:()=>void;reload:()=>void}) {
  const base="/operations/suppliers/"+supplier.id;
  const [account,setAccount]=useState<Statement|null>(null);
  const [revision,refresh]=useState(0);
  const [page,setPage]=useState(0);
  const [cash,setCash]=useState("");
  const [method,setMethod]=useState("CASH");
  const [note,setNote]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const intent=useRef({signature:"",id:""});
  useEffect(()=>{
    const c=new AbortController();
    request<Statement>(base+"/statement",{signal:c.signal}).then(data=>{
      if(!c.signal.aborted)setAccount(data);
    }).catch(e=>{if(!c.signal.aborted)setError(String(e))});
    return ()=>c.abort();
  },[base,revision]);
  const balance=Number(account?.balance??0);
  const pay=balance>0;
  const title=pay?bi("Pay supplier","سداد للمورد"):bi("Collect from supplier","تحصيل من المورد");
  const remaining=(cents(Math.abs(balance))-cents(cash))/100;
  const labels={INVOICE:bi("Purchase","فاتورة شراء"),OPENING:bi("Opening","رصيد افتتاحي"),
    PAY:bi("Payment","سداد"),COLLECT:bi("Collection","تحصيل"),RETURN:bi("Return","مرتجع")};
  async function settle(e:FormEvent) {
    e.preventDefault();
    if(!account||!balance||busy||remaining<0||!cents(cash))return;
    if(!window.confirm(title+" · "+supplier.name+"\n"+currency(Number(cash))+" · "+payment(method)))return;
    const data={amount:cash,method,direction:pay?"PAY":"COLLECT",note};
    const signature=JSON.stringify(data);
    if(intent.current.signature!==signature)intent.current={signature,id:crypto.randomUUID()};
    setBusy(true);setError("");setNotice("");
    try{
      await request(base+"/settlements",{method:"POST",body:JSON.stringify({...data,request_id:intent.current.id})});
      intent.current.signature="";
      setNotice(bi("Recorded","تم التسجيل")+" · "+title+" · "+currency(Number(cash)));
      setAccount(null);setPage(0);setCash("");setNote("");refresh(v=>v+1);reload();
    }catch(err){setError(String(err))}finally{setBusy(false)}
  }
  return <Modal wide title={bi("Account statement","كشف حساب")+" · "+supplier.name} close={close} busy={busy}>
    <div className="ops-stack">
      {account && <div className="ops-bar">
        <div><small>{bi("Current balance","الرصيد الحالي")}</small><strong className="ops-total"><SupplierBalance value={balance}/></strong></div>
        <bdi>{englishDigits(supplier.contact ?? "")}</bdi>
      </div>}
      {notice && <p role="status" className="station-notice">{notice}</p>}
      {error && <p role="alert" className="inline-error">{error} <button type="button" disabled={busy} onClick={()=>{setError("");refresh(v=>v+1);reload()}}>{bi("Refresh","تحديث الحساب")}</button></p>}
      {!account && !error && <p role="status">{bi("Loading…","جارٍ تحميل الحساب…")}</p>}
      {account && balance!==0 && <form onSubmit={settle} className="settlement-form">
        <label>{bi("Amount (EGP)","المبلغ (ج.م.)")}<div className="ops-inline">
          <input type="number" required min=".01" max={Math.abs(balance)} step=".01" value={cash}
            onChange={e=>setCash(e.target.value)} placeholder="0.00"/>
          <button type="button" className="ops-tag" onClick={()=>setCash(Math.abs(balance).toFixed(2))}>{bi("All","الكل")}</button>
        </div></label>
        <label>{bi("Account","طريقة الدفع")}<select value={method} onChange={e=>setMethod(e.target.value)}>
          {["CASH","CARD"].map(m=><option key={m} value={m}>{payment(m)}</option>)}</select></label>
        <label>{bi("Note","ملاحظة اختيارية")}<input maxLength={160} value={note} onChange={e=>setNote(e.target.value)} /></label>
        <button className="button button-primary" disabled={busy||!!error||remaining<0||!cents(cash)}>
          {pay?<ArrowUpRight size={16}/>:<ArrowDownLeft size={16}/>}{title}</button>
        {cash && <small>{remaining<0?bi("Amount exceeds balance","المبلغ أكبر من الرصيد"):bi("Remaining","المتبقي")+" · "+currency(remaining)}</small>}
      </form>}
      {account && <>
        <div className="station-scroll"><table className="supplier-statement">
          <thead><tr>{[bi("Activity","الحركة"),bi("Reference","المرجع"),bi("Value","القيمة"),bi("Payment","المدفوع أو المحصّل"),
            bi("Balance after","الرصيد بعدها"),bi("By","بواسطة")].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{account.entries.slice(page*20,page*20+20).map(r=>{
            const paid=r.kind==="INVOICE"?Number(r.paid):r.method==="ACCOUNT"?0:r.kind==="RETURN"?Number(r.return_total):Math.abs(r.change);
            return <tr key={r.id}>
              <td><b>{labels[r.kind]}</b><small>{formatDateTime(r.created_at)}</small></td>
              <td><bdi>{englishDigits(r.reference || "—")}</bdi></td>
              <td><bdi>{amount(r.return_total??r.total??Math.abs(r.change))}</bdi></td>
              <td><bdi>{amount(paid)}</bdi><small>{payment(paid?r.method:"ACCOUNT")}</small></td>
              <td><SupplierBalance value={Number(r.balance)}/></td><td>{r.actor}</td>
            </tr>})}</tbody></table></div>
        {!account.entries.length && <p className="ops-empty">{bi("No activity yet","لسه مفيش حركات على الحساب")}</p>}
        <Pager page={page} size={20} total={account.entries.length} setPage={setPage}/>
      </>}
    </div>
  </Modal>
}
