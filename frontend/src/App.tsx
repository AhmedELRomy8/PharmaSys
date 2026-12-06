import { useEffect, useState } from "react";
import { currentUser, getToken, saveToken } from "./api";
import AppShell, { type PageKey } from "./components/AppShell";
import LoginPage from "./components/LoginPage";
import { StaffPage } from "./pages/StaffPage";
import { PointOfSalePage } from "./pages/PointOfSalePage";
import { ShiftPage } from "./pages/ShiftPage";
import { ReportsPage } from "./pages/ReportsPage";
import type { User } from "./types";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [page, setPage] = useState<PageKey>("pos");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      setReady(true);
      return;
    }
    currentUser()
      .then(setUser)
      .catch(() => saveToken(null))
      .finally(() => setReady(true));
  }, []);

  function handleLogout() {
    saveToken(null);
    setUser(null);
    setPage("pos");
  }

  if (!ready) {
    return (
      <main className="loading-screen" aria-live="polite">
        <span className="brand-mark"><span /></span>
        <p>Opening your pharmacy workspace…</p>
      </main>
    );
  }

  if (!user) {
    return (
      <LoginPage
        onSignedIn={(signedInUser) => {
          setUser(signedInUser);
          setPage("pos");
        }}
      />
    );
  }

  return (
    <AppShell user={user} page={page} onPageChange={setPage} onLogout={handleLogout}>
      {page === "staff" ? <StaffPage user={user} />
        : page === "pos" ? <PointOfSalePage user={user} />
          : page === "shifts" ? <ShiftPage user={user} />
            : page === "reports" && user.role === "ADMIN" ? <ReportsPage />
            : <WorkspacePreview page={page} user={user} />}
    </AppShell>
  );
}

function WorkspacePreview({ page, user }: { page: PageKey; user: User }) {
  const title = page === "pos" ? "Point of sale" : page === "inventory" ? "Inventory" : "Overview";
  const description = page === "pos"
    ? "Barcode checkout is being added as the next full-stack slice."
    : "This workspace will appear as its backend and role rules are completed.";
  return (
    <section className="workspace-preview">
      <p className="eyebrow">{user.role === "ADMIN" ? "ADMIN WORKSPACE" : "STAFF WORKSPACE"}</p>
      <h1>{title}</h1>
      <p>{description}</p>
      <div className="preview-progress"><span /> Signed in securely as {user.full_name}</div>
    </section>
  );
}
