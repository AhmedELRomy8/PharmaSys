import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Printer, X } from "lucide-react";
import { bi, locale, prefs } from "../preferences";
import { printDocument } from "../printing";

export const today = (instant: Date = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Africa/Cairo",
  }).format(instant);

export const amount = (value: number | string) =>
  Number(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export const cents = (value: number | string) => Math.round(Number(value) * 100);
export const currency = (value: number) =>
  new Intl.NumberFormat(locale(), {
    style: "currency",
    currency: "EGP",
    minimumFractionDigits: 2,
  }).format(value);

export function Modal({
  title,
  children,
  close,
  busy = false,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  wide?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    node.querySelector<HTMLElement>("[data-initial]")?.focus();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={"ops-dialog station-panel" + (wide ? " ops-wide" : "")}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header className="ops-bar">
        <h2 id={id}>{title}</h2>
        <button type="button" className="ops-icon" aria-label={bi("Close", "إغلاق")} disabled={busy} onClick={close}>
          <X size={19} />
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function PaperPreview({
  title,
  children,
  close,
  busy,
  actions,
  message,
  receipt = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  actions?: ReactNode;
  message?: string;
  receipt?: boolean;
}) {
  const paper = useRef<HTMLDivElement>(null);
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState("");
  async function print() {
    setError("");
    setPrinting(true);
    try {
      if (receipt) await printDocument("receipt", paper.current?.firstElementChild ?? null);
      else await printDocument("report", paper.current);
    } catch (e) {
      setError(String(e));
    } finally {
      setPrinting(false);
    }
  }
  return (
    <Modal title={title} close={close} busy={busy || printing} wide={!receipt}>
      <div className={receipt ? "ops-preview ops-receipt-preview" : "ops-preview"}>
        <div
          className={receipt ? "thermal-preview" : "report-paper ops-paper"}
          ref={paper}
          lang={locale()}
          dir={prefs.language === "ar" ? "rtl" : "ltr"}
        >
          {children}
        </div>
      </div>
      {(error || message) && (
        <p role="alert" className="inline-error">
          {error || message}
        </p>
      )}
      <fieldset className="ops-actions" disabled={busy || printing}>
        <button type="button" className="button button-secondary" onClick={close}>
          {bi("Back", "رجوع")}
        </button>
        <button type="button" className={"button " + (actions ? "button-secondary" : "button-primary")} onClick={print}>
          <Printer size={17} />
          {printing ? bi("Printing…", "جارٍ الطباعة…") : receipt ?
            bi("Print", "طباعة") + " · " + (prefs.receiptSize === "A4" ? "A4" : prefs.receiptSize + bi(" mm"," مم")) : bi("Print A4", "طباعة A4")}
        </button>
        {actions}
      </fieldset>
    </Modal>
  );
}

export function Pager({
  page,
  size,
  total,
  setPage,
}: {
  page: number;
  size: number;
  total: number;
  setPage: (page: number) => void;
}) {
  if (total <= size) return null;
  const pages = Math.ceil(total / size);
  return (
    <div className="ops-actions ops-pad">
      <button type="button" className="button button-secondary" disabled={!page} onClick={() => setPage(page - 1)}>
        {bi("Previous", "السابق")}
      </button>
      <bdi>
        {page + 1} / {pages}
      </bdi>
      <button
        type="button"
        className="button button-secondary"
        disabled={page >= pages - 1}
        onClick={() => setPage(page + 1)}
      >
        {bi("Next", "التالي")}
      </button>
    </div>
  );
}
