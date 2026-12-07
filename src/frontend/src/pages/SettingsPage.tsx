import { useEffect, useState } from "react";
import { API_BASE, getToken, request } from "../api";
import { lazy, Suspense } from "react";
const ReceiptSettings = lazy(() => import("../components/ReceiptSettings").then(m => ({default:m.ReceiptSettings})));
import { bi, prefs, setPrefs } from "../preferences";

export function SettingsPage({ admin }: { admin: boolean }) {
  const [printers, setPrinters] = useState<
    { name: string; displayName: string }[]
  >([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [schedule, setSchedule] = useState<BackupScheduleStatus|null>(null);
  async function refreshBackup() {
    try {setSchedule(await window.pharmasys?.backupStatus?.(getToken()) ?? null);}
    catch(e){setNotice(String(e));}
  }
  async function refresh() {
    try {
      setPrinters((await window.pharmasys?.printers()) ?? []);
    } catch {
      setNotice(
        bi("Could not read Windows printers.", "تعذر قراءة طابعات ويندوز."),
      );
    }
  }
  useEffect(() => {
    void refresh();
    if(admin) void refreshBackup();
  }, [admin]);
  async function backup() {
    setBusy(true);
    setNotice("");
    try {
      const r = await fetch(API_BASE + "/workstation/backup", {
        headers: { Authorization: "Bearer " + getToken() },
      });
      if (!r.ok) throw new Error((await r.json()).detail);
      const url = URL.createObjectURL(await r.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download =
        "PharmaSys-" +
        new Date().toISOString().replace(/[:.]/g, "-") +
        ".sqlite3";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setNotice(
        bi("Backup download started.", "بدأ تنزيل نسخة قاعدة البيانات."),
      );
    } catch (e) {
      setNotice(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function importFile(file: File) {
    setBusy(true);
    try {
      if (file.size > 2000000)
        throw new Error(
          bi("Maximum CSV size is 2 MB.", "أقصى حجم للملف ٢ ميجابايت."),
        );
      const r = await request<{ count: number }>("/workstation/packs/import", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: await file.text(),
      });
      setNotice(bi("Imported packages: ", "عدد العبوات المستوردة: ") + r.count);
    } catch (e) {
      setNotice(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="station-page">
      <h1>{bi("Settings", "الإعدادات")}</h1>
      <section className="station-panel">
        <h2>{bi("Appearance and language", "المظهر واللغة")}</h2>
        <div className="station-fields">
          <label>
            {bi("Theme", "المظهر")}
            <select
              value={prefs.theme}
              onChange={(e) =>
                setPrefs({ theme: e.target.value as typeof prefs.theme })
              }
            >
              <option value="light">{bi("Light", "فاتح")}</option>
              <option value="dark">{bi("Dark", "داكن")}</option>
            </select>
          </label>
          <label>
            {bi("Language", "اللغة")}
            <select
              value={prefs.language}
              onChange={(e) =>
                setPrefs({ language: e.target.value as typeof prefs.language })
              }
            >
              <option value="en">English</option>
              <option value="ar">العربية</option>
            </select>
          </label>
        </div>
      </section>
      <section className="station-panel">
        <h2>{bi("Printers and paper", "الطابعات والورق")}</h2>
        <p>
          {window.pharmasys
            ? bi(
                "Choose the installed Windows queue for each job.",
                "اختَر طابعة ويندوز المثبتة لكل نوع طباعة.",
              )
            : bi(
                "The browser asks for a printer each time. Desktop can remember each printer.",
                "المتصفح يطلب اختيار الطابعة عند كل طباعة. نسخة ويندوز تحفظ طابعة لكل نوع.",
              )}
        </p>
        <div className="station-fields">
          {(["receiptPrinter", "labelPrinter"] as const).map((key) => (
            <label key={key}>
              {key === "receiptPrinter"
                ? bi("Receipt printer", "طابعة الفواتير")
                : bi("Barcode printer", "طابعة الباركود")}
              <select
                disabled={!window.pharmasys}
                value={prefs[key]}
                onChange={(e) => setPrefs({ [key]: e.target.value })}
              >
                <option value="">
                  {bi("Ask when printing", "اختيار عند الطباعة")}
                </option>
                {prefs[key] && !printers.some((p) => p.name === prefs[key]) && (
                  <option value={prefs[key]}>
                    {prefs[key]} ({bi("unavailable", "غير متاحة")})
                  </option>
                )}
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName || p.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            {bi("Print sales receipts", "طباعة فاتورة البيع")}
            <select
              value={prefs.autoPrintReceipt ? "automatic" : "manual"}
              onChange={(e) => setPrefs({ autoPrintReceipt: e.target.value === "automatic" })}
            >
              <option value="manual">{bi("On request", "عند الطلب")}</option>
              <option value="automatic">{bi("Automatically after each sale", "تلقائيًا بعد كل بيع")}</option>
            </select>
          </label>
          <label>
            {bi("Receipt language", "لغة الفاتورة")}
            <select value={prefs.receiptLanguage} onChange={e => setPrefs({receiptLanguage: e.target.value as typeof prefs.receiptLanguage})}>
              <option value="ar" lang="ar">العربية</option>
              <option value="en" lang="en">English</option>
            </select>
          </label>
          <label>
            {bi("Receipt paper", "ورق الفاتورة")}
            <select
              value={prefs.receiptSize}
              onChange={(e) =>
                setPrefs({
                  receiptSize: e.target.value as typeof prefs.receiptSize,
                })
              }
            >
              {["58", "80", "A4"].map((s) => (
                <option key={s} value={s}>
                  {s === "A4" ? s : s + " mm"}
                </option>
              ))}
            </select>
          </label>
          <label>
            {bi("Barcode labels", "مقاس الملصق")}
            <select
              value={prefs.labelSize}
              onChange={(e) =>
                setPrefs({
                  labelSize: e.target.value as typeof prefs.labelSize,
                })
              }
            >
              {["A4", "40x30", "50x30", "60x40"].map((s) => (
                <option key={s} value={s}>
                  {s === "A4" ? "A4 (3 × 8)" : s + " mm"}
                </option>
              ))}
            </select>
          </label>
        </div>
        {window.pharmasys && prefs.autoPrintReceipt && !prefs.receiptPrinter && (
          <p>{bi("Automatic receipts use the default Windows printer.", "الفواتير التلقائية بتتطبع على طابعة ويندوز الافتراضية.")}</p>
        )}
        {window.pharmasys && (
          <button className="button button-secondary" onClick={refresh}>
            {bi("Refresh printers", "تحديث الطابعات")}
          </button>
        )}
      </section>
      {admin && <Suspense fallback={null}><ReceiptSettings /></Suspense>}
      {admin && (
        <section className="station-panel">
          <h2>
            {bi(
              "Database and product catalog",
              "قاعدة البيانات وكتالوج الأصناف",
            )}
          </h2>
          <p>
            {bi(
              "Save a complete local database snapshot. Keep the file in a protected location.",
              "احفظ نسخة كاملة من قاعدة البيانات المحلية في مكان محمي.",
            )}
          </p>
          <button
            className="button button-primary"
            onClick={backup}
            disabled={busy}
          >
            {bi("Download database backup", "تنزيل نسخة احتياطية")}
          </button>
          {schedule && <section className="station-panel">
            <h2>{bi("Automatic backups","النسخ التلقائي")}</h2>
            <p>{schedule.mode==="cloud"?bi("Encrypted sync-folder backup","نسخة مشفّرة في مجلد المزامنة"):bi("Local backup","نسخة على الجهاز")} · {bi("Every","كل")} {schedule.hours} {bi("hours","ساعة")} · {bi("Keep for","الاحتفاظ لمدة")} {schedule.days} {bi("days","يوم")}</p>
            <p>{schedule.scheduled?bi("Windows checks while this user is signed in, including when PharmaSys is closed.","ويندوز يتابع المواعيد حتى والبرنامج مقفول طالما المستخدم مسجل الدخول."):bi("Backups run while the app is open. Windows scheduling is unavailable or starting.","النسخ يعمل أثناء فتح البرنامج. جدولة ويندوز غير متاحة أو قيد التشغيل.")}</p>
            <p>{bi("Last saved file","آخر ملف محفوظ")} · <bdi>{schedule.location || bi("No completed backup yet","لم تكتمل نسخة بعد")}</bdi></p>
            {schedule.error&&<p role="alert">{schedule.error}</p>}
            <div className="station-actions">
              <button className="button button-secondary" onClick={refreshBackup}>{bi("Refresh backup status","تحديث حالة النسخ")}</button>
              <button className="button button-secondary" onClick={()=>window.pharmasys?.recover(getToken()).catch(e=>setNotice(String(e)))}>{bi("Decrypt a backup copy","فك تشفير نسخة للاسترجاع")}</button>
            </div>
          </section>}
          <label>
            {bi("Import supplier CSV", "استيراد كتالوج المورد CSV")}{" "}
            <small dir="ltr">barcode,name,manufacturer</small>
            <input
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void importFile(f);
              }}
            />
          </label>
          <small>
            {bi("Offline package catalog", "كتالوج العبوات المحلي")} · eg-drugs
            / Mahmoud Mohamed · CC BY 4.0
          </small>
        </section>
      )}
      {notice && (
        <p className="station-notice" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
