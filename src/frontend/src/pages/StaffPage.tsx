import { MemberAccessDialog } from "../components/MemberAccessDialog";
import { bi } from "../preferences";
import { t } from "../i18n";
import { KeyRound, Pencil, Plus, Search, Shield, UserRound, UserRoundCheck, UserRoundX, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createStaff, listStaff, updateStaff } from "../api";
import type { NewStaffMember, StaffMember, User } from "../types";

interface StaffPageProps {
  user: User;
}

const emptyDraft: NewStaffMember = { username: "", full_name: "", password: "", role: "STAFF" };

export function StaffPage({ user }: StaffPageProps) {
  const canManage = user.role === "ADMIN";
  const [accessMember, setAccessMember] = useState<StaffMember | null>(null);
  const [members, setMembers] = useState<StaffMember[]>([]);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<NewStaffMember>(emptyDraft);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function refresh() {
    setLoading(true);
    try {
      setMembers(await listStaff());
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : t("Could not load team members."));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  const visibleMembers = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return members;
    return members.filter((member) =>
      [member.full_name, member.username, member.role].some((value) => value.toLowerCase().includes(query)),
    );
  }, [members, search]);

  function openCreate() {
    setEditing(null);
    setDraft(emptyDraft);
    setError("");
    setMessage("");
    setModalOpen(true);
  }

  function openEdit(member: StaffMember) {
    setEditing(member);
    setDraft({ username: member.username, full_name: member.full_name, password: "", role: member.role });
    setError("");
    setMessage("");
    setModalOpen(true);
  }

  async function saveMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      if (editing) {
        const changes = {
          username: draft.username,
          full_name: draft.full_name,
          role: draft.role,
          ...(draft.password ? { password: draft.password } : {}),
        };
        await updateStaff(editing.id, changes);
        window.dispatchEvent(new Event("pharmasys-access-changed"));
        setMessage(t("Team member updated."));
      } else {
        await createStaff(draft);
        setMessage(t("Team member added."));
      }
      setModalOpen(false);
      await refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : t("Could not save this account."));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(member: StaffMember) {
    setError("");
    setMessage("");
    try {
      await updateStaff(member.id, { is_active: !member.is_active });
      setMessage(member.is_active ? t("Account deactivated.") : t("Account activated."));
      await refresh();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : t("Could not update this account."));
    }
  }

  const activeCount = members.filter((member) => member.is_active).length;
  const adminCount = members.filter((member) => member.is_active && member.role === "ADMIN").length;

  return (
    <div className="page-stack">
      <div className="page-heading staff-heading">
        <div>
          <p className="eyebrow">{t("ACCESS & RESPONSIBILITY")}</p>
          <h1>{t("Team members")}</h1>
          <p className="page-subtitle">{canManage ? t("Manage who can sign in and which pharmacy tasks they can access.") : bi("Accounts in this pharmacy", "حسابات الفريق في هذه الصيدلية")}</p>
        </div>
        {canManage && <button className="button button-primary" type="button" onClick={openCreate}><Plus size={17} /> {t("Add team member")}</button>}
      </div>

      <section className="inventory-summary staff-summary" aria-label={t("Team account summary")}>
        <StaffSummary label={t("Team members")} value={String(members.length)} detail={t("Accounts in this pharmacy")} />
        <StaffSummary label={t("Active accounts")} value={String(activeCount)} detail={t("Can sign in today")} />
        <StaffSummary label={t("Administrators")} value={String(adminCount)} detail={t("Admin access enabled")} />
      </section>

      {message && <p className="inline-success" role="status">{message}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}

      <section className="panel staff-panel">
        <div className="staff-toolbar">
          <div>
            <h2>{t("Pharmacy accounts")}</h2>
            <p>{t("Changes apply the next time a member signs in or makes an API request.")}</p>
          </div>
          <label className="table-search">
            <Search size={16} />
            <span className="visually-hidden">{t("Search team members")}</span>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Name, username, or role")} />
          </label>
        </div>

        {loading ? (
          <div className="table-loading" aria-live="polite">{t("Loading team accounts…")}</div>
        ) : visibleMembers.length ? (
          <div className="table-wrap">
            <table className="data-table staff-table">
              <thead><tr><th>{t("Team member")}</th><th>{t("Role")}</th><th>{t("Account status")}</th>{canManage && <th className="align-right">{t("Actions")}</th>}</tr></thead>
              <tbody>
                {visibleMembers.map((member) => (
                  <tr key={member.id}>
                    <td>
                      <div className="staff-member-cell">
                        <span className="staff-avatar"><UserRound size={16} /></span>
                        <span><strong>{member.full_name}{member.id === user.id && <small className="you-label">{t("You")}</small>}</strong><small>{member.username}</small></span>
                      </div>
                    </td>
                    <td><span className={member.role === "ADMIN" ? "role-pill role-admin" : "role-pill"}><Shield size={13} /> {member.role === "ADMIN" ? t("Admin") : t("Staff")}</span></td>
                    <td><span className={member.is_active ? "status-badge status-good" : "status-badge status-neutral"}><span className="badge-dot" />{member.is_active ? t("Active") : t("Deactivated")}</span></td>
                    {canManage && <td className="align-right staff-actions">
                      <button type="button" className="button button-small button-secondary" onClick={() => setAccessMember(member)}><Shield size={14} /> {bi("Permissions", "الصلاحيات")}</button>
                      <button type="button" className="button button-small button-secondary" onClick={() => openEdit(member)}><Pencil size={14} /> {t("Edit")}</button>
                      <button
                        type="button"
                        className={member.is_active ? "button button-small button-quiet-danger" : "button button-small button-secondary"}
                        disabled={member.id === user.id && member.is_active}
                        onClick={() => void toggleActive(member)}
                        aria-label={(member.is_active ? t("Deactivate ") : t("Activate ")) + member.full_name}
                      >
                        {member.is_active ? <><UserRoundX size={14} /> {t("Deactivate")}</> : <><UserRoundCheck size={14} /> {t("Activate")}</>}
                      </button>
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state compact-empty">
            <span className="empty-state-icon"><UserRound size={22} /></span>
            <strong>{t("No team members found")}</strong>
            <span>{t("Try another search or add a team account.")}</span>
          </div>
        )}
        <div className="table-footer"><span>{t("Showing")} <strong>{visibleMembers.length}</strong> {t("of")} <strong>{members.length}</strong> {t("accounts")}</span><span>{t("Passwords are stored as one-way hashes.")}</span></div>
      </section>

      {accessMember && canManage && <MemberAccessDialog member={accessMember} ownAccount={accessMember.id === user.id}
        onClose={() => setAccessMember(null)} onSaved={() => {
          setAccessMember(null);
          setMessage(bi("Permissions saved for ", "تم حفظ صلاحيات ") + accessMember.full_name);
          void refresh();
        }} />}
      {modalOpen && canManage && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setModalOpen(false)}>
          <section className="modal-card staff-modal" role="dialog" aria-modal="true" aria-labelledby="staff-modal-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <p className="eyebrow">{t("STAFF ACCESS")}</p>
                <h2 id="staff-modal-title">{editing ? t("Edit team member") : t("Add team member")}</h2>
                <p>{editing ? t("Update account details, role, or reset its password.") : t("Create a staff account for this pharmacy.")}</p>
              </div>
              <button className="icon-button" type="button" aria-label={t("Close account form")} onClick={() => setModalOpen(false)}><X size={19} /></button>
            </div>
            <form className="medicine-form staff-form" onSubmit={saveMember}>
              <label className="field-span-two">{t("Full name")}<input required minLength={2} value={draft.full_name} onChange={(event) => setDraft({ ...draft, full_name: event.target.value })} /></label>
              <label className="field-span-two">{t("Username")}<input required type="text" value={draft.username} onChange={(event) => setDraft({ ...draft, username: event.target.value })} /></label>
              <label className="field-span-two">{editing ? t("New password") : t("Password")}<span className="staff-password-note"><KeyRound size={13} /> {t("Minimum 8 characters")}</span>
                <input required={!editing} minLength={8} type="password" autoComplete="new-password" value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value })} placeholder={editing ? t("Leave blank to keep the current password") : t("Set an initial password")} />
              </label>
              {editing && <label className="field-span-two">{t("Role")}<select value={draft.role} onChange={(event) => setDraft({ ...draft, role: event.target.value as NewStaffMember["role"] })}><option value="STAFF">{t("Staff")}</option><option value="ADMIN">{t("Admin")}</option></select></label>}
              {error && <p className="form-error field-span-two" role="alert">{error}</p>}
              <div className="modal-actions field-span-two">
                <button className="button button-secondary" type="button" onClick={() => setModalOpen(false)}>{t("Cancel")}</button>
                <button className="button button-primary" type="submit" disabled={saving}>{saving ? t("Saving…") : editing ? t("Save changes") : t("Create account")}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

function StaffSummary({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <article className="inventory-summary-tile"><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}
