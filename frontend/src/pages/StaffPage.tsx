import { KeyRound, Pencil, Plus, Search, Shield, UserRound, UserRoundCheck, UserRoundX, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createStaff, listStaff, updateStaff } from "../api";
import type { NewStaffMember, StaffMember, User } from "../types";

interface StaffPageProps {
  user: User;
}

const emptyDraft: NewStaffMember = { email: "", full_name: "", password: "", role: "STAFF" };

export function StaffPage({ user }: StaffPageProps) {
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
      setError(loadError instanceof Error ? loadError.message : "Could not load team members.");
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
      [member.full_name, member.email, member.role].some((value) => value.toLowerCase().includes(query)),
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
    setDraft({ email: member.email, full_name: member.full_name, password: "", role: member.role });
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
          email: draft.email,
          full_name: draft.full_name,
          role: draft.role,
          ...(draft.password ? { password: draft.password } : {}),
        };
        await updateStaff(editing.id, changes);
        setMessage("Team member updated.");
      } else {
        await createStaff(draft);
        setMessage("Team member added.");
      }
      setModalOpen(false);
      await refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Could not save this account.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(member: StaffMember) {
    setError("");
    setMessage("");
    try {
      await updateStaff(member.id, { is_active: !member.is_active });
      setMessage(member.is_active ? "Account deactivated." : "Account activated.");
      await refresh();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Could not update this account.");
    }
  }

  const activeCount = members.filter((member) => member.is_active).length;
  const adminCount = members.filter((member) => member.is_active && member.role === "ADMIN").length;

  return (
    <div className="page-stack">
      <div className="page-heading staff-heading">
        <div>
          <p className="eyebrow">ACCESS & RESPONSIBILITY</p>
          <h1>Team members</h1>
          <p className="page-subtitle">Manage who can sign in and which pharmacy tasks they can access.</p>
        </div>
        <button className="button button-primary" type="button" onClick={openCreate}><Plus size={17} /> Add team member</button>
      </div>

      <section className="inventory-summary staff-summary" aria-label="Team account summary">
        <StaffSummary label="Team members" value={String(members.length)} detail="Accounts in this pharmacy" />
        <StaffSummary label="Active accounts" value={String(activeCount)} detail="Can sign in today" />
        <StaffSummary label="Administrators" value={String(adminCount)} detail="Admin access enabled" />
      </section>

      {message && <p className="inline-success" role="status">{message}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}

      <section className="panel staff-panel">
        <div className="staff-toolbar">
          <div>
            <h2>Pharmacy accounts</h2>
            <p>Changes apply the next time a member signs in or makes an API request.</p>
          </div>
          <label className="table-search">
            <Search size={16} />
            <span className="visually-hidden">Search team members</span>
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email, or role" />
          </label>
        </div>

        {loading ? (
          <div className="table-loading" aria-live="polite">Loading team accounts…</div>
        ) : visibleMembers.length ? (
          <div className="table-wrap">
            <table className="data-table staff-table">
              <thead><tr><th>Team member</th><th>Role</th><th>Account status</th><th className="align-right">Actions</th></tr></thead>
              <tbody>
                {visibleMembers.map((member) => (
                  <tr key={member.id}>
                    <td>
                      <div className="staff-member-cell">
                        <span className="staff-avatar"><UserRound size={16} /></span>
                        <span><strong>{member.full_name}{member.id === user.id && <small className="you-label">You</small>}</strong><small>{member.email}</small></span>
                      </div>
                    </td>
                    <td><span className={member.role === "ADMIN" ? "role-pill role-admin" : "role-pill"}><Shield size={13} /> {member.role === "ADMIN" ? "Admin" : "Staff"}</span></td>
                    <td><span className={member.is_active ? "status-badge status-good" : "status-badge status-neutral"}><span className="badge-dot" />{member.is_active ? "Active" : "Deactivated"}</span></td>
                    <td className="align-right staff-actions">
                      <button type="button" className="button button-small button-secondary" onClick={() => openEdit(member)}><Pencil size={14} /> Edit</button>
                      <button
                        type="button"
                        className={member.is_active ? "button button-small button-quiet-danger" : "button button-small button-secondary"}
                        disabled={member.id === user.id && member.is_active}
                        onClick={() => void toggleActive(member)}
                        aria-label={(member.is_active ? "Deactivate " : "Activate ") + member.full_name}
                      >
                        {member.is_active ? <><UserRoundX size={14} /> Deactivate</> : <><UserRoundCheck size={14} /> Activate</>}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state compact-empty">
            <span className="empty-state-icon"><UserRound size={22} /></span>
            <strong>No team members found</strong>
            <span>Try another search or add a team account.</span>
          </div>
        )}
        <div className="table-footer"><span>Showing <strong>{visibleMembers.length}</strong> of <strong>{members.length}</strong> accounts</span><span>Passwords are stored as one-way hashes.</span></div>
      </section>

      {modalOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setModalOpen(false)}>
          <section className="modal-card staff-modal" role="dialog" aria-modal="true" aria-labelledby="staff-modal-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <p className="eyebrow">STAFF ACCESS</p>
                <h2 id="staff-modal-title">{editing ? "Edit team member" : "Add team member"}</h2>
                <p>{editing ? "Update account details, role, or reset its password." : "Create a pharmacy account with a role and a temporary password."}</p>
              </div>
              <button className="icon-button" type="button" aria-label="Close account form" onClick={() => setModalOpen(false)}><X size={19} /></button>
            </div>
            <form className="medicine-form staff-form" onSubmit={saveMember}>
              <label className="field-span-two">Full name<input required minLength={2} value={draft.full_name} onChange={(event) => setDraft({ ...draft, full_name: event.target.value })} /></label>
              <label className="field-span-two">Work email<input required type="email" value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} /></label>
              <label className="field-span-two">{editing ? "New password" : "Temporary password"}<span className="staff-password-note"><KeyRound size={13} /> Minimum 12 characters</span>
                <input required={!editing} minLength={12} type="password" autoComplete="new-password" value={draft.password} onChange={(event) => setDraft({ ...draft, password: event.target.value })} placeholder={editing ? "Leave blank to keep the current password" : "Set an initial password"} />
              </label>
              <label className="field-span-two">Role<select value={draft.role} onChange={(event) => setDraft({ ...draft, role: event.target.value as NewStaffMember["role"] })}><option value="STAFF">Staff</option><option value="ADMIN">Admin</option></select></label>
              {error && <p className="form-error field-span-two" role="alert">{error}</p>}
              <div className="modal-actions field-span-two">
                <button className="button button-secondary" type="button" onClick={() => setModalOpen(false)}>Cancel</button>
                <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Create account"}</button>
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
