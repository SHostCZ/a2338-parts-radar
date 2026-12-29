"use client";

import { useEffect, useState } from "react";
import { Check, Download, Mail, Upload, X } from "lucide-react";
import type { SubscriberSettings } from "@/lib/types";

interface EmailSettingsModalProps {
  initialEmail?: string;
  onClose: () => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onActiveEmailChanged: (email: string) => void;
}

const LOCAL_EMAIL_KEY = "a2338_radar_active_email_v1";

export default function EmailSettingsModal({
  initialEmail,
  onClose,
  onExportJson,
  onImportJson,
  onActiveEmailChanged,
}: EmailSettingsModalProps) {
  const [knownEmails, setKnownEmails] = useState<string[]>([]);
  const [emailInput, setEmailInput] = useState(initialEmail ?? "");
  const [loadedEmail, setLoadedEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Per-email settings
  const [onlyBrokenAndBoards, setOnlyBrokenAndBoards] = useState(false);
  const [notifyNew, setNotifyNew] = useState(true);
  const [notifyRemoved, setNotifyRemoved] = useState(true);
  const [notifyDaily, setNotifyDaily] = useState(true);
  const [includeM1, setIncludeM1] = useState(false);
  const [maxPrice, setMaxPrice] = useState("");

  const loadForEmail = async (targetEmail: string) => {
    const clean = targetEmail.trim().toLowerCase();
    if (!clean || !clean.includes("@")) {
      setErrorMsg("Zadej platný e-mail.");
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(
        `/api/subscribers?email=${encodeURIComponent(clean)}`,
        { cache: "no-store" }
      );
      const data = (await res.json()) as {
        exists: boolean;
        subscriber: SubscriberSettings;
      };
      const sub = data.subscriber;
      setLoadedEmail(sub.email);
      setEmailInput(sub.email);
      setOnlyBrokenAndBoards(Boolean(sub.onlyBrokenAndBoards));
      setNotifyNew(sub.notifyNew);
      setNotifyRemoved(sub.notifyRemoved);
      setNotifyDaily(sub.notifyDaily);
      setIncludeM1(Boolean(sub.includeM1));
      setMaxPrice(sub.maxPriceCzk ? String(sub.maxPriceCzk) : "");
      onActiveEmailChanged(sub.email);
      try {
        localStorage.setItem(LOCAL_EMAIL_KEY, sub.email);
      } catch {}
    } catch {
      setErrorMsg("Nepodařilo se načíst nastavení pro tento e-mail.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    void fetch("/api/subscribers", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { emails?: string[] }) => {
        if (!active) return;
        const list = d.emails ?? [];
        setKnownEmails(list);
        const saved =
          initialEmail ||
          (typeof window !== "undefined"
            ? localStorage.getItem(LOCAL_EMAIL_KEY)
            : null) ||
          list[0];
        if (saved) {
          void loadForEmail(saved);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = emailInput.trim().toLowerCase();
    if (!clean || !clean.includes("@")) {
      setErrorMsg("Zadej platný e-mail.");
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);

    const parsedMax = maxPrice.trim() ? Number(maxPrice.trim()) : null;

    try {
      const res = await fetch("/api/subscribers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: clean,
          onlyBrokenAndBoards,
          notifyNew,
          notifyRemoved,
          notifyDaily,
          includeM1,
          maxPriceCzk:
            parsedMax && Number.isFinite(parsedMax) && parsedMax > 0
              ? Math.round(parsedMax)
              : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      setLoadedEmail(clean);
      onActiveEmailChanged(clean);
      if (!knownEmails.includes(clean)) {
        setKnownEmails((prev) => [...prev, clean]);
      }
      setStatusMsg(
        data.syncedToCloud
          ? `Nastavení pro ${clean} bylo uloženo a synchronizováno!`
          : data.message ||
              `Nastavení pro ${clean} bylo uloženo.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Chyba při ukládání nastavení."
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <h2 id="modal-settings-title">Nastavení e-mailového hlídače</h2>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            aria-label="Zavřít"
          >
            <X size={16} />
          </button>
        </div>

        <p style={{ marginTop: 0, fontSize: "0.85rem", color: "var(--ink-secondary)" }}>
          Zadej nebo vyber svůj e-mail a uprav si, jaké nabídky ti mají chodit.
        </p>

        {knownEmails.length > 0 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
            {knownEmails.map((em) => (
              <button
                key={em}
                type="button"
                className={`toggle-chip ${loadedEmail === em ? "checked" : ""}`}
                onClick={() => void loadForEmail(em)}
              >
                <Mail size={13} />
                {em}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleSave}>
          <div className="form-field">
            <label htmlFor="settings-email-input">Tvůj e-mail</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                id="settings-email-input"
                type="email"
                required
                className="text-input"
                placeholder="tvuj@email.cz"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
              />
              <button
                type="button"
                className="btn"
                disabled={loading}
                onClick={() => void loadForEmail(emailInput)}
              >
                {loading ? "Načítám..." : "Načíst"}
              </button>
            </div>
          </div>

          <div className="pref-list" style={{ marginTop: 12 }}>
            <label className="pref-row">
              <input
                type="checkbox"
                checked={onlyBrokenAndBoards}
                onChange={(e) => setOnlyBrokenAndBoards(e.target.checked)}
              />
              <span>
                <strong>Jen poškozené kusy a základní desky</strong>
                <small>
                  Posílá pouze nefunkční/poškozené MacBooky na díly a samostatné desky (skryje funkční kusy).
                </small>
              </span>
            </label>

            <label className="pref-row">
              <input
                type="checkbox"
                checked={notifyNew}
                onChange={(e) => setNotifyNew(e.target.checked)}
              />
              <span>
                <strong>Okamžitý e-mail při nové nabídce</strong>
                <small>Hned po nálezu pošle fotku, cenu, popis a odkaz.</small>
              </span>
            </label>

            <label className="pref-row">
              <input
                type="checkbox"
                checked={notifyRemoved}
                onChange={(e) => setNotifyRemoved(e.target.checked)}
              />
              <span>
                <strong>Upozornění, když nabídka zmizí</strong>
                <small>Dá ti vědět, která nabídka byla prodána nebo smazána.</small>
              </span>
            </label>

            <label className="pref-row">
              <input
                type="checkbox"
                checked={notifyDaily}
                onChange={(e) => setNotifyDaily(e.target.checked)}
              />
              <span>
                <strong>Denní přehled 1× za den (ráno v 8:00)</strong>
                <small>Pošle 2 e-maily: tvoje oblíbené a všechny aktivní nabídky.</small>
              </span>
            </label>

            <label className="pref-row">
              <input
                type="checkbox"
                checked={includeM1}
                onChange={(e) => setIncludeM1(e.target.checked)}
              />
              <span>
                <strong>Zahrnout i starší M1 (A2338)</strong>
                <small>Výchozí je vypnuto – základní deska M1 (820-02020) nepasuje do M2.</small>
              </span>
            </label>
          </div>

          <div className="form-field" style={{ marginTop: 12 }}>
            <label htmlFor="settings-max-price">Maximální cena v e-mailech (Kč, volitelné)</label>
            <input
              id="settings-max-price"
              type="number"
              min={0}
              step={500}
              className="text-input"
              placeholder="Bez limitu (např. 12000)"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
            />
          </div>

          {errorMsg && <div className="form-alert err">{errorMsg}</div>}
          {statusMsg && <div className="form-alert ok">{statusMsg}</div>}

          <div className="modal-actions-row">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Check size={15} />
              {saving ? "Ukládám..." : "Uložit nastavení pro tento e-mail"}
            </button>
          </div>
        </form>

        <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid var(--border-subtle)" }}>
          <strong style={{ fontSize: "0.84rem" }}>Lokální záloha oblíbených (JSON)</strong>
          <div className="backup-row">
            <button type="button" className="btn" onClick={onExportJson}>
              <Download size={14} />
              Exportovat JSON
            </button>
            <label className="btn" style={{ cursor: "pointer" }}>
              <Upload size={14} />
              Importovat JSON
              <input
                type="file"
                accept="application/json"
                style={{ display: "none" }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportJson(file);
                }}
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
}
