import { useEffect, useState } from "react";
import { currentUser, getToken, saveToken } from "./api";
import AppShell, { type PageKey } from "./components/AppShell";
import LoginPage from "./components/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { InventoryPage } from "./pages/InventoryPage";
import { PointOfSalePage } from "./pages/PointOfSalePage";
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
      {page === "pos" ? <PointOfSalePage user={user} />
        : page === "inventory" ? <InventoryPage canManage={user.role === "ADMIN"} />
          : <DashboardPage onOpenInventory={() => setPage("inventory")} />}
    </AppShell>
  );
}
