import { useState } from "react";
import { CloudUpload, FileKey, FolderOpen, Link2, Monitor, Unlink } from "lucide-react";
import { bi, locale } from "../preferences";
import { SettingRow } from "./SettingsControls";

type StationProps = {
  state: BackupScheduleStatus;
  run: (action:StationAction, address?:string) => void;
};

export function NetworkSettings({state,run}:StationProps) {
  const [selected, setSelected] = useState("");
  const addresses = state.addresses || [];
  const address = [selected,state.activeAddress].find(ip => addresses.includes(ip)) || addresses[0] || "";
  const isHost = state.station==="host";
  return <>
    <SettingRow title={bi("This computer","وضع الجهاز")}>
      <strong>{isHost ? bi("Main computer","جهاز رئيسي") : state.station==="client" ?
        bi("Connected computer","جهاز متصل بالرئيسي") : bi("Standalone","جهاز مستقل")}</strong>
      <p className="setting-note">{isHost ?
        bi("Keep PharmaSys open on this computer while other stations are working.",
          "خلّي البرنامج مفتوح على الجهاز ده طول ما الأجهزة التانية شغّالة.") :
        state.station==="client" ?
          bi("Sales, stock and backups are managed on the main computer.","المبيعات والمخزون والنسخ الاحتياطي على الجهاز الرئيسي.") :
          bi("This computer uses its own database. To share it, run Setup again and select Main computer.",
          "الجهاز ده له قاعدة بيانات مستقلة. عشان تشاركها شغّل السيطب تاني واختار Main computer.")}</p>
    </SettingRow>
    {isHost && <>
      <SettingRow title={bi("Local network","الشبكة المحلية")}>
        {addresses.length ? <select dir="ltr" aria-label={bi("Host address","عنوان الجهاز الرئيسي")} value={address}
          onChange={e=>setSelected(e.target.value)}>
          {addresses.map(ip=><option value={ip} key={ip}>{ip}</option>)}
        </select> : bi("Connect to the pharmacy network.","وصّل الجهاز بشبكة الصيدلية.")}
        <p className="setting-note">{bi("Select the main computer's address on the pharmacy network.",
          "اختار عنوان الجهاز الرئيسي على شبكة الصيدلية.")}</p>
      </SettingRow>
      <SettingRow title={bi("Pair computers","ربط الأجهزة")}>
        <div className="setting-tools">
          <button className="button button-secondary" disabled={!address} onClick={()=>run("share",address)}>
            <FileKey size={16}/>{bi("Export connection file","تصدير ملف الربط")}
          </button>
          {(state.activeAddress || state.networkError) && <button className="setting-action" onClick={()=>run("stop")}>
            <Unlink size={15}/>{bi("Stop sharing","إيقاف المشاركة")}
          </button>}
        </div>
        <p className="setting-note">{bi("Transfer the .pharmalink file privately. Choose Connected computer in Setup on the other PC, then select this file on first launch.",
          "انقل ملف الربط بأمان للجهاز التاني. اختار Connected computer في السيطب، وبعدين افتح الملف من البرنامج عند أول تشغيل.")}</p>
      </SettingRow>
    </>}
    {(isHost || state.activeAddress) && <SettingRow title={bi("Connection","الاتصال")}>
      {state.networkError ? bi("Check the address and export a new file.","راجع عنوان الشبكة وصدّر ملف ربط جديد.") :
        state.activeAddress ? <span className="station-connected"><Monitor size={16}/>
          {isHost ? bi("Sharing on","المشاركة شغّالة على") : bi("Main computer","الجهاز الرئيسي")} <bdi>{state.activeAddress}</bdi>
        </span> : bi("Sharing off","المشاركة متوقفة")}
    </SettingRow>}
  </>;
}

export function stationTime(value:string) {
  return new Date(value).toLocaleString(locale(),{dateStyle:"medium",timeStyle:"short"});
}

