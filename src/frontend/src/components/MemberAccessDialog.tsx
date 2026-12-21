import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { updateStaff } from "../api";
import { t } from "../i18n";
import { bi } from "../preferences";
import type { Permission, StaffMember } from "../types";
import { navigationItems, pageLabel } from "./AppShell";

interface Props {
  member: StaffMember;
  ownAccount: boolean;
  onClose: () => void;
  onSaved: () => void;
}

const actions = [
  { key: "inventory_manage", parent: "inventory", en: "Allow product changes and stocktakes", ar: "السماح بتعديل الأصناف وتسجيل الجرد" },
  { key: "sale_returns", parent: "pos", en: "Allow customer returns", ar: "السماح بمرتجعات البيع" },
  { key: "purchase_returns", parent: "purchasing", en: "Allow supplier returns", ar: "السماح بمرتجعات الموردين" },
] as const;

export function MemberAccessDialog({ member, ownAccount, onClose, onSaved }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<Permission[]>(member.permissions);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function toggle(key: Permission, enabled: boolean) {
    setSelected(current => enabled ? [...current, key] : current.filter(value =>
      value !== key && !actions.some(action => action.parent === key && action.key === value)));
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const isDefault = selected.length === member.default_permissions.length
        && member.default_permissions.every(key => selected.includes(key));
      await updateStaff(member.id, { permissions: isDefault ? null : selected });
      window.dispatchEvent(new Event("pharmasys-access-changed"));
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Could not save this account."));
      setSaving(false);
    }
  }
  return <dialog className="modal-card access-dialog" ref={dialog} aria-labelledby="access-title"
    onCancel={event => { event.preventDefault(); if (!saving) onClose(); }}>
    <div className="modal-heading">
      <div><h2 id="access-title">{bi("Screen permissions", "صلاحيات الشاشات")}</h2>
        <p>{member.full_name} · <bdi>{member.username}</bdi></p></div>
      <button type="button" className="icon-button" disabled={saving} onClick={onClose} aria-label={t("Close account form")}><X size={19}/></button>
    </div>
    <form onSubmit={save}>
      <fieldset disabled={saving}>
        <legend>{bi("Screens this member can open", "الشاشات اللي يقدر العضو يفتحها")}</legend>
        <div className="access-options">
          {navigationItems.filter(item => item.id !== "customers").map(({id, icon: Icon}) => <label key={id}>
            <input type="checkbox" checked={selected.includes(id)} disabled={ownAccount && id === "staff"}
              onChange={e => toggle(id, e.target.checked)} />
            <Icon size={16} aria-hidden="true"/><span>{t(pageLabel(id, member.role))}{id === "pos" && bi(" & customers", " والعملاء")}</span>
          </label>)}
        </div>
        {actions.filter(action => selected.includes(action.parent)).map(action => <label key={action.key} className="stock-access-option">
          <input type="checkbox" checked={selected.includes(action.key)} onChange={e => toggle(action.key, e.target.checked)}/>
          {bi(action.en, action.ar)}
        </label>)}
        {ownAccount && <p>{bi("Keep Team enabled to manage your pharmacy's accounts.", "إدارة الفريق مفعّلة لحسابك عشان تقدر تدير صلاحيات الصيدلية.")}</p>}
        {!selected.length && <p>{bi("This member can sign in and will see an empty workspace.", "العضو يقدر يسجّل الدخول، وهتظهر له رسالة إن مفيش شاشات متاحة.")}</p>}
        <button className="button button-small button-secondary" type="button" onClick={() => setSelected(member.default_permissions)}>
          {bi("Use role defaults", "استعادة صلاحيات الدور")}
        </button>
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="modal-actions">
        <button className="button button-secondary" type="button" disabled={saving} onClick={onClose}>{t("Cancel")}</button>
        <button className="button button-primary" type="submit" disabled={saving}>{saving ? t("Saving…") : t("Save changes")}</button>
      </div>
    </form>
  </dialog>;
}
