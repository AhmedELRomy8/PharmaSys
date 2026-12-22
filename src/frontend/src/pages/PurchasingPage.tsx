import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Boxes, Check, ClipboardList, FilePlus2, Files, RefreshCw, Truck, Undo2, Warehouse } from "lucide-react";
import { request } from "../api";
import { bi } from "../preferences";
import {
  pricesForPurchase,
  blankDraft,
  purchaseLine,
  savedInvoice,
  terms,
  type Bill,
  type Directory,
  type Draft,
  type Item,
  type Named,
  type Stock,
} from "../purchasing";
import { PurchaseEditor } from "../components/PurchaseEditor";
import { InvoicePaper } from "../components/PurchaseInvoicePaper";
import { DirectoryForm, DirectoryList, InvoiceRegister } from "../components/PurchaseRecords";
import { WarehouseBalances } from "../components/WarehouseBalances";
import { PaperPreview } from "../components/OperationsUI";
import { standardLayout, type Layout } from "../components/ThermalReceipt";
import { ReorderDraft } from "../components/ReorderDraft";
const ReturnsPage = lazy(() => import("./ReturnsPage").then((m) => ({ default: m.ReturnsPage })));

type Tab = "receipt" | "register" | "returns" | "stock" | Directory | "order";
type Preview = { type: "draft" | "review" } | { type: "saved" | "posted"; bill: Bill };
const emptyStock: Stock = { suppliers: [], warehouses: [], lots: [], purchases: [] };

