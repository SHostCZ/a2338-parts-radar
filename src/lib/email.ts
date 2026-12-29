import nodemailer from "nodemailer";
import type { Listing, SavedFavoriteRecord } from "./types";

const CATEGORY_LABELS: Record<Listing["category"], string> = {
  logic_board: "Základní deska",
  broken_macbook: "Nefunkční / na díly",
  donor_parts: "Díly A2338",
  working_macbook: "Funkční kus",
  other_part: "Ostatní díl",
};

const WARNING_LABELS: Record<string, string> = {
  icloud_lock: "⚠ iCloud lock",
  mdm_lock: "⚠ MDM profil",
  no_touch_id: "Bez Touch ID",
  m1_mismatch: "⚠ M1 (jiná deska)",
  liquid_damage: "⚠ Polité / oxidace",
};

const POSITIVE_LABELS: Record<string, string> = {
  m2_confirmed: "✓ M2 potvrzeno",
  with_touch_id: "✓ Včetně Touch ID",
  tested_working: "✓ Otestovaná",
  unlocked: "✓ Bez iCloudu",
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildNewListingsEmailHtml(
  listings: Listing[],
  appUrl?: string
): string {
  const rows = listings
    .map((item) => {
      const priceText = item.priceCzk
        ? `${item.priceCzk.toLocaleString("cs-CZ")} Kč${item.currency && item.currency !== "CZK" ? ` (${escapeHtml(item.priceRaw)})` : ""}`
        : escapeHtml(item.priceRaw || "Dohodou");

      const badges = [
        `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#eef2ff;color:#1d4ed8;font-size:12px;font-weight:600;margin-right:4px;">${escapeHtml(item.sourceLabel)}</span>`,
        `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#f1f5f9;color:#334155;font-size:12px;margin-right:4px;">${CATEGORY_LABELS[item.category]}</span>`,
        ...item.positives.map(
          (p) =>
            `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#ecfdf5;color:#047857;font-size:12px;font-weight:600;margin-right:4px;">${POSITIVE_LABELS[p] ?? p}</span>`
        ),
        ...item.warnings.map(
          (w) =>
            `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#fef2f2;color:#b91c1c;font-size:12px;font-weight:600;margin-right:4px;">${WARNING_LABELS[w] ?? w}</span>`
        ),
      ].join("");

      const specLine = [
        item.specs.boardCode,
        item.specs.ram ? `RAM ${item.specs.ram}` : null,
        item.specs.ssd ? `SSD ${item.specs.ssd}` : null,
        item.location,
      ]
        .filter(Boolean)
        .join(" · ");

      return `
        <tr>
          <td style="padding:16px 0;border-bottom:1px solid #e2e8f0;">
            <div style="margin-bottom:6px;">${badges}</div>
            <a href="${escapeHtml(item.url)}" style="font-size:16px;font-weight:600;color:#0f172a;text-decoration:none;display:block;margin-bottom:4px;">
              ${escapeHtml(item.title)}
            </a>
            <div style="font-size:15px;font-weight:700;color:#059669;margin-bottom:4px;">${priceText}</div>
            ${specLine ? `<div style="font-size:12px;color:#64748b;margin-bottom:6px;">${escapeHtml(specLine)}</div>` : ""}
            ${item.description ? `<div style="font-size:13px;color:#475569;line-height:1.45;margin-bottom:8px;">${escapeHtml(item.description.slice(0, 220))}</div>` : ""}
            <a href="${escapeHtml(item.url)}" style="display:inline-block;padding:7px 14px;background:#0f172a;color:#ffffff;border-radius:6px;font-size:13px;font-weight:600;text-decoration:none;">
              Otevřít nabídku &rarr;
            </a>
          </td>
        </tr>
      `;
    })
    .join("");

  return `
    <!DOCTYPE html>
    <html lang="cs">
    <body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px;">
        <tr>
          <td style="padding-bottom:16px;border-bottom:2px solid #0f172a;">
            <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;font-weight:600;">A2338 M2 Parts Radar</div>
            <h1 style="margin:4px 0 0;font-size:20px;color:#0f172a;">
              Nalezeno ${listings.length} ${listings.length === 1 ? "nová nabídka" : listings.length < 5 ? "nové nabídky" : "nových nabídek"} pro MacBook Pro 13&quot; M2
            </h1>
          </td>
        </tr>
        ${rows}
        <tr>
          <td style="padding-top:16px;font-size:12px;color:#64748b;">
            ${appUrl ? `<p style="margin:0 0 8px;"><a href="${escapeHtml(appUrl)}" style="color:#2563eb;font-weight:600;">Otevřít celý přehled v aplikaci &rarr;</a></p>` : ""}
            <p style="margin:0;">Automatická kontrola přes GitHub Actions · Deska M2 = 820-02773 (M1 = 820-02020 není kompatibilní).</p>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}

export function buildRemovedFavoritesEmailHtml(
  removed: SavedFavoriteRecord[],
  appUrl?: string
): string {
  const rows = removed
    .map((fav) => {
      const priceText = fav.price_czk
        ? `${fav.price_czk.toLocaleString("cs-CZ")} Kč`
        : fav.price_raw || "Neuvedeno";
      return `
        <tr>
          <td style="padding:14px 0;border-bottom:1px solid #fecaca;">
            <div style="margin-bottom:5px;">
              <span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#dc2626;color:#ffffff;font-size:11px;font-weight:700;margin-right:6px;">PRODÁNO / ZMIZELO</span>
              <span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#f1f5f9;color:#334155;font-size:12px;font-weight:600;">${escapeHtml(fav.source_label)}</span>
            </div>
            <div style="font-size:15px;font-weight:600;color:#0f172a;margin-bottom:4px;">${escapeHtml(fav.title)}</div>
            <div style="font-size:14px;font-weight:700;color:#475569;margin-bottom:6px;">Původní cena: ${escapeHtml(priceText)}</div>
            ${fav.note ? `<div style="font-size:12px;background:#fefce8;border:1px solid #fef08a;padding:6px 10px;border-radius:6px;color:#713f12;margin-bottom:8px;"><strong>Tvá poznámka:</strong> ${escapeHtml(fav.note)}</div>` : ""}
            <a href="${escapeHtml(fav.url)}" style="font-size:12px;color:#2563eb;text-decoration:underline;">Ověřit původní odkaz &rarr;</a>
          </td>
        </tr>
      `;
    })
    .join("");

  return `
    <!DOCTYPE html>
    <html lang="cs">
    <body style="margin:0;padding:24px;background:#fef2f2;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #fecaca;border-radius:12px;padding:24px;">
        <tr>
          <td style="padding-bottom:14px;border-bottom:2px solid #dc2626;">
            <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#b91c1c;font-weight:600;">A2338 M2 Parts Radar · Oblíbené</div>
            <h1 style="margin:4px 0 0;font-size:19px;color:#0f172a;">
              ${removed.length === 1 ? "Oblíbená nabídka zmizela nebo byla prodána" : `${removed.length} oblíbené nabídky zmizely nebo byly prodány`}
            </h1>
          </td>
        </tr>
        ${rows}
        <tr>
          <td style="padding-top:14px;font-size:12px;color:#64748b;">
            ${appUrl ? `<p style="margin:0 0 8px;"><a href="${escapeHtml(appUrl)}" style="color:#2563eb;font-weight:600;">Otevřít aplikaci a podívat se na ostatní nabídky &rarr;</a></p>` : ""}
            <p style="margin:0;">Toto upozornění můžeš kdykoli vypnout v nastavení svého účtu v aplikaci.</p>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}

export interface EmailSendResult {
  sent: boolean;
  provider?: "resend" | "smtp";
  reason?: string;
}

export async function sendEmailTo(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<EmailSendResult> {
  const toEmail = params.to.trim();
  if (!toEmail) {
    return { sent: false, reason: "Chybí cílová e-mailová adresa." };
  }

  // Option 1: Resend API (free 3,000 emails/month)
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    const from =
      process.env.RESEND_FROM?.trim() || "A2338 Radar <onboarding@resend.dev>";
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [toEmail],
        subject: params.subject,
        html: params.html,
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Resend API error (${response.status}): ${body}`);
    }

    return { sent: true, provider: "resend" };
  }

  // Option 2: Gmail / Custom SMTP via Nodemailer
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  if (smtpUser && smtpPass) {
    const smtpHost = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
    const smtpPort = Number(process.env.SMTP_PORT || "465");
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    await transporter.sendMail({
      from: `"A2338 M2 Radar" <${smtpUser}>`,
      to: toEmail,
      subject: params.subject,
      html: params.html,
    });

    return { sent: true, provider: "smtp" };
  }

  return {
    sent: false,
    reason:
      "Není nastavený ani RESEND_API_KEY, ani SMTP_USER + SMTP_PASS. E-mail nebyl odeslán.",
  };
}

export async function sendNewListingsEmail(
  listings: Listing[],
  toEmailOverride?: string
): Promise<EmailSendResult> {
  if (listings.length === 0) {
    return { sent: false, reason: "Žádné nové nabídky k odeslání." };
  }

  const toEmail = (toEmailOverride ?? process.env.NOTIFY_EMAIL_TO ?? "").trim();
  if (!toEmail) {
    return {
      sent: false,
      reason: "Chybí cílový e-mail (ani Supabase uživatel, ani NOTIFY_EMAIL_TO).",
    };
  }

  const subject = `[A2338 M2 Radar] ${listings.length} ${
    listings.length === 1
      ? "nová nabídka"
      : listings.length < 5
        ? "nové nabídky"
        : "nových nabídek"
  }: ${listings[0].title.slice(0, 60)}`;
  const html = buildNewListingsEmailHtml(listings, process.env.APP_URL?.trim());

  return sendEmailTo({ to: toEmail, subject, html });
}

export async function sendRemovedFavoritesEmail(
  removed: SavedFavoriteRecord[],
  toEmail: string
): Promise<EmailSendResult> {
  if (removed.length === 0) {
    return { sent: false, reason: "Žádné zmizelé oblíbené nabídky." };
  }

  const subject = `[A2338 M2 Radar] ${
    removed.length === 1
      ? `Oblíbená nabídka zmizela: ${removed[0].title.slice(0, 50)}`
      : `${removed.length} oblíbené nabídky zmizely`
  }`;
  const html = buildRemovedFavoritesEmailHtml(removed, process.env.APP_URL?.trim());

  return sendEmailTo({ to: toEmail, subject, html });
}
