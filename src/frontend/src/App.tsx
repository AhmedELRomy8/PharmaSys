import { t } from "./i18n";
import { useEffect, useState, useSyncExternalStore } from "react";
import { bi, prefs, subscribePrefs } from "./preferences";
import { SettingsPage } from "./pages/SettingsPage";
import { PurchasingPage } from "./pages/PurchasingPage";
import { TreasuryPage } from "./pages/TreasuryPage";
import { currentUser, getToken, saveToken, setupStatus } from "./api";
import AppShell, { navigationItems } from "./components/AppShell";
import LoginPage from "./components/LoginPage";
import SetupPage from "./components/SetupPage";
import { DashboardPage } from "./pages/DashboardPage";
import { InventoryPage } from "./pages/InventoryPage";
import { StaffPage } from "./pages/StaffPage";
import { PointOfSalePage } from "./pages/PointOfSalePage";
import { ShiftPage } from "./pages/ShiftPage";
import { ReportsPage } from "./pages/ReportsPage";
import type { PageKey, User } from "./types";

export default function App() {
  useSyncExternalStore(subscribePrefs,()=>prefs);
  const [user, setUser] = useState<User | null>(null);
  const [setupRequired, setSetupRequired] = useState(false);
  const [requestedPage, setPage] = useState<PageKey>("pos");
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

  const signedInId = user?.id;
  useEffect(() => {
    if (!signedInId) return;
    let active = true;
    let requestNumber = 0;
    async function refreshAccess() {
      const turn = ++requestNumber;
      try {
        const account = await currentUser();
        if (active && turn === requestNumber && account.id === signedInId) setUser(account);
      } catch {
        if (active && !getToken()) { setUser(null); setPage("pos"); }
      }
    }
    const timer = window.setInterval(() => { if (!document.hidden) void refreshAccess(); }, 30_000);
    window.addEventListener("focus", refreshAccess);
    window.addEventListener("pharmasys-access-changed", refreshAccess);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshAccess);
      window.removeEventListener("pharmasys-access-changed", refreshAccess);
    };
  }, [signedInId]);

  function handleLogout() {
    saveToken(null);
    setUser(null);
    setPage("pos");
  }

  if (!ready) {
    return (
      <main className="loading-screen" aria-live="polite">
        <span className="brand-mark"><span /></span>
        <p>{t("Opening your pharmacy workspace…")}</p>
      </main>
    );
  }

  if (!user) {
    return <div className="auth-workspace">
      {setupRequired ? <SetupPage onSignedIn={admin => { setSetupRequired(false); setUser(admin); }} /> :
        <LoginPage onSignedIn={signedInUser => { setUser(signedInUser); setPage("pos"); }} />}
    </div>;
  }

  const page = user.permissions.includes(requestedPage) ? requestedPage
    : navigationItems.find(item => user.permissions.includes(item.id))?.id;
  return (
    <AppShell user={user} page={page} onPageChange={setPage} onLogout={handleLogout}>
      {!page && <section className="panel empty-state" role="status">
        <strong>{bi("No screens assigned", "لم تُحدّد شاشات لهذا الحساب")}</strong>
        <span>{bi("Ask your administrator to assign screen access.", "اطلب من المدير تحديد الشاشات المتاحة لك من إدارة الفريق.")}</span>
      </section>}
      {page === "settings" && <SettingsPage admin={user.role === "ADMIN"} />}
      {page === "purchasing" && <PurchasingPage canReturn={user.permissions.includes("purchase_returns")} />}
      {page === "treasury" && <TreasuryPage />}
      {page === "staff" && <StaffPage user={user} />}
      {page === "pos" && <PointOfSalePage user={user} />}
      {page === "inventory" && <InventoryPage canManage={user.permissions.includes("inventory_manage")} />}
      {page === "dashboard" && <DashboardPage canOpenInventory={user.permissions.includes("inventory")} onOpenInventory={() => setPage("inventory")} />}
      {page === "shifts" && <ShiftPage user={user} />}
      {page === "reports" && <ReportsPage permissions={user.permissions} />}
    </AppShell>
  );
}
