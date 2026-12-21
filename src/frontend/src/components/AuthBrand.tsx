import type { ReactNode } from "react";
import { t } from "../i18n";

export function AuthBrand({ children }: { children: ReactNode }) {
  return (
    <div className="login-brand">
      <div className="brand-lockup">
        <img src="/pharmasys.svg" width="108" height="108" alt="" />
        <div>
          <strong>PharmaSys</strong>
          <span>{t("Hospital pharmacy")}</span>
        </div>
      </div>
      <div className="login-brand-copy">{children}</div>
    </div>
  );
}
