import { t } from "../i18n";
import { useState, type FormEvent } from "react";
import { ArrowRight, ShieldCheck, Stethoscope } from "lucide-react";
import { createInitialAdmin, saveToken } from "../api";
import type { User } from "../types";

interface SetupPageProps {
  onSignedIn: (user: User) => void;
}

export default function SetupPage({ onSignedIn }: SetupPageProps) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password !== confirmation) {
      setError(t("The passwords do not match."));
      return;
    }

    setBusy(true);
    try {
      const result = await createInitialAdmin(email.trim(), fullName.trim(), password);
      saveToken(result.access_token);
      onSignedIn(result.user);
    } catch (setupError) {
      setError(setupError instanceof Error ? setupError.message : t("Could not finish first-time setup."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="setup-title">
        <div className="login-brand">
          <div className="brand-lockup"><span className="brand-mark" aria-hidden="true"><span /></span><span>PharmaSys</span></div>
          <div className="login-illustration" aria-hidden="true">
            <div className="illustration-cross"><span /></div>
            <div className="illustration-line line-one" />
            <div className="illustration-line line-two" />
            <div className="illustration-line line-three" />
            <div className="illustration-chip"><Stethoscope size={18} /> {t("Hospital pharmacy")}</div>
          </div>
          <div className="login-brand-copy">
            <p className="eyebrow">{t("FIRST-TIME SETUP")}</p>
            <h1>{t("Set up your pharmacy workspace.")}</h1>
            <p>{t("Use this account to sign in and manage your pharmacy on this computer.")}</p>
          </div>
        </div>

        <div className="login-form-wrap">
          <div className="login-form-heading">
            <div className="login-shield"><ShieldCheck size={19} /></div>
            <p className="eyebrow">{t("LOCAL ADMINISTRATOR")}</p>
            <h2 id="setup-title">{t("Create admin account")}</h2>
            <p>{t("This step is available only before the first account is created.")}</p>
          </div>

          <form className="login-form setup-form" onSubmit={handleSubmit}>
            <label htmlFor="setup-name">{t("Full name")}</label>
            <input id="setup-name" autoComplete="name" required minLength={2} value={fullName} onChange={(event) => setFullName(event.target.value)} />

            <label htmlFor="setup-email">{t("Work email")}</label>
            <input id="setup-email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />

            <label htmlFor="setup-password">{t("Password (at least 12 characters)")}</label>
            <input id="setup-password" type="password" autoComplete="new-password" required minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} />

            <label htmlFor="setup-confirmation">{t("Confirm password")}</label>
            <input id="setup-confirmation" type="password" autoComplete="new-password" required minLength={12} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} aria-describedby={error ? "setup-error" : undefined} />

            {error && <p id="setup-error" className="form-error" role="alert">{error}</p>}
            <button className="button button-primary login-submit" type="submit" disabled={busy}>
              <span>{busy ? t("Creating secure workspace…") : t("Create admin account")}</span>
              {!busy && <ArrowRight size={17} />}
            </button>
          </form>
        </div>
      </section>
      <footer className="login-footer"><span>PharmaSys</span><span>{t("Your data stays on this computer")}</span></footer>
    </main>
  );
}