export function PurchasingPage({ canReturn, canManagePacks }: { canReturn: boolean; canManagePacks: boolean }) {
  const [tab, setTab] = useState<Tab>("receipt");
  const [stock, setStock] = useState<Stock>(emptyStock);
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const [editing,setEditing] = useState<Named|null>(null);
  const [directory, setDirectory] = useState<Directory | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [returnId, setReturnId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [layout, setLayout] = useState<Layout>(standardLayout);
  const transfers = useRef(new Map<string, string>());
  const serial = useRef(0);
  const refresh = useCallback(async () => {
    const generation = ++serial.current;
    setLoading(true);
    try {
      const result = await request<Stock>("/operations/stock");
      if (generation === serial.current) setStock(result);
      return result;
    } finally {
      if (generation === serial.current) setLoading(false);
    }
  }, []);
  const reload = useCallback(() => {
    setError("");
    void refresh().catch((e) => setError(String(e)));
  }, [refresh]);
  useEffect(() => {
    reload();
    const controller = new AbortController();
    request<Layout>("/receipt-layout", { signal: controller.signal })
      .then(setLayout)
      .catch(() => {
        /* Use the app name if no letterhead is available. */
      });
    return () => {
      serial.current++;
      controller.abort();
    };
  }, [reload]);

  function navigate(next: Tab, bill?: Bill) {
    setTab(next);
    setNotice("");
    setError("");
    setReturnId(bill ? String(bill.id) : "");
  }
  function choose(kind: Directory, id: number) {
    setDraft((d) => ({ ...d, ...(kind==="suppliers" ? {paid:"",payMode:"full" as const}:{}), [kind === "suppliers" ? "supplier_id" : "warehouse_id"]: String(id) }));
  }
  function close() {
    setDirectory(null);
    setEditing(null);
    setPreview(null);
    setError("");
  }
  async function run(action: () => Promise<void>, done?: (data: Stock) => void) {
    if (busy) return false;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      try {
        const data = await refresh();
        done?.(data);
      } catch (e) {
        setError(bi("Saved. Reload to see the latest data. ", "تم الحفظ. حدّث البيانات لعرض آخر رصيد. ") + String(e));
      }
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }
  function saveDirectory(data: Omit<Named, "id">) {
    if (!directory) return;
    void run(async () => {
      const row = await request<Named>("/operations/directories/" + directory + (editing ? "/"+editing.id : ""), {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(data),
      });
      if (tab === "receipt") choose(directory, row.id);
      close();
    });
  }
  function post() {
    let id: number;
    void run(
      async () => {
        const bill = await request<{ id: number }>("/operations/purchases", {
          method: "POST",
          body: JSON.stringify({
            supplier_id:draft.supplier_id,warehouse_id:draft.warehouse_id,
            reference:draft.reference,invoice_date:draft.invoice_date,method:draft.method,
            paid:terms(draft,stock).paid.toFixed(2), expected_balance:terms(draft,stock).prior.toFixed(2),
            lines: draft.lines.map(purchaseLine),
          }),
        });
        id = bill.id;
        close();
        setDraft({
          ...blankDraft(),
          supplier_id: draft.supplier_id,
          warehouse_id: draft.warehouse_id,
          method: draft.method,
        });
        setTab("register");
        setNotice(bi("Purchase saved", "تم حفظ فاتورة الشراء") + " · " + draft.reference);
      },
      (data) => {
        const bill = data.purchases.find((b) => b.id === id);
        if (bill) setPreview({ type: "posted", bill });
      },
    );
  }
  function transfer(id: number, quantity: number) {
    return run(async () => {
      const key = id + ":" + quantity;
      const request_id = transfers.current.get(key) ?? crypto.randomUUID();
      transfers.current.set(key, request_id);
      await request("/operations/lots/" + id + "/transfer", {
        method: "POST",
        body: JSON.stringify({ quantity, request_id }),
      });
      transfers.current.delete(key);
      setNotice(bi("Packs moved to counter", "تم الصرف للكاونتر") + " · " + quantity);
    });
  }
  function addOrder(supplier: string, lines: Item[]) {
    if (draft.lines.length + lines.length > 100) {
      setError(
        bi(
          "A purchase invoice can have up to 100 items.",
          "الحد الأقصى للفاتورة 100 صنف. راجع كميات الطلب وحدد الأصناف المطلوبة.",
        ),
      );
      return;
    }
    if (draft.lines.length && draft.supplier_id && draft.supplier_id !== supplier) {
      setError(
        bi(
          "The current invoice belongs to a different supplier.",
          "الفاتورة المفتوحة تخص موردًا آخر. راجع المورد قبل نقل الأصناف.",
        ),
      );
      return;
    }
    const incoming = lines.map((line) => ({
      ...line,
      ...pricesForPurchase(stock,draft,line.medicine_id,Number(line.retail_price),Number(line.cost)),
      pack: draft.lines.find((r) => r.medicine_id === line.medicine_id)?.pack ?? line.pack,
    }));
    setDraft({ ...draft, supplier_id: supplier, lines: [...draft.lines, ...incoming] });
    navigate("receipt");
  }

  const saved = preview && "bill" in preview ? preview.bill : undefined;
  const tabs = [
    ["receipt", FilePlus2, bi("Purchase invoice", "فاتورة شراء")],
    ["register", Files, bi("Invoices", "سجل الفواتير")],
    ["returns", Undo2, bi("Supplier returns", "المرتجعات")],
    ["stock", Boxes, bi("Balances", "الأرصدة")],
    ["suppliers", Truck, bi("Suppliers", "الموردون")],
    ["warehouses", Warehouse, bi("Warehouses", "المخازن")],
    ["order", ClipboardList, bi("Purchase orders", "طلبات الشراء")],
  ] as const;
  return (
    <section className="station-page ops-page">
      <nav className="purchase-tabs" aria-label={bi("Purchasing and warehouses", "المشتريات والمخازن")}>
        {tabs.map(
          ([id, Icon, label]) =>
            (id !== "returns" || canReturn) && (
              <button
                type="button"
                key={id}
                disabled={busy}
                aria-pressed={tab === id}
                onClick={() => {
                  if (tab !== id) navigate(id);
                }}
              >
                <Icon size={17} />
                {label}
              </button>
            ),
        )}
        {tab !== "returns" && tab !== "order" && (
          <button
            type="button"
            className="ops-refresh"
            disabled={loading || busy}
            onClick={reload}
            aria-label={bi("Refresh", "تحديث البيانات")}
          >
            <RefreshCw size={16} />
          </button>
        )}
      </nav>
      {error && !directory && !preview && (
        <p role="alert" className="inline-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="station-notice">
          {notice}
        </p>
      )}
      <ReorderDraft active={tab === "order"} suppliers={stock.suppliers} onReceive={addOrder} />
      {tab === "receipt" && (
        <PurchaseEditor
          canManagePacks={canManagePacks}
          draft={draft}
          stock={stock}
          change={setDraft}
          busy={busy}
          create={(k) => {
            setError("");
            setDirectory(k);
          }}
          review={() => {
            setError("");
            setPreview({ type: "review" });
          }}
          preview={() => {
            setError("");
            setPreview({ type: "draft" });
          }}
        />
      )}
      {tab === "register" && (
        <InvoiceRegister
          stock={stock}
          open={(bill) => setPreview({ type: "saved", bill })}
          start={() => navigate("receipt")}
          returnBill={canReturn ? (bill) => navigate("returns", bill) : undefined}
        />
      )}
      {tab === "stock" && <WarehouseBalances stock={stock} transfer={transfer} pharmacy={layout.name} busy={busy} />}
      {(tab === "suppliers" || tab === "warehouses") && (
        <DirectoryList
          key={tab}
          kind={tab}
          stock={stock}
          busy={busy}
          edit={row=>{setEditing(row);setDirectory(tab);setError("")}}
          reload={reload}
          clearSelection={id=>setDraft(d=>{
            const field=tab==="suppliers"?"supplier_id":"warehouse_id";
            return Number(d[field])===id ? {...d,[field]:""} : d;
          })}
          add={() => {
            setError("");
            setDirectory(tab);
          }}
          choose={(id) => {
            choose(tab, id);
            navigate("receipt");
          }}
        />
      )}
      {directory && (
        <DirectoryForm
          kind={directory}
          record={editing}
          select={tab === "receipt"}
          close={close}
          busy={busy}
          save={saveDirectory}
          error={error}
        />
      )}
      {tab === "returns" && canReturn && (
        <Suspense fallback={<p role="status">{bi("Loading…", "جارٍ التحميل…")}</p>}>
          <ReturnsPage
            kind="purchases"
            stock={stock}
            initialId={returnId}
            onSaved={reload}
            onBack={() => navigate("register")}
          />
        </Suspense>
      )}
      {preview && (
        <PaperPreview
          receipt
          title={
            preview.type === "review"
              ? bi("Review purchase", "مراجعة فاتورة الشراء")
              : preview.type === "posted"
                ? bi("Saved · Print invoice", "تم الحفظ · طباعة الفاتورة")
                : bi("Print preview", "معاينة الطباعة")
          }
          close={close}
          busy={busy}
          message={error}
          actions={
            preview.type === "review" ? (
              <button type="button" className="button button-primary" onClick={post}>
                <Check size={16} />
                {bi("Save purchase", "تأكيد حفظ الفاتورة")}
              </button>
            ) : undefined
          }
        >
          <InvoicePaper
            draft={saved ? savedInvoice(saved, stock.lots) : draft}
            stock={stock}
            bill={saved}
            layout={layout}
          />
        </PaperPreview>
      )}
    </section>
  );
}
