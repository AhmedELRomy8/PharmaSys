import { useEffect, useState } from "react";
import { currentUser, getToken, saveToken, setupStatus } from "./api";
import AppShell, { type PageKey } from "./components/AppShell";
import LoginPage from "./components/LoginPage";
import SetupPage from "./components/SetupPage";
import { DashboardPage } from "./pages/DashboardPage";
import { InventoryPage } from "./pages/InventoryPage";
import { StaffPage } from "./pages/StaffPage";
import { PointOfSalePage } from "./pages/PointOfSalePage";
import { ShiftPage } from "./pages/ShiftPage";
import { ReportsPage } from "./pages/ReportsPage";
import type { User } from "./types";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [setupRequired, setSetupRequired] = useState(false);
  const [page, setPage] = useState<PageKey>("pos");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      setupStatus()
        .then((status) => setSetupRequired(status.required))
        .catch(() => setSetupRequired(false))
        .finally(() => setReady(true));
      return;
    }
    currentUser()
      .then(setUser)
      .catch(() => {
        saveToken(null);
        setSetupRequired(false);
      })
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
    if (setupRequired) {
      return <SetupPage onSignedIn={(admin) => { setSetupRequired(false); setUser(admin); }} />;
    }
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
      {page === "staff" && user.role === "ADMIN" && <StaffPage user={user} />}
      {page === "pos" && <PointOfSalePage user={user} />}
      {page === "inventory" && <InventoryPage canManage={user.role === "ADMIN"} />}
      {page === "dashboard" && user.role === "ADMIN" && <DashboardPage onOpenInventory={() => setPage("inventory")} />}
      {page === "shifts" && <ShiftPage user={user} />}
      {page === "reports" && user.role === "ADMIN" && <ReportsPage />}
    </AppShell>
  );
}
