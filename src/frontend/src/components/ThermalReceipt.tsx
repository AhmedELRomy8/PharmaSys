import { englishDigits } from "../digits";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ReceiptLanguageSelect, type ReceiptLanguage } from "./ReceiptLanguageSelect";
import { unitLabel } from "../packageUnits";
import { Printer } from "lucide-react";
import { request } from "../api";
import { formatCurrency, formatReceiptDateTime } from "../format";
import { bi, locale, prefs, receiptText } from "../preferences";
import { printDocument } from "../printing";
import type { Sale } from "../types";
import type { Voucher } from "../pages/ReturnsPage";

export const receiptLabels = {
  sale:["Sales invoice","فاتورة بيع"], customer_return:["Customer return","إيصال مرتجع بيع"], supplier_return:["Supplier return","إيصال مرتجع مورد"],
  invoice:["Document no.","رقم المستند"], reference:["Original invoice","الفاتورة الأصلية"], date:["Date and time","التاريخ والوقت"],
  operator:["Operator","الموظف"], customer:["Customer","العميل"], phone:["Phone","الهاتف"], payment:["Payment","الدفع"], cash:["Cash","نقدي"], card:["Card","بطاقة"],
  item:["Product","الصنف"], quantity:["Qty","الكمية"], price:["Price","السعر"], amount:["Amount","المبلغ"],
  subtotal:["Subtotal","المجموع الفرعي"], discount:["Discount","الخصم"], tax:["Tax","الضريبة"], total:["Total","الإجمالي"],
  received:["Received","المدفوع"], change:["Change","الباقي"], reason:["Return reason","سبب الإرجاع"], restocked:["Restocked","عاد للبيع"],
  quarantined:["Quarantined","معزول"], counter:["Counter","الكاونتر"], warehouse:["Warehouse","المخزن"],
} as const;
export type LabelKey = keyof typeof receiptLabels;
export type Section = "heading" | "details" | "items" | "totals" | "footer";
export type Layout = { name:string; address:string; phone:string; registration:string; header:string; footer:string|null;
  font_size:number; alignment:"start"|"center"|"end"; order:Section[]; hidden:string[]; labels:Partial<Record<LabelKey,string>> };
export const standardLayout: Layout = {name:"PharmaSys",address:"",phone:"",registration:"",header:"",footer:null,font_size:11,
  alignment:"center",order:["heading","details","items","totals","footer"],hidden:[],labels:{}};
export const defaultFooter = (language = prefs.receiptLanguage) => receiptText("Thank you. Please keep your receipt.", "شكرًا لزيارتكم. يُرجى الاحتفاظ بالفاتورة.", language);
export const translated = ([en, ar]: readonly [string, string]) => bi(en, ar);
export const labelText = (key:LabelKey) => translated(receiptLabels[key]);
export function printedLabel(key: LabelKey, language = prefs.receiptLanguage) {
  const [en, ar] = receiptLabels[key];
  return receiptText(en, ar, language);
}
export function productName(rawName: string, language: ReceiptLanguage) {
  const name = englishDigits(rawName);
  const names = name.split(" · ");
  if (names.length !== 2) return name;
  const arabic = names.filter(part => /\p{Script=Arabic}/u.test(part));
  const english = names.filter(part => !/\p{Script=Arabic}/u.test(part) && /[a-z]/i.test(part));
  return arabic.length === 1 && english.length === 1 ? (language === "ar" ? arabic[0] : english[0]) : name;
}
type PaperProps = {layout:Layout; operator:string; language?:ReceiptLanguage} & (
  { sale:Sale; voucher?:never; reference?:never; sales?:never } |
  { sale?:never; voucher:Voucher; reference:string; sales:boolean }
);

export function ReceiptSheet({ children, layout, language = prefs.receiptLanguage }: {
  children: ReactNode; layout: Layout; language?: ReceiptLanguage;
}) {
  return <div className="thermal-paper" lang={locale(language)} dir={language === "ar" ? "rtl" : "ltr"}
    style={{"--receipt-font":layout.font_size+"pt", "--preview-width":(prefs.receiptSize === "58" ? 58 : 80)+"mm"} as CSSProperties}>
    {children}
  </div>;
}

