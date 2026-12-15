import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { DatabaseBackup, Download, Monitor, Network, Printer, ReceiptText,
  RefreshCw, RotateCcw, ScanBarcode, Store, SunMoon } from "lucide-react";
import JsBarcode from "jsbarcode";
import { API_BASE, getToken, request } from "../api";
import { bi, prefs, previewPrefs, savePrefs, type Preferences } from "../preferences";
import { DriveSettings, NetworkSettings, stationTime } from "../components/StationSettings";
import type { Layout } from "../components/ThermalReceipt";
import { FontSizeRow, languages, ChoiceRow, ReceiptLanguageRow, SettingRow } from "../components/SettingsControls";

const ReceiptSettings = lazy(() => import("../components/ReceiptSettings").then(m => ({default:m.ReceiptSettings})));
type PrinterInfo = { name: string; displayName: string };

function PrinterRow({ printers, name, change }: {
  printers: PrinterInfo[];
  name: "labelPrinter" | "receiptPrinter";
  change: (patch: Partial<Preferences>) => void;
}) {
  const selected = prefs[name];
  const options: [string, string][] = [["", bi("Ask when printing", "اختيار عند الطباعة")]];
  if (selected && !printers.some(p => p.name === selected)) {
    options.push([selected, selected + bi(" (unavailable)", " (غير متاحة)")]);
  }
  printers.forEach(p => options.push([p.name, p.displayName || p.name]));
  const title = name === "labelPrinter" ? bi("Label printer", "طابعة الملصقات") : bi("Receipt printer", "طابعة الإيصالات");
  return window.pharmasys?.printers ?
    <ChoiceRow title={title} name={name} value={selected} options={options} onChange={v => change({[name]:v})} /> :
    <SettingRow title={title}>{bi("Choose in the browser print dialog.", "اختيار الطابعة عند الطباعة من المتصفح.")}</SettingRow>;
}

