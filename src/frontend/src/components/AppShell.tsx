import { locale } from "../preferences";
import { t } from "../i18n";
import {
  Boxes,
  ChartColumnIncreasing,
  Clock3,
  LayoutDashboard,
  LogOut,
  Menu,
  Pill,
  ShoppingBasket,
  Users,
  Settings, Warehouse, Wallet,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import type { User } from "../types";

export type PageKey = "dashboard" | "pos" | "inventory" | "staff" | "shifts" | "reports" | "purchasing" | "treasury" | "settings";

interface AppShellProps {
  user: User;
  page: PageKey;
  onPageChange: (page: PageKey) => void;
  onLogout: () => void;
  children: ReactNode;
}

const adminNavigation = [
  { id: "dashboard" as const, label: "Overview", icon: LayoutDashboard },
  { id: "pos" as const, label: "Point of sale", icon: ShoppingBasket },
  { id: "inventory" as const, label: "Inventory", icon: Pill },
  { id: "staff" as const, label: "Staff", icon: Users },
  { id: "shifts" as const, label: "Shifts", icon: Clock3 },
  { id: "reports" as const, label: "Sales reports", icon: ChartColumnIncreasing },
  { id: "purchasing" as const, label: "Purchasing", icon: Warehouse },
  { id: "treasury" as const, label: "Treasury", icon: Wallet },
  { id: "settings" as const, label: "Settings", icon: Settings },
];

const staffNavigation = [
  { id: "pos" as const, label: "Point of sale", icon: ShoppingBasket },
  { id: "inventory" as const, label: "Inventory", icon: Pill },
  { id: "shifts" as const, label: "My shift", icon: Clock3 },
  { id: "settings" as const, label: "Settings", icon: Settings },
];

export default function AppShell({ user, page, onPageChange, onLogout, children }: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigation = user.role === "ADMIN" ? adminNavigation : staffNavigation;
  const initials = user.full_name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  const dateText = new Intl.DateTimeFormat(locale(), {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Africa/Cairo",
  }).format(new Date());

  function navigate(nextPage: PageKey) {
    onPageChange(nextPage);
    setMobileOpen(false);
  }

  return (
    <div className="app-frame">
      <aside className={"sidebar" + (mobileOpen ? " sidebar-open" : "")} aria-label={t("Main navigation")}>
        <div className="sidebar-brand">
          <span className="brand-mark" aria-hidden="true"><span /></span>
          <div>
            <strong>PharmaSys</strong>
            <span>{t("Hospital pharmacy")}</span>
          </div>
          <button className="icon-button sidebar-close" aria-label={t("Close navigation")} onClick={() => setMobileOpen(false)}>
            <X size={18} />
          </button>
        </div>

        <div className="pharmacy-switcher">
          <span className="pharmacy-avatar"><Boxes size={17} /></span>
          <span className="pharmacy-name">
            <strong>{t("Damanhour Hospital")}</strong>
            <small>{t("Main pharmacy")}</small>
          </span>
          <span className="switcher-chevron" aria-hidden="true">⌄</span>
        </div>

        <div className="nav-section-label">{t("WORKSPACE")}</div>
        <nav className="primary-navigation">
          {navigation.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                className={"nav-item" + (page === item.id ? " nav-item-active" : "")}
                aria-current={page === item.id ? "page" : undefined}
                onClick={() => navigate(item.id)}
              >
                <Icon size={18} strokeWidth={1.8} />
                <span>{t(item.label)}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="shift-card">
            <div className="shift-card-top">
              <span className="shift-live-dot" />
              <span>{t("Demo counter")}</span>
              <span className="shift-clock">{t("Ready")}</span>
            </div>
            <p>{t("Counter 02")} <span>•</span> {t("Checkout enabled")}</p>
            <button type="button" className="shift-link" onClick={() => navigate("pos")}>{t("Open point of sale")}</button>
          </div>
          <button className="nav-item logout-button" onClick={onLogout}>
            <LogOut size={18} strokeWidth={1.8} />
            <span>{t("Sign out")}</span>
          </button>
          <div className="sidebar-version">PharmaSys <span>•</span> {t("MVP preview")}</div>
        </div>
      </aside>

      {mobileOpen && <button className="mobile-scrim" aria-label={t("Close navigation")} onClick={() => setMobileOpen(false)} />}

      <div className="workspace">
        <header className="topbar">
          <button className="icon-button mobile-menu" aria-label={t("Open navigation")} onClick={() => setMobileOpen(true)}>
            <Menu size={20} />
          </button>
          <div className="breadcrumbs">
            <span>{t("Pharmacy")}</span>
            <span className="breadcrumb-slash">/</span>
            <strong>{t(navigation.find((item) => item.id === page)?.label ?? "Workspace")}</strong>
          </div>
          <div className="topbar-tools">
            <div className="topbar-date">{dateText}</div>
            <div className="user-menu">
              <span className="user-avatar">{initials}</span>
              <span className="user-menu-copy">
                <strong>{user.full_name}</strong>
                <small>{user.role === "ADMIN" ? t("Pharmacy admin") : t("Pharmacy staff")}</small>
              </span>
              <span className="switcher-chevron" aria-hidden="true">⌄</span>
            </div>
          </div>
        </header>

        <main className="page-content">{children}</main>
        <nav className="mobile-bottom-nav" aria-label={t("Mobile navigation")}>
          {navigation.slice(0, 4).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                className={page === item.id ? "mobile-nav-active" : ""}
                aria-current={page === item.id ? "page" : undefined}
                onClick={() => navigate(item.id)}
              >
                <Icon size={19} />
                <span>{t(item.label)}</span>
              </button>
            );
          })}
          <button onClick={onLogout}>
            <LogOut size={19} />
            <span>{t("Sign out")}</span>
          </button>
        </nav>
      </div>
    </div>
  );
}
