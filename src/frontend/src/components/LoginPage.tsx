import { t } from "../i18n";
import { useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff, ShieldCheck, Stethoscope } from "lucide-react";
import { login, saveToken } from "../api";
import type { User } from "../types";

interface LoginPageProps {
  onSignedIn: (user: User) => void;
}

export default function LoginPage({ onSignedIn }: LoginPageProps) {
  const isDesktop = window.pharmasys?.isDesktop === true;
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      const result = await login(username.trim(), password);
      saveToken(result.access_token);
      onSignedIn(result.user);
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : t("Unable to sign in."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand">
          <div className="brand-lockup">
            <span className="brand-mark" aria-hidden="true"><span /></span>
            <span>PharmaSys</span>
          </div>
          <div className="login-illustration" aria-hidden="true">
            <div className="illustration-cross"><span /></div>
            <div className="illustration-line line-one" />
            <div className="illustration-line line-two" />
            <div className="illustration-line line-three" />
            <div className="illustration-chip"><Stethoscope size={18} /> {t("Hospital pharmacy")}</div>
          </div>
          <div className="login-brand-copy">
            <p className="eyebrow">{t("Damanhour University Hospital")}</p>
            <h1>{t("Care starts with a smoother counter.")}</h1>
            <p>{t("One clear workspace for safe checkout, trusted stock, and the people who care for patients.")}</p>
          </div>
        </div>

        <div className="login-form-wrap">
          <div className="login-form-heading">
            <div className="login-shield"><ShieldCheck size={19} /></div>
            <p className="eyebrow">{t("Secure team access")}</p>
            <h2 id="login-title">{t("Welcome back")}</h2>
            <p>{t("Sign in to open your pharmacy workspace.")}</p>
          </div>

          <form className="login-form" onSubmit={handleSubmit}>
            <label htmlFor="login-username">{t("Username")}</label>
            <input
              id="login-username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />

            <label htmlFor="login-password">{t("Password")}</label>
            <div className="password-field">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                className="password-toggle"
                type="button"
                aria-label={showPassword ? t("Hide password") : t("Show password")}
                onClick={() => setShowPassword((visible) => !visible)}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>

            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="button button-primary login-submit" type="submit" disabled={busy}>
              <span>{busy ? t("Signing in…") : t("Sign in securely")}</span>
              {!busy && <ArrowRight size={17} />}
            </button>
          </form>

          {!isDesktop && <div className="demo-access">
            <div className="demo-access-title">
              <span className="status-dot" />
              <div>
                <strong>{t("Demo workspace")}</strong>
                <span>{t("Ready with sample medicines")}</span>
              </div>
            </div>
            <button
              type="button"
              className="demo-switch"
              onClick={() => {
                setUsername(username.startsWith("admin") ? "cashier" : "admin");
                setPassword("Pharmacy123!");
                setError("");
              }}
            >
              {username.startsWith("admin") ? t("Use staff demo") : t("Use admin demo")}
            </button>
          </div>}

          <p className="login-footnote">{isDesktop ? t("Sign in with your pharmacy username and password.") : t("Demo credentials are for local development only.")}</p>
        </div>
      </section>
      <footer className="login-footer">
        <span>PharmaSys</span>
        <span>{t("Secure pharmacy operations")}</span>
      </footer>
    </main>
  );
}
