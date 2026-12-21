import { Clock3, LogIn, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { currentShift, startShift } from "../api";
import { t } from "../i18n";
import { bi } from "../preferences";
import type { User } from "../types";

export function LoginShiftPrompt({ user, onDone }: { user: User; onDone: () => void }) {
  const [state, setState] = useState<"checking" | "ask" | "unavailable" | "starting">("checking");
  const [opening, setOpening] = useState("0.00");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const posting = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    currentShift(controller.signal)
      .then((shift) => {
        if (controller.signal.aborted) return;
        if (shift) onDone();
        else setState("ask");
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setError(t("Could not load shift information."));
        setState("unavailable");
      });
    return () => controller.abort();
  }, [onDone, retry]);

  async function begin(event: FormEvent) {
    event.preventDefault();
    if (state !== "ask" || posting.current) return;
    posting.current = true;
    setState("starting");
    setError("");
    try {
      await startShift(Number(opening));
      onDone();
    } catch (cause) {
      // The shift may already be open on a second terminal or after a lost response.
      if (await currentShift().catch(() => null)) {
        onDone();
        return;
      }
      posting.current = false;
      setError(cause instanceof Error ? cause.message : t("Could not start this shift."));
      setState("ask");
    }
  }

  if (state === "checking")
    return (
      <main className="loading-screen" role="status">
        {t("Loading shift information…")}
      </main>
    );

  const busy = state === "starting";
  const shifts = user.role === "ADMIN" ? t("Shifts") : t("My shift");
  return (
    <main className="login-shift">
      <form className="station-panel" onSubmit={begin} aria-labelledby="start-shift-question">
        <div className="login-shift-user">
          <Clock3 size={20} />
          <bdi>{user.full_name}</bdi>
        </div>
        <h1 id="start-shift-question">{bi("Start your shift now?", "تبدأ وردية دلوقتي؟")}</h1>
        {state !== "unavailable" && (
          <label>
            {t("Opening cash (EGP)")}
            <input
              type="number"
              inputMode="decimal"
              min="0"
              max="9999999999.99"
              step="0.01"
              dir="ltr"
              disabled={busy}
              value={opening}
              placeholder="0.00"
              onFocus={(e) => e.target.select()}
              onChange={(e) => setOpening(e.target.value)}
            />
          </label>
        )}
        <p>
          {bi("Start or end your shift any time from ", "تقدر تبدأ الوردية أو تقفلها من ")}
          <strong>«{shifts}»</strong>.
        </p>
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
        <div className="login-shift-actions">
          {state === "unavailable" ? (
            <button
              type="button"
              className="button button-primary"
              onClick={() => {
                setError("");
                setState("checking");
                setRetry((n) => n + 1);
              }}
            >
              <RefreshCw size={16} />
              {bi("Retry", "إعادة المحاولة")}
            </button>
          ) : (
            <button className="button button-primary" type="submit" disabled={busy}>
              <LogIn size={17} />
              {busy ? bi("Starting…", "جارٍ بدء الوردية…") : bi("Yes, start shift", "أيوه، ابدأ الوردية")}
            </button>
          )}
          <button type="button" className="button button-secondary" disabled={busy} onClick={onDone}>
            {bi("Not now", "مش دلوقتي")}
          </button>
        </div>
      </form>
    </main>
  );
}