function LabelPreview({ pharmacy }: { pharmacy: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const code = "2991000024012";
  useEffect(() => {
    if (svg.current) JsBarcode(svg.current, code, { displayValue:false, height:44, margin:0 });
  }, []);
  const [width,height] = prefs.labelSize === "A4" ? [64,34] : prefs.labelSize.split("x").map(Number);
  return <SettingRow title={bi("Label preview","معاينة الملصق")}>
    <div className="setting-label-paper" style={{width: width + "mm", minHeight: height + "mm"}}>
      <span dir="auto">{pharmacy}</span>
      <strong>{bi("Sample product","صنف تجريبي")}</strong>
      <svg ref={svg} role="img" aria-label={code} />
      <code>{code}</code>
    </div>
  </SettingRow>;
}

export function SettingsPage({ admin }: { admin: boolean }) {
  const sections = [
    ["appearance", SunMoon, bi("Appearance and language", "المظهر واللغة")],
    ["printing", Printer, bi("Receipt printing", "طباعة الفواتير")],
    ["labels", ScanBarcode, bi("Barcode labels", "ملصقات الباركود")],
    ["design", ReceiptText, bi("Receipt design", "تصميم الفاتورة")],
    ["pharmacy", Store, bi("Pharmacy details", "بيانات الصيدلية")],
    ["backup", DatabaseBackup, bi("Backups", "النسخ الاحتياطي")],
    ["network", Network, bi("Computers", "ربط الأجهزة")],
  ] as const;
  const themes = [["dark", bi("Dark", "غامق")], ["light", bi("Light", "فاتح")]] as const;
  const [section, setSection] = useState<typeof sections[number][0]>("printing");
  const [showPreview, setShowPreview] = useState(false);
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [schedule, setSchedule] = useState<BackupScheduleStatus|null>(null);
  const [draft, setDraft] = useState<Layout|null>(null);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const storedLayout = useRef<Layout|null>(null);
  const storedPrefs = useRef(prefs);
  const layoutDirty = admin && JSON.stringify(draft) !== JSON.stringify(storedLayout.current);
  const localDirty = JSON.stringify(prefs) !== JSON.stringify(storedPrefs.current);
  const dirty = layoutDirty || localDirty;
  const shared = section === "design" || section === "pharmacy";
  const printerSection = section === "printing" || section === "labels";

  useEffect(() => {
    const controller = new AbortController();
    request<Layout>("/receipt-layout", {signal:controller.signal}).then(data => {
      if (controller.signal.aborted) return;
      storedLayout.current = data;
      setDraft(data);
    }).catch(e => {
      if (!controller.signal.aborted) setLoadError(String(e));
    });
    return () => controller.abort();
  }, [reload]);
  useEffect(() => () => {
    if (prefs !== storedPrefs.current) previewPrefs(storedPrefs.current);
  }, []);

  function change(patch: Partial<Preferences>) {
    setNotice("");
    previewPrefs(patch);
  }
  function changeLayout(patch: Partial<Layout>) {
    if (!admin) return;
    setNotice("");
    setDraft(d => d && {...d,...patch});
  }
  function undo() {
    change(storedPrefs.current);
    setDraft(storedLayout.current);
  }
  async function save() {
    if (!dirty || busy) return;
    const toSave = prefs;
    setBusy(true);
    setNotice("");
    try {
      if (draft && layoutDirty) {
        const data = await request<Layout>("/receipt-layout", {method:"PUT", body:JSON.stringify(draft)});
        storedLayout.current = data;
        setDraft(data);
      }
      if (localDirty) {
        savePrefs(toSave);
        storedPrefs.current = toSave;
      }
      setNotice(bi("Changes saved.", "تم حفظ التغييرات."));
    } catch (e) {
      setNotice(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function refreshBackup() {
    try {setSchedule(await window.pharmasys?.backupStatus?.(getToken()) ?? null);}
    catch(e){setNotice(String(e));}
  }
  async function stationAction(action:StationAction, address?:string) {
    if (!window.pharmasys?.stationAction || busy) return;
    if (action==="stop" && !window.confirm(bi("Disconnect all computers and invalidate the current connection file?",
      "إيقاف كل الأجهزة المتصلة وإلغاء ملف الربط الحالي؟"))) return;
    if (action==="disconnect" && !window.confirm(bi("Stop automatic Drive backups on this device? Existing copies will remain in Drive.",
      "إيقاف الرفع التلقائي من الجهاز ده؟ النسخ الموجودة على Drive هتفضل زي ما هي."))) return;
    setBusy(true);
    setNotice(action==="connect" || action==="import" || action==="renew" ? bi("Complete sign-in in your browser…","كمّل تسجيل الدخول في المتصفح…") :
      bi("Working…","جارٍ التنفيذ…"));
    try {
      const code = await window.pharmasys.stationAction(getToken(),action,address);
      await refreshBackup();
      const messages: Record<string,string> = {
        cancelled:"", opened:"",
        busy:bi("A backup or another operation is in progress.","في عملية شغّالة بالفعل، جرّب تاني بعد شوية."),
        shared:bi("Connection file saved.","تم حفظ ملف الربط."),
        stopped:bi("Sharing stopped. Previous connection files are no longer valid.","تم إيقاف المشاركة وإلغاء ملفات الربط القديمة."),
        checked:bi("Backup check finished.","اكتمل فحص النسخ الاحتياطي."),
        invalid:bi("Select a Google Desktop app OAuth JSON file.","اختار ملف Google OAuth JSON من نوع Desktop app."),
        auth:bi("Authorization failed. Check your desktop client and Google account.","تعذّر الربط. راجع إعدادات التطبيق وحساب Google."),
        expired:bi("Sign-in was cancelled or timed out.","تسجيل الدخول اتلغى أو انتهت مهلته."),
        disconnected:bi("Account disconnected from this computer.","تم فصل الحساب من الجهاز ده."),
        offline:bi("Check your internet connection.","راجع اتصال الإنترنت."),
      };
      setNotice(messages[code] ?? bi("Could not complete the operation. Check the status above.","تعذّر إتمام العملية. راجع الحالة بالأعلى."));
    } catch(e) { setNotice(String(e)); } finally { setBusy(false); }
  }
  async function refresh() {
    try {
      setPrinters((await window.pharmasys?.printers?.()) ?? []);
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
  const loading = bi("Loading…", "جارٍ التحميل…");
  const layoutStatus = loadError ? <div role="alert">{loadError}
    <button className="setting-action" onClick={() => { setLoadError(""); setReload(r=>r+1); }}>
      <RefreshCw size={15}/>{bi("Retry","إعادة المحاولة")}
    </button>
  </div> : loading;
  const status = layoutDirty ? bi("Unsaved receipt changes for all devices", "تغييرات غير محفوظة في الفاتورة لكل أجهزة الصيدلية") :
    localDirty ? bi("Unsaved changes on this device", "تغييرات غير محفوظة على الجهاز ده") :
    shared ? bi("Shared by all pharmacy devices", "التصميم مشترك بين كل أجهزة الصيدلية") :
    section === "printing" && admin ? bi("Font size is shared across devices", "حجم الخط مشترك بين كل أجهزة الصيدلية") :
    printerSection || section === "appearance" ? bi("Settings for this device", "الإعدادات دي خاصة بالجهاز ده") : "";

  return <section className="settings-page">
    <header className="settings-title">
      <h1>{bi("Settings","الإعدادات")}</h1>
    </header>
    <div className="settings-frame" data-compact={prefs.compactSettings}>
      <nav className="settings-nav" aria-label={bi("Settings categories", "أقسام الإعدادات")}>
        <small>{bi("Pharmacy settings", "إعدادات الصيدلية")}</small>
        {sections.slice(0,admin ? (window.pharmasys?.station ? sections.length : sections.length-1) : 3).map(([key, Icon, title]) =>
          <button key={key} aria-current={section === key ? "page" : undefined} onClick={() => {
            setSection(key); setShowPreview(false); setNotice("");
          }}>
            <Icon size={17}/>{title}
          </button>)}
        <div><Monitor size={15}/>{bi("This device", "الجهاز الحالي")}</div>
      </nav>
      <div className="settings-panel">
        <header className="settings-heading">
          <h2>{sections.find(([key]) => section === key)?.[2]}</h2>
          <div className="setting-tools">
            {printerSection && window.pharmasys?.printers && <button className="setting-action" onClick={refresh}>
              <RefreshCw size={14}/>{bi("Refresh printers", "تحديث الطابعات")}</button>}
            {section === "printing" && <button className="setting-action" onClick={() => {
              if (admin) setSection("design"); else setShowPreview(v => !v);
            }}><ReceiptText size={16}/>{showPreview ? bi("Hide preview","إخفاء المعاينة") : bi("Preview receipt", "معاينة الفاتورة")}</button>}
            {shared && <button className="setting-action" onClick={() => setSection("printing")}>
              <Printer size={16}/>{bi("Printing settings", "إعدادات الطباعة")}</button>}
          </div>
        </header>
        <fieldset className="settings-body" disabled={busy}>
          {section === "appearance" && <>
            <ChoiceRow title={bi("Theme", "المظهر")} name="theme" value={prefs.theme} options={themes} onChange={theme => change({theme})} />
            <ChoiceRow title={bi("App language", "لغة البرنامج")} name="language" value={prefs.language}
              options={languages} onChange={language => change({language})} />
            <ReceiptLanguageRow onChange={receiptLanguage => change({receiptLanguage})} />
            <SettingRow title={bi("Density", "طريقة العرض")}>
              <label className="setting-choice"><input type="checkbox" checked={prefs.compactSettings}
                onChange={e => change({compactSettings: e.target.checked})} />
                {bi("Reduce setting spacing", "مسافات أقل بين الإعدادات")}
              </label>
            </SettingRow>
          </>}
          {section === "printing" && <>
            <PrinterRow name="receiptPrinter" printers={printers} change={change} />
            <ChoiceRow name="receiptSize" title={bi("Paper size", "مقاس الورق")} value={prefs.receiptSize}
              options={[["80",bi("80 mm","80 مم")], ["58",bi("58 mm","58 مم")], ["A4","A4"]] as const}
              onChange={receiptSize => change({receiptSize})} />
            <ReceiptLanguageRow onChange={receiptLanguage => change({receiptLanguage})} />
            {admin && (draft ? <FontSizeRow value={draft.font_size} onChange={font_size => changeLayout({font_size})}/> :
              <SettingRow title={bi("Font size", "حجم الخط")}>{layoutStatus}</SettingRow>)}
            <SettingRow title={bi("After checkout", "بعد إتمام البيع")}>
              <label className="setting-choice"><input type="checkbox" checked={prefs.autoPrintReceipt}
                onChange={e => change({autoPrintReceipt: e.target.checked})} />
                {bi("Print receipt automatically", "طباعة الفاتورة تلقائيًا")}
              </label>
              {window.pharmasys && prefs.autoPrintReceipt && !prefs.receiptPrinter &&
                <p className="setting-note">{bi("Automatic receipts use the Windows default printer.", "الطباعة التلقائية هتستخدم طابعة ويندوز الافتراضية.")}</p>}
            </SettingRow>
          </>}
          {section === "labels" && <>
            <PrinterRow name="labelPrinter" printers={printers} change={change} />
            <ChoiceRow name="labelSize" title={bi("Size in mm", "المقاس بالملليمتر")} value={prefs.labelSize}
              options={[["50x30","50 × 30"],["40x30","40 × 30"],["60x40","60 × 40"],["A4","A4 (3 × 8)"]] as const}
              onChange={labelSize => change({labelSize})} />
            <LabelPreview pharmacy={draft?.name || ""} />
          </>}
          {((admin && shared) || showPreview) && (draft ?
            <Suspense fallback={loading}><ReceiptSettings draft={draft} change={changeLayout}
              language={receiptLanguage => change({receiptLanguage})}
              view={section === "pharmacy" ? "pharmacy" : section === "design" ? "design" : "preview"} />
            </Suspense> : layoutStatus)}
          {admin && (section === "network" || (section === "backup" && schedule?.station==="client")) && <>
            {schedule && <NetworkSettings state={schedule} run={stationAction} />}
            <button className="setting-action" onClick={refreshBackup}><RefreshCw size={14}/>{bi("Refresh","تحديث")}</button>
          </>}
          {admin && section === "backup" && schedule?.station!=="client" && window.pharmasys?.station!=="client" && <>
            {schedule && <>
              <SettingRow title={bi("Automatic backups","النسخ التلقائي")}>
                {bi("Every","كل")} {schedule.hours} {bi("hours","ساعة")}
                {(schedule.mode !== "local" || !schedule.offlineFolder) &&
                  <> · {bi("Keep for","احتفاظ لمدة")} {schedule.days} {bi("days","يوم")}</>}
                <p className="setting-note">{schedule.scheduled ?
                  bi("Windows checks while this user is signed in, even when PharmaSys is closed.","ويندوز بيتابع النسخ حتى والبرنامج مقفول طول ما المستخدم مسجل الدخول.") :
                  bi("Backups run while the app is open. Windows scheduling is unavailable or starting.","النسخ بيشتغل والبرنامج مفتوح. جدولة ويندوز غير متاحة أو قيد التشغيل.")}</p>
              </SettingRow>
              {schedule.mode === "drive" ? <DriveSettings state={schedule} run={stationAction} /> :
              <SettingRow title={bi("Online backup","النسخ أونلاين")}>
                {schedule.mode === "cloud" ? <>
                  <bdi>{schedule.provider || bi("Sync folder","مجلد المزامنة")}</bdi> · <bdi>{schedule.folder}</bdi>
                  <p className="setting-note">{bi("Files are encrypted here. Check the sync app for upload status.",
                    "النسخ بتتحفظ مشفّرة هنا. راجع تطبيق المزامنة للتأكد من اكتمال الرفع.")}</p>
                </> : bi("Offline only. Choose Google Drive during setup.", "أوفلاين فقط. تقدر تختار Google Drive أثناء التثبيت.")}
              </SettingRow>}
              {schedule.offlineFolder && <SettingRow title={bi("Emergency copy", "نسخة الطوارئ")}>
                {schedule.lastOffline && <p>{stationTime(schedule.lastOffline)}</p>}
                <bdi>{schedule.offlineLocation || schedule.offlineFolder}</bdi>
                <p className="setting-note">{bi("Only the latest copy is kept offline.", "الجهاز بيحتفظ بآخر نسخة بس في مجلد الطوارئ.")}</p>
              </SettingRow>}
              {schedule.mode !== "drive" && <SettingRow title={schedule.mode === "cloud" ? bi("Last sync file", "آخر ملف للمزامنة") : bi("Last saved file","آخر ملف محفوظ")}>
                <bdi>{schedule.location || bi("No completed backup yet","لم تكتمل نسخة بعد")}</bdi>
              </SettingRow>}
              {schedule.error && <p role="alert">{schedule.error}</p>}
              <div className="setting-tools">
                <button className="setting-action" onClick={refreshBackup}><RefreshCw size={14}/>{bi("Refresh status","تحديث حالة النسخ")}</button>
                <button className="setting-action" onClick={()=>window.pharmasys?.recover(getToken()).catch(e=>setNotice(String(e)))}>
                  {bi("Decrypt a backup copy","فك تشفير نسخة للاسترجاع")}
                </button>
              </div>
            </>}
            <SettingRow title={bi("Database", "قاعدة البيانات")}>
              <button className="button button-secondary" onClick={backup}>
                <Download size={16}/>{bi("Manual export", "تنزيل نسخة يدوية")}
              </button>
              <p className="setting-note">{bi("This manual SQLite export is unencrypted. Keep it in a secure location.", "النسخة اليدوية غير مشفّرة. احفظها في مكان آمن.")}</p>
            </SettingRow>
          </>}
        </fieldset>
        <footer className="settings-footer">
          <span role="status">{notice || status}</span>
          {(dirty || (section !== "backup" && section !== "network")) && <div className="setting-tools">
            <button className="setting-action" disabled={busy || !dirty} onClick={undo}>
              <RotateCcw size={15}/>{bi("Undo", "تراجع")}
            </button>
            <button className="button button-primary" disabled={busy || !dirty} onClick={save}>
              {bi("Save changes", "حفظ التغييرات")}
            </button>
          </div>}
        </footer>
      </div>
    </div>
  </section>;
}