export function ReceiptPaper(props:PaperProps) {
  const {layout:cfg, sale, voucher, operator, language = prefs.receiptLanguage} = props;
  const text = (en: string, ar: string) => receiptText(en, ar, language);
  const label = (k:LabelKey) => englishDigits(cfg.labels[k] || printedLabel(k, language));
  const columns: LabelKey[] = sale ? ["item", "quantity", "price", "amount"] : ["item", "quantity", "amount"];
  const visible = (k:string) => !cfg.hidden.includes(k);
  const currency = (n:number) => formatCurrency(Number(n), language);
  const title = label(sale ? "sale" : props.sales ? "customer_return" : "supplier_return");
  const line = (key:LabelKey, value:string) => <div className="thermal-pair" key={key} data-field={key}>
    <span>{label(key)}</span><bdi dir={key === "date" ? "ltr" : "auto"}>{englishDigits(value)}</bdi>
  </div>;
  const items = sale ? sale.items.map(item=>({name:item.medicine_name,qty:item.quantity,unit:item.unit_label,price:Number(item.unit_price),
    amount:Number(item.line_total), detail:visible("barcode") ? item.barcode : ""})) :
    voucher!.lines.map(item=>({name:item.name,qty:item.quantity,unit:item.unit_label,price:null,amount:Number(item.amount),
      detail:item.non_stock ? "" : (item.batch ? text("Batch ","تشغيلة ") + item.batch + " · " : "") + (props.sales ? label("restocked") : label("counter")) + " " + item.counter_quantity + " · " +
        (props.sales ? label("quarantined") : label("warehouse")) + " " + (item.quantity-item.counter_quantity)}));
  const sections = {
    heading:<header className="thermal-header" style={{textAlign:cfg.alignment}}>
      {cfg.name && <strong>{englishDigits(cfg.name)}</strong>}
      {(["address","phone","registration","header"] as const).map(key=>visible(key) && cfg[key] && <div key={key}>{englishDigits(cfg[key])}</div>)}
      <h3>{title}</h3></header>,
    details:<div>{line("invoice",sale?.invoice_number ?? voucher!.number)}{voucher && line("reference",props.reference!)}
      {line("date",formatReceiptDateTime((sale ?? voucher!).created_at, language))}{visible("operator") && line("operator",operator)}
      {sale && visible("customer") && <>{line("customer",sale.customer_id ? (sale.customer_name || "") + " · #" + sale.customer_id : sale.customer_name || text("Walk-in","عميل نقدي"))}{sale.customer_phone && line("phone",sale.customer_phone)}</>}
      {sale?.delivery_address && <div className="receipt-destination">
        <strong>{text("Delivery", "توصيل")}</strong>
        {!visible("customer") && sale.customer_phone && line("phone",sale.customer_phone)}
        <div dir="auto">{englishDigits(sale.delivery_address)}</div>
      </div>}
      {line("payment",["CREDIT","ACCOUNT"].includes(sale?.payment_method ?? voucher!.method) ? text("On account","على الحساب") : label((sale?.payment_method ?? voucher!.method) === "CASH" ? "cash" : "card"))}
      {voucher?.reason && line("reason",voucher.reason)}</div>,
    items:<table><thead><tr>{columns.map(key => <th key={key} scope="col">
      {cfg.labels[key] ? <span className="thermal-custom-heading">{label(key)}</span> : label(key)}
    </th>)}</tr></thead>
      <tbody>{items.map((item,index)=><tr key={index}><td><bdi>{productName(item.name, language)}</bdi>{item.unit && <small>{unitLabel(item.unit, language)}</small>}{item.detail && <small><bdi>{englishDigits(item.detail)}</bdi></small>}</td>
        <td>{item.qty}</td>{sale && <td><bdi>{item.price!.toFixed(2)}</bdi></td>}<td><bdi>{item.amount.toFixed(2)}</bdi></td></tr>)}</tbody></table>,
    totals:<div>{line("subtotal",currency(sale?.subtotal ?? voucher!.net))}
      {sale && visible("discount") && line("discount",currency(sale.discount))}
      {visible("tax") && line("tax",currency(sale?.tax ?? Number(voucher!.total)-Number(voucher!.net)))}
      {sale?.delivery_address && <div className="thermal-pair"><span>{text("Delivery fee","رسوم التوصيل")}</span><bdi>{currency(sale.delivery_fee ?? 0)}</bdi></div>}
      <strong className="thermal-total">{line("total",currency((sale ?? voucher!).total))}</strong>
      {sale && visible("received") && line("received",currency(sale.amount_received))}
      {sale?.payment_method === "CREDIT" && <div className="thermal-pair"><span>{text("Credit at sale","المتبقي عند البيع")}</span><bdi>{currency(sale.total-sale.amount_received)}</bdi></div>}
      {voucher?.method === "CREDIT" && <><div className="thermal-pair"><span>{text("Cash refund","رد نقدي")}</span><bdi>{currency(Number(voucher.cash_refund))}</bdi></div><div className="thermal-pair"><span>{text("Debt reduction","تخفيض المديونية")}</span><bdi>{currency(voucher.total-Number(voucher.cash_refund))}</bdi></div></>}
      {sale?.payment_method === "CASH" && visible("change") && line("change",currency(sale.change_due))}</div>,
    footer:visible("footer") && (cfg.footer ?? defaultFooter(language)) && <footer style={{textAlign:cfg.alignment}}>{englishDigits(cfg.footer ?? defaultFooter(language))}</footer>,
  };
  return <ReceiptSheet layout={cfg} language={language}>
    {cfg.order.map(section=>sections[section] && <section key={section}>{sections[section]}</section>)}
  </ReceiptSheet>;
}