export function DriveSettings({state,run}: StationProps) {
  const messages:Record<number,string> = {
    11:bi("Sign in to Google again.","اربط حساب Google من جديد."),
    13:bi("Drive could not confirm upload. Check Drive access and available space.","تعذّر تأكيد الرفع. راجع صلاحية Drive والمساحة المتاحة."),
    14:bi("The encrypted copy is invalid.","تعذّر التحقق من النسخة المشفّرة."),
    15:bi("Waiting for a connection. The next check will retry.","في انتظار الاتصال. البرنامج هيحاول تاني في الفحص الجاي."),
    16:bi("Upload verified. Old copies could not be moved to trash.","تم تأكيد الرفع وتعذّر نقل النسخ القديمة للمهملات."),
  };
  return <>
    <SettingRow title="Google Drive">
      <div className="setting-tools">
        <button className="button button-secondary" onClick={()=>run("connect")}>
          <Link2 size={16}/>{state.bundledDrive ? state.driveConnected ? bi("Change Google account","تغيير حساب Google") : bi("Connect Google Drive","ربط حساب Google Drive") : bi("Choose OAuth JSON and connect","اختيار ملف JSON وربط الحساب")}
        </button>
        {state.driveConnected && <>
          <button className="setting-action" onClick={()=>run("renew")}><Link2 size={16}/>{bi("Reconnect","إعادة الربط")}</button>
          <button className="setting-action" onClick={()=>run("disconnect")}><Unlink size={15}/>{bi("Disconnect","فصل الحساب")}</button>
        </>}
      </div>
      <p className="setting-note">{state.bundledDrive ? bi("Choose your account in the browser. The first encrypted backup starts after approval.", "اختار حساب الصيدلية في المتصفح. هتبدأ أول نسخة مشفّرة تلقائيًا بعد الموافقة.") : bi("Select the Desktop app JSON, then approve in your browser. The first encrypted backup starts after approval.",
        "اختار ملف Desktop app من Google Cloud، ووافق في المتصفح. أول نسخة مشفّرة هتترفع بعد الموافقة.")}</p>
      <p className="setting-note">{bi("Older automatic copies are moved to Drive trash after the retention period.",
        "النسخ التلقائية الأقدم من مدة الاحتفاظ بتتنقل لمهملات Drive بعد نجاح رفع نسخة جديدة.")}</p>
      <details className="drive-help">
        <summary>{bi("Advanced · Use your own Google project", "إعدادات متقدمة · استخدام مشروع Google خاص")}</summary>
        {state.bundledDrive && <button className="setting-action" onClick={()=>run("import")}><FolderOpen size={15}/>{bi("Use a different OAuth file","اختيار ملف ربط آخر")}</button>}
        <ol>
          <li>{bi("Create a project in Google Cloud Console and enable Google Drive API.",
            "اعمل مشروع في Google Cloud Console وفعّل Google Drive API.")}</li>
          <li>{bi("In Google Auth Platform, set up Branding and Audience. In testing, add the pharmacy account to Test users.",
            "من Google Auth Platform اضبط Branding وAudience. في وضع التجربة أضف حساب الصيدلية إلى Test users.")}</li>
          <li>{bi("Under Data Access select the drive.file scope.", "من Data Access اختار صلاحية drive.file.")}</li>
          <li>{bi("Open Clients, select Create client, then Desktop app. Download the JSON and choose it above.",
            "من Clients اختار Create client ثم Desktop app. نزّل ملف JSON واختاره من الزر فوق.")}</li>
        </ol>
        <p>{bi("For external apps in Testing, Google sign-in expires after 7 days. Publish before routine use.",
          "لو بتستخدم مشروع خاص في وضع Testing، الربط بينتهي بعد 7 أيام.")}</p>
        <button className="setting-action" onClick={()=>run("console")}>
          {bi("Open Google Cloud Console", "فتح Google Cloud Console")}
        </button>
      </details>
    </SettingRow>
    <SettingRow title={bi("Last verified upload","آخر رفع مؤكد")}>
      {state.driveConnected ? <>
        {state.driveUploaded ? <><strong>{stationTime(state.driveUploaded)}</strong>
          <p className="setting-note"><bdi>{state.location}</bdi></p></> :
          bi("No upload confirmed yet.","لسه مفيش رفع مؤكد.")}
        {state.driveCode!==0 && <p role="status">{messages[state.driveCode] || messages[13]}</p>}
        <button className="setting-action" onClick={()=>run("now")}>
          <CloudUpload size={15}/>{bi("Back up now","نسخ ورفع الآن")}
        </button>
      </> : bi("Account not connected. Only the emergency copy is active.","الحساب غير مربوط. المتاح حاليًا نسخة الطوارئ المحلية فقط.")}
    </SettingRow>
  </>;
}
