"use client";

import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import { Check, LogOut, Mail, ShieldCheck, X } from "lucide-react";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { UserPreferences } from "@/lib/types";

interface AuthModalProps {
  user: User | null;
  preferences: UserPreferences | null;
  onClose: () => void;
  onPreferencesSaved: (prefs: UserPreferences) => void;
  onSignedOut: () => void;
}

export default function AuthModal({
  user,
  preferences,
  onClose,
  onPreferencesSaved,
  onSignedOut,
}: AuthModalProps) {
  const configured = isSupabaseConfigured();
  const [mode, setMode] = useState<"login" | "signup" | "magic">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // User alert preferences state (when signed in)
  const [notifyNew, setNotifyNew] = useState(preferences?.notify_new_listings ?? true);
  const [notifyRemoved, setNotifyRemoved] = useState(
    preferences?.notify_removed_favorites ?? true
  );
  const [notifyIncludeM1, setNotifyIncludeM1] = useState(
    preferences?.notify_include_m1 ?? false
  );
  const [maxPrice, setMaxPrice] = useState(
    preferences?.notify_max_price_czk ? String(preferences.notify_max_price_czk) : ""
  );

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    setBusy(true);
    setError(null);
    setMessage(null);

    try {
      if (mode === "magic") {
        const { error: otpErr } = await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: {
            emailRedirectTo:
              typeof window !== "undefined" ? window.location.origin : undefined,
          },
        });
        if (otpErr) throw otpErr;
        setMessage(
          "Odkaz pro přihlášení byl odeslán na tvůj e-mail. Klikni na něj a jsi přihlášený."
        );
      } else if (mode === "signup") {
        const { error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (signUpErr) throw signUpErr;
        setMessage(
          "Účet byl vytvořen! Pokud Supabase vyžaduje potvrzení e-mailu, zkontroluj schránku."
        );
      } else {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInErr) throw signInErr;
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Chyba při přihlašování.");
    } finally {
      setBusy(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !user) return;

    setBusy(true);
    setError(null);
    setMessage(null);

    const parsedMax = maxPrice.trim() ? Number(maxPrice.trim()) : null;
    const payload: UserPreferences = {
      user_id: user.id,
      email: user.email ?? preferences?.email ?? "",
      notify_new_listings: notifyNew,
      notify_removed_favorites: notifyRemoved,
      notify_include_m1: notifyIncludeM1,
      notify_max_price_czk:
        parsedMax && Number.isFinite(parsedMax) && parsedMax > 0
          ? Math.round(parsedMax)
          : null,
    };

    try {
      const { error: upsertErr } = await supabase
        .from("radar_preferences")
        .upsert(payload, { onConflict: "user_id" });
      if (upsertErr) throw upsertErr;
      onPreferencesSaved(payload);
      setMessage("Nastavení e-mailového hlídače bylo uloženo do Supabase.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nepodařilo se uložit nastavení.");
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    await supabase.auth.signOut();
    onSignedOut();
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <h2 id="auth-modal-title">
            {user ? "Můj účet & hlídač nabídek" : "Přihlášení přes Supabase"}
          </h2>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            aria-label="Zavřít"
          >
            <X size={16} />
          </button>
        </div>

        {!configured ? (
          <div>
            <p style={{ marginTop: 0, fontSize: "0.86rem", color: "var(--ink-secondary)" }}>
              Supabase zatím není v projektu připojený. Po přidání 2 proměnných na Vercelu se odemkne přihlášení, cloudová synchronizace oblíbených nabídek i hlídání zmizelých inzerátů.
            </p>
            <div className="guide-step">
              <strong>1. Vytvoř bezplatný projekt na supabase.com</strong>
              V SQL Editoru spusť soubor <span className="code-chip">supabase/schema.sql</span> z repozitáře.
            </div>
            <div className="guide-step">
              <strong>2. Přidej proměnné do Vercelu (Settings → Environment Variables)</strong>
              <span className="code-chip">NEXT_PUBLIC_SUPABASE_URL</span> a{" "}
              <span className="code-chip">NEXT_PUBLIC_SUPABASE_ANON_KEY</span> (pak udělej Redeploy).
            </div>
            <div className="guide-step">
              <strong>3. Přidej klíče do GitHub Secrets (pro e-maily)</strong>
              <span className="code-chip">SUPABASE_URL</span>,{" "}
              <span className="code-chip">SUPABASE_SERVICE_ROLE_KEY</span> a SMTP/Resend klíč.
            </div>
          </div>
        ) : user ? (
          <form onSubmit={handleSavePreferences}>
            <div className="account-badge">
              <ShieldCheck size={17} color="#059669" />
              <div>
                <div style={{ fontWeight: 650, fontSize: "0.9rem" }}>{user.email}</div>
                <div style={{ fontSize: "0.78rem", color: "var(--ink-muted)" }}>
                  Oblíbené nabídky a poznámky se ukládají do cloudu (PC i mobil)
                </div>
              </div>
            </div>

            <div className="pref-list">
              <label className="pref-row">
                <input
                  type="checkbox"
                  checked={notifyNew}
                  onChange={(e) => setNotifyNew(e.target.checked)}
                />
                <span>
                  <strong>E-mail při nové nabídce</strong>
                  <small>Pošle přehled nově objevených M2 desek a nefunkčních kusů A2338.</small>
                </span>
              </label>

              <label className="pref-row">
                <input
                  type="checkbox"
                  checked={notifyRemoved}
                  onChange={(e) => setNotifyRemoved(e.target.checked)}
                />
                <span>
                  <strong>E-mail, když oblíbená nabídka zmizí</strong>
                  <small>Upozorní tě, jakmile tvůj uložený inzerát zmizí nebo se prodá.</small>
                </span>
              </label>

              <label className="pref-row">
                <input
                  type="checkbox"
                  checked={notifyIncludeM1}
                  onChange={(e) => setNotifyIncludeM1(e.target.checked)}
                />
                <span>
                  <strong>Zahrnout v e-mailech i verzi M1 (A2338)</strong>
                  <small>Výchozí je vypnuto – deska M1 (820-02020) nepasuje do M2.</small>
                </span>
              </label>
            </div>

            <div className="form-field" style={{ marginTop: 12 }}>
              <label htmlFor="pref-max-price">Maximální cena pro e-maily (Kč, volitelné)</label>
              <input
                id="pref-max-price"
                type="number"
                min={0}
                step={500}
                className="text-input"
                placeholder="Bez limitu (např. 15000)"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
              />
            </div>

            {error && <div className="form-alert err">{error}</div>}
            {message && <div className="form-alert ok">{message}</div>}

            <div className="modal-actions-row">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                <Check size={15} />
                {busy ? "Ukládám..." : "Uložit nastavení hlídače"}
              </button>
              <button type="button" className="btn" onClick={() => void handleSignOut()}>
                <LogOut size={15} />
                Odhlásit se
              </button>
            </div>
          </form>
        ) : (
          <div>
            <p style={{ marginTop: 0, fontSize: "0.85rem", color: "var(--ink-secondary)" }}>
              Po přihlášení se ti na tento e-mail budou posílat nové nabídky i upozornění, když oblíbená nabídka zmizí, a oblíbené se uloží do cloudu.
            </p>

            <div className="auth-mode-tabs">
              <button
                type="button"
                className={`tab-btn ${mode === "login" ? "active" : ""}`}
                onClick={() => {
                  setMode("login");
                  setError(null);
                  setMessage(null);
                }}
              >
                Přihlásit se
              </button>
              <button
                type="button"
                className={`tab-btn ${mode === "signup" ? "active" : ""}`}
                onClick={() => {
                  setMode("signup");
                  setError(null);
                  setMessage(null);
                }}
              >
                Registrace
              </button>
              <button
                type="button"
                className={`tab-btn ${mode === "magic" ? "active" : ""}`}
                onClick={() => {
                  setMode("magic");
                  setError(null);
                  setMessage(null);
                }}
              >
                <Mail size={14} />
                Magic Link
              </button>
            </div>

            <form onSubmit={handleAuthSubmit}>
              <div className="form-field">
                <label htmlFor="auth-email">E-mail (sem budou chodit nabídky)</label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  className="text-input"
                  placeholder="tvuj@email.cz"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              {mode !== "magic" && (
                <div className="form-field">
                  <label htmlFor="auth-password">Heslo</label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    className="text-input"
                    placeholder="Minimálně 6 znaků"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              )}

              {error && <div className="form-alert err">{error}</div>}
              {message && <div className="form-alert ok">{message}</div>}

              <div className="modal-actions-row">
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  {busy
                    ? "Pracuji..."
                    : mode === "magic"
                      ? "Poslat přihlašovací odkaz"
                      : mode === "signup"
                        ? "Vytvořit účet"
                        : "Přihlásit se"}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