type PrintProps = Omit<PaperProps,"layout"> & {
  sale?: Sale; voucher?: Voucher; reference?: string; sales?: boolean; onAutoPrintDone?: (failed?: boolean) => void;
};

function PrintedReceipt(props: PrintProps) {
  const { onAutoPrintDone } = props;
  const [language, setLanguage] = useState(props.language ?? prefs.receiptLanguage);
  const [layout,setLayout]=useState<Layout|null>(null);
  const [layoutError,setLayoutError]=useState("");
  const [printError,setPrintError]=useState("");
  const [printing,setPrinting]=useState(false);
  const [retry,setRetry]=useState(0);
  const autoAttempted=useRef(false);
  const paper=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const c=new AbortController();
    request<Layout>("/receipt-layout",{signal:c.signal}).then(l=>{if(!c.signal.aborted){setLayout(l);setLayoutError("");}})
      .catch(e=>{if(!c.signal.aborted)setLayoutError(String(e));});
    return ()=>c.abort();
  },[retry]);

  async function print(automatic: boolean) {
    setPrinting(true);
    setPrintError("");
    try {
      await printDocument("receipt", paper.current?.firstElementChild ?? null, automatic);
      return true;
    } catch (e) {
      setPrintError(bi("Could not print the receipt. Check the printer and try again.", "تعذرت طباعة الإيصال. راجع الطابعة وحاول مرة أخرى.") + " " + String(e));
    } finally {
      setPrinting(false);
    }
  }
  useEffect(() => {
    if (!onAutoPrintDone || autoAttempted.current) return;
    if (layoutError) {
      onAutoPrintDone(true);
    } else if (layout) {
      autoAttempted.current = true;
      void print(true).then(ok=>onAutoPrintDone(!ok));
    }
  }, [layout, layoutError, onAutoPrintDone]);

  return <div className="thermal-preview">
    <ReceiptLanguageSelect value={language} onChange={setLanguage} disabled={printing || !!onAutoPrintDone} />
    <div ref={paper}>{layout && (props.sale ? <ReceiptPaper language={language} layout={layout} sale={props.sale} operator={props.operator}/> :
      <ReceiptPaper language={language} layout={layout} voucher={props.voucher!} reference={props.reference!} sales={!!props.sales} operator={props.operator}/>)}</div>
    {layoutError && <p role="alert">{layoutError} <button className="button button-secondary" onClick={()=>setRetry(n=>n+1)}>{bi("Retry","إعادة المحاولة")}</button></p>}
    {printError && <p role="alert">{printError}</p>}
    <button type="button" className="button button-primary" disabled={!layout || printing || !!onAutoPrintDone} onClick={()=>void print(false)}>
      <Printer size={16}/>{printing || onAutoPrintDone ? bi("Printing…","جارٍ الطباعة…") : bi("Print receipt","طباعة الإيصال")}</button>
  </div>;
}
export function SaleReceipt(props: {sale:Sale;operator:string;language?:ReceiptLanguage;onAutoPrintDone?:(failed?: boolean)=>void}) { return <PrintedReceipt {...props}/>; }
export function PrintableReturn({voucher,reference,sales}:{voucher:Voucher;reference:string;sales:boolean}) {
  return <section className="station-panel"><h2>{bi("Return receipt","إيصال المرتجع")} · {voucher.number}</h2><PrintedReceipt voucher={voucher} reference={reference} sales={sales} operator={voucher.operator}/></section>;
}
