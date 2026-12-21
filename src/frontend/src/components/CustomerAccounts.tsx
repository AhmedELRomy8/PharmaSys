import { UserPlus, Search } from "lucide-react";
import { englishDigits } from "../digits";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { request } from "../api";
import { bi } from "../preferences";
import { formatCurrency } from "../format";

export interface Customer {
  id: number;
  name: string;
  phone: string;
  balance: number;
  opening_due: number;
}
interface Invoice {
  id: number;
  invoice_number: string;
  balance_due: number;
}
type Account = { balance: number; opening_due: number; opening_balance: number; invoices: Invoice[] };

export function CustomerAccounts() {
  const [opening, setOpening] = useState("");
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [after, setAfter] = useState(0);
  const [rows, setRows] = useState<Customer[]>([]);
  const [active, setActive] = useState<Customer | null>(null);
  const [archived, setArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [account, setAccount] = useState<Account | null>(null);
  const [before, setBefore] = useState(0);
  const [invoice, setInvoice] = useState("");
  const [amount, setAmount] = useState("");
  const [revision, refresh] = useState(0);
  const [notice, setNotice] = useState("");
  const payment = useRef({ signature: "", id: "" });
  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    const timer = setTimeout(
      () =>
        request<Customer[]>(
          "/customers?q=" + encodeURIComponent(query) + "&after=" + after + "&archived=" + archived,
          { signal: c.signal },
        )
          .then((v) => {
            if (!c.signal.aborted) setRows(v);
          })
          .catch((e) => {
            if (!c.signal.aborted) setError(String(e));
          })
          .finally(() => {
            if (!c.signal.aborted) setLoading(false);
          }),
      120,
    );
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [query, after, revision, archived]);
  useEffect(() => {
    setAccount(null);
    setInvoice("");
    setAmount("");
    if (!active) return;
    const c = new AbortController();
    request<Account>("/customers/" + active.id + "/invoices" + (before ? "?before=" + before : ""), {
      signal: c.signal,
    })
      .then((v) => {
        if (!c.signal.aborted) {
          setAccount(v);
          setInvoice(Number(v.opening_due) > 0 && !before ? "opening" : v.invoices[0]?.id.toString() || "");
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(String(e));
      });
    return () => c.abort();
  }, [active, before, revision]);
  async function create(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (active) {
        await request("/customers/" + active.id, { method: "PUT", body: JSON.stringify({ name, phone }) });
        const changed = {
          ...active,
          name: name.trim(),
          phone: phone.trim(),
          balance: Number(account?.balance ?? active.balance),
        };
        setActive(changed);
        setCreating(false);
        refresh((v) => v + 1);
        setNotice(bi("Details saved", "تم تعديل البيانات"));
      } else {
        const c = await request<Customer>("/customers", {
          method: "POST",
          body: JSON.stringify({ name, phone, opening_balance: opening || "0" }),
        });
        setCreating(false);
        setAfter(0);
        setArchived(false);
        setQuery("#" + c.id);
        setRows([]);
        setNotice(bi("Customer saved", "تم حفظ العميل") + " · " + c.name + " · #" + c.id);
        refresh((v) => v + 1);
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }
  async function changeStatus(c: Customer, restore = false) {
    if (
      busy ||
      (!restore &&
        !window.confirm(
          bi("Remove ", "حذف ") +
            c.name +
            bi("? Past sales will be kept.", "؟ الفواتير السابقة هتفضل محفوظة."),
        ))
    )
      return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await request<{ archived?: boolean }>(
        "/customers/" + c.id + (restore ? "/restore" : ""),
        { method: restore ? "POST" : "DELETE" },
      );
      setNotice(
        restore
          ? bi("Customer restored", "تم استرجاع العميل")
          : result.archived
            ? bi("Customer archived", "تمت أرشفة العميل")
            : bi("Customer removed", "تم حذف العميل"),
      );
      setActive(null);
      setAfter(0);
      setBefore(0);
      setRows([]);
      refresh((v) => v + 1);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }
  async function collect(e: FormEvent) {
    e.preventDefault();
    if (!active || !invoice || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    const signature = [active.id, invoice, amount].join("/");
    if (payment.current.signature !== signature) payment.current = { signature, id: crypto.randomUUID() };
    try {
      const target = invoice === "opening" ? "/opening-payments" : "/invoices/" + invoice + "/payments";
      await request("/customers/" + active.id + target, {
        method: "POST",
        body: JSON.stringify({ request_id: payment.current.id, amount }),
      });
      payment.current.signature = "";
      setAmount("");
      setNotice(bi("Payment recorded.", "تم تسجيل التحصيل."));
      setBefore(0);
      refresh((v) => v + 1);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }
  const chosenInvoice =
    invoice === "opening"
      ? { balance_due: Number(account?.opening_due) }
      : account?.invoices.find((i) => String(i.id) === invoice);
  function backToList() {
    setCreating(false);
    setActive(null);
    setBefore(0);
    setNotice("");
    setError("");
  }
  function showCustomer(c: Customer) {
    if (archived) {
      void changeStatus(c, true);
      return;
    }
    setAccount(null);
    setActive(c);
    setBefore(0);
    setNotice("");
    setError("");
  }
  const newButton = (
    <button
      className="button button-primary"
      disabled={busy}
      onClick={() => {
        setName("");
        setPhone("");
        setOpening("");
        setCreating(true);
        setError("");
        setNotice("");
      }}
    >
      <UserPlus size={16} />
      {bi("New customer", "إضافة عميل")}
    </button>
  );
  const searchLabel = bi("Customer number, name or phone", "رقم العميل أو الاسم أو التليفون");
  const numberQuery = /^#?[0-9]+$/.test(query.trim()) ? query.trim().replace(/^#/, "") : "";
  async function chooseByNumber() {
    if (!numberQuery || archived || busy) return;
    setBusy(true);
    setError("");
    try {
      // A partial phone hit must never attach a sale to another customer.
      const [exact] = await request<Customer[]>("/customers?q=%23" + numberQuery);
      if (!exact || exact.id !== Number(numberQuery)) {
        setError(bi("No active customer with this number.", "مفيش عميل نشط بالرقم ده."));
      } else showCustomer(exact);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }
  const search = (
    <input
      autoFocus
      type="search"
      readOnly={busy}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          if (!e.repeat) void chooseByNumber();
        }
      }}
      aria-label={searchLabel}
      placeholder={searchLabel}
      maxLength={160}
      value={query}
      onChange={(e) => {
        setQuery(englishDigits(e.target.value));
        setAfter(0);
        setRows([]);
        setNotice("");
        setError("");
      }}
    />
  );
  const archiveButton = (
    <button
      className="button button-secondary"
      disabled={busy}
      onClick={() => {
        setArchived((v) => !v);
        setRows([]);
        setAfter(0);
        setQuery("");
        setNotice("");
        setError("");
      }}
    >
      {archived ? bi("Active customers", "العملاء النشطين") : bi("Archived", "الأرشيف")}
    </button>
  );
  const pages = (after > 0 || rows.length === 30) && (
    <div className="station-actions">
      {after > 0 && (
        <button className="button button-secondary" onClick={() => setAfter(0)}>
          {bi("First customers", "أول القائمة")}
        </button>
      )}
      {rows.length === 30 && (
        <button className="button button-secondary" onClick={() => setAfter(rows[29].id)}>
          {bi("More customers", "عملاء آخرون")}
        </button>
      )}
    </div>
  );
  const feedback = (
    <>
      {error && <p role="alert">{error}</p>}
      {notice && (
        <p className="station-notice" role="status">
          {notice}
        </p>
      )}
    </>
  );
  const empty = loading
    ? bi("Loading…", "جارٍ التحميل…")
    : query
      ? bi("No matches", "لا يوجد عميل مطابق")
      : archived
        ? bi("Archive is empty", "الأرشيف فارغ")
        : bi(
            "Add your first customer to track balances.",
            "اضغط على إضافة عميل لتسجيل أول حساب ومتابعة مديونيته.",
          );
  const directory = (
    <div className="station-page ops-page" inert={!!active || creating}>
      <header className="station-actions">
        <h1>{archived ? bi("Archived customers", "أرشيف العملاء") : bi("Customers", "العملاء")}</h1>
        {newButton}
      </header>
      {!creating && !active && feedback}
      <section className="station-panel ops-sheet">
        <div className="ops-search station-actions">
          <label className="ops-searchbox" style={{ flex: 1 }}>
            <Search size={17} />
            {search}
          </label>
          {archiveButton}
        </div>
        <div className="station-scroll">
          <table className="ops-register">
            <thead>
              <tr>
                <th>{bi("Customer no.", "رقم العميل")}</th>
                <th>{bi("Customer", "العميل")}</th>
                <th>{bi("Phone", "رقم التليفون")}</th>
                <th>{bi("Opening due", "باقي الرصيد السابق")}</th>
                <th>{bi("Unpaid sales", "باقي الفواتير")}</th>
                <th>{bi("Total due", "إجمالي المديونية")}</th>
                <th>{bi("Account", "الحساب")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td>
                    <bdi className="customer-code" dir="ltr">
                      #{c.id}
                    </bdi>
                  </td>
                  <td>
                    <strong>{c.name}</strong>
                  </td>
                  <td>
                    <bdi dir="ltr">{englishDigits(c.phone) || "—"}</bdi>
                  </td>
                  <td>{formatCurrency(Number(c.opening_due))}</td>
                  <td>{formatCurrency(Number(c.balance) - Number(c.opening_due))}</td>
                  <td>
                    <strong className={Number(c.balance) > 0 ? "ops-negative" : "ops-positive"}>
                      {Number(c.balance) > 0 ? formatCurrency(Number(c.balance)) : bi("Settled", "خالص")}
                    </strong>
                  </td>
                  <td>
                    <button
                      className="button button-secondary"
                      disabled={busy}
                      onClick={() => showCustomer(c)}
                    >
                      {archived
                        ? bi("Restore", "استرجاع")
                        : Number(c.balance) > 0
                          ? bi("Details & payment", "التفاصيل والتحصيل")
                          : bi("Details", "التفاصيل")}
                    </button>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={7} style={{ textAlign: "center", paddingBlock: 36 }}>
                    {empty}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
      {pages}
    </div>
  );
  if (!creating && !active) return directory;
  return (
    <>
      {directory}
      <div className="modal-backdrop">
        <section
          className="modal-card station-panel account-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="account-title"
        >
          <header className="station-actions">
            <h2 id="account-title">
              {creating
                ? active
                  ? bi("Edit customer", "تعديل العميل")
                  : bi("Add customer", "إضافة عميل")
                : bi("Customer accounts", "حسابات العملاء")}
            </h2>
            <button className="button button-secondary" disabled={busy} onClick={backToList}>
              {bi("Close", "إغلاق")}
            </button>
          </header>
          {feedback}
          {creating ? (
            <form onSubmit={create}>
              <label>
                {bi("Customer name", "اسم العميل")}
                <input
                  autoFocus
                  required
                  minLength={2}
                  maxLength={160}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label>
                {bi("Phone (optional)", "الهاتف (اختياري)")}
                <input
                  type="tel"
                  dir="ltr"
                  maxLength={40}
                  value={englishDigits(phone)}
                  onChange={(e) => setPhone(englishDigits(e.target.value))}
                />
              </label>
              {!active && (
                <label>
                  {bi("Opening debt (EGP)", "رصيد سابق على العميل (ج.م)")}
                  <input
                    type="number"
                    dir="ltr"
                    min="0"
                    max="9999999999.99"
                    step=".01"
                    placeholder="0.00"
                    value={opening}
                    onChange={(e) => setOpening(e.target.value)}
                  />
                </label>
              )}
              <div className="station-actions">
                <button
                  className="button button-secondary"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setCreating(false);
                    setError("");
                  }}
                >
                  {bi("Back", "رجوع")}
                </button>
                <button className="button button-primary" disabled={busy}>
                  {active ? bi("Save changes", "حفظ التعديل") : bi("Save customer", "حفظ العميل")}
                </button>
              </div>
            </form>
          ) : active ? (
            <>
              <div className="station-actions">
                <div>
                  <bdi className="customer-code" dir="ltr">
                    #{active.id}
                  </bdi>{" "}
                  <strong>{active.name}</strong> <bdi>{englishDigits(active.phone)}</bdi>
                </div>
                <button
                  className="button button-secondary"
                  disabled={busy}
                  onClick={() => {
                    setName(active.name);
                    setPhone(active.phone);
                    setCreating(true);
                    setError("");
                    setNotice("");
                  }}
                >
                  {bi("Edit customer", "تعديل العميل")}
                </button>
                <button
                  className="button button-secondary"
                  disabled={busy}
                  onClick={() => changeStatus(active)}
                >
                  {bi("Delete", "حذف")}
                </button>
              </div>
              {account && (
                <>
                  <p>
                    {bi("Outstanding balance", "الرصيد المستحق")}{" "}
                    <strong>{formatCurrency(Number(account.balance))}</strong>
                  </p>
                  {Number(account.opening_balance) > 0 && (
                    <p>
                      {bi("Opening debt", "الرصيد السابق")}{" "}
                      <bdi>{formatCurrency(Number(account.opening_balance))}</bdi> ·{" "}
                      {bi("Remaining", "المتبقي منه")}{" "}
                      <bdi>{formatCurrency(Number(account.opening_due))}</bdi>
                    </p>
                  )}
                  {before > 0 && !account.invoices.length && (
                    <button className="button button-secondary" onClick={() => setBefore(0)}>
                      {bi("Latest invoices", "أحدث الفواتير")}
                    </button>
                  )}
                  {(account.invoices.length > 0 || Number(account.opening_due) > 0) && (
                    <form onSubmit={collect}>
                      <label>
                        {bi("Apply payment to", "التحصيل من")}
                        <select
                          value={invoice}
                          onChange={(e) => {
                            setInvoice(e.target.value);
                            setAmount("");
                          }}
                        >
                          {Number(account.opening_due) > 0 && (
                            <option value="opening">
                              {bi("Opening debt", "الرصيد السابق")} ·{" "}
                              {formatCurrency(Number(account.opening_due))}
                            </option>
                          )}
                          {account.invoices.map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.invoice_number} · {formatCurrency(Number(i.balance_due))}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="station-actions">
                        {before > 0 && (
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => setBefore(0)}
                          >
                            {bi("Latest invoices", "أحدث الفواتير")}
                          </button>
                        )}
                        {account.invoices.length === 30 && (
                          <button
                            type="button"
                            className="button button-secondary"
                            onClick={() => setBefore(account.invoices[29].id)}
                          >
                            {bi("Older invoices", "فواتير أقدم")}
                          </button>
                        )}
                      </div>
                      <label>
                        {bi("Cash payment", "المبلغ المحصّل نقدًا")}
                        <input
                          type="number"
                          step=".01"
                          min=".01"
                          max={chosenInvoice?.balance_due}
                          required
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                        />
                      </label>
                      <div className="station-actions">
                        <button
                          className="button button-secondary"
                          type="button"
                          disabled={busy || !chosenInvoice}
                          onClick={() => setAmount(Number(chosenInvoice?.balance_due).toFixed(2))}
                        >
                          {bi("Pay in full", "تحصيل المتبقي بالكامل")}
                        </button>
                        <button className="button button-primary" disabled={busy}>
                          {bi("Record payment", "تسجيل التحصيل")}
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}
            </>
          ) : null}
        </section>
      </div>
    </>
  );
}
