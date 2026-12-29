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

function renderListingRow(
  item: {
    title: string;
    url: string;
    sourceLabel: string;
    priceRaw: string;
    priceCzk: number | null;
    currency?: string | null;
    imageUrl?: string | null;
    description?: string;
    location?: string;
    category?: Listing["category"];
    positives?: string[];
    warnings?: string[];
    specs?: Listing["specs"];
    note?: string;
    removedBadge?: boolean;
  }
): string {
  const priceText =
    item.priceCzk !== null
      ? `${item.priceCzk.toLocaleString("cs-CZ")} Kč${
          item.currency && item.currency !== "CZK"
            ? ` (${escapeHtml(item.priceRaw)})`
            : ""
        }`
      : escapeHtml(item.priceRaw || "Dohodou");

  const badges = [
    item.removedBadge
      ? `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#dc2626;color:#ffffff;font-size:11px;font-weight:700;margin-right:4px;">ZMIZELO / PRODÁNO</span>`
      : "",
    `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#eef2ff;color:#1d4ed8;font-size:11px;font-weight:600;margin-right:4px;">${escapeHtml(item.sourceLabel)}</span>`,
    item.category
      ? `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#f1f5f9;color:#334155;font-size:11px;margin-right:4px;">${CATEGORY_LABELS[item.category]}</span>`
      : "",
    ...(item.positives ?? []).map(
      (p) =>
        `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#ecfdf5;color:#047857;font-size:11px;font-weight:600;margin-right:4px;">${POSITIVE_LABELS[p] ?? p}</span>`
    ),
    ...(item.warnings ?? []).map(
      (w) =>
        `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#fef2f2;color:#b91c1c;font-size:11px;font-weight:600;margin-right:4px;">${WARNING_LABELS[w] ?? w}</span>`
    ),
  ]
    .filter(Boolean)
    .join("");

  const specLine = [
    item.specs?.boardCode,
    item.specs?.ram ? `RAM ${item.specs.ram}` : null,
    item.specs?.ssd ? `SSD ${item.specs.ssd}` : null,
    item.location,
  ]
    .filter(Boolean)
    .join(" · ");

  const imgCell = item.imageUrl
    ? `<td width="116" valign="top" style="padding:14px 14px 14px 0;">
         <a href="${escapeHtml(item.url)}">
           <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title)}" width="110" height="84" style="display:block;width:110px;height:84px;object-fit:cover;border-radius:8px;border:1px solid #e2e8f0;background:#f1f5f9;" />
         </a>
       </td>`
    : "";

  return `
    <tr>
      <td style="padding:0;border-bottom:1px solid #e2e8f0;">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            ${imgCell}
            <td valign="top" style="padding:14px 0;">
              <div style="margin-bottom:5px;">${badges}</div>
              <a href="${escapeHtml(item.url)}" style="font-size:15px;font-weight:650;color:#0f172a;text-decoration:none;display:block;margin-bottom:4px;">
                ${escapeHtml(item.title)}
              </a>
              <div style="font-size:15px;font-weight:700;color:${item.removedBadge ? "#64748b" : "#059669"};margin-bottom:4px;">${priceText}</div>
              ${specLine ? `<div style="font-size:12px;color:#64748b;margin-bottom:5px;">${escapeHtml(specLine)}</div>` : ""}
              ${item.description ? `<div style="font-size:13px;color:#475569;line-height:1.45;margin-bottom:8px;">${escapeHtml(item.description.slice(0, 220))}</div>` : ""}
              ${item.note ? `<div style="font-size:12px;background:#fefce8;border:1px solid #fef08a;padding:6px 10px;border-radius:6px;color:#713f12;margin-bottom:8px;"><strong>Poznámka:</strong> ${escapeHtml(item.note)}</div>` : ""}
              <a href="${escapeHtml(item.url)}" style="display:inline-block;padding:6px 13px;background:#0f172a;color:#ffffff;border-radius:6px;font-size:12px;font-weight:600;text-decoration:none;">
                Otevřít na ${escapeHtml(item.sourceLabel)} &rarr;
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  `;
}

function wrapEmailLayout(params: {
  eyebrow: string;
  heading: string;
  accentColor: string;
  intro?: string;
  rowsHtml: string;
  appUrl?: string;
}): string {
  const resolvedAppUrl =
    params.appUrl?.trim() || "https://a2338-parts-radar.vercel.app";
  return `
    <!DOCTYPE html>
    <html lang="cs">
    <body style="margin:0;padding:20px;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:660px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:22px;">
        <tr>
          <td style="padding-bottom:14px;border-bottom:2px solid ${params.accentColor};">
            <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;font-weight:700;">${escapeHtml(params.eyebrow)}</div>
            <h1 style="margin:4px 0 0;font-size:20px;color:#0f172a;line-height:1.3;">${params.heading}</h1>
            ${params.intro ? `<p style="margin:8px 0 0;font-size:13px;color:#475569;line-height:1.5;">${params.intro}</p>` : ""}
          </td>
        </tr>
        ${params.rowsHtml}
        <tr>
          <td style="padding-top:16px;font-size:12px;color:#64748b;">
            <p style="margin:0 0 8px;">
              <a href="${escapeHtml(resolvedAppUrl)}" style="display:inline-block;padding:8px 14px;background:#1d4ed8;color:#ffffff;border-radius:6px;font-size:13px;font-weight:600;text-decoration:none;">
                Otevřít hlídací web A2338 Radar &rarr;
              </a>
            </p>
            <p style="margin:0;">A2338 M2 Parts Radar · Základní deska M2 = 820-02773 (M1 = 820-02020 není kompatibilní).</p>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}

// 1. Welcome email when an email address is added to monitoring
export function buildWelcomeEmailHtml(email: string, appUrl?: string): string {
  const rowsHtml = `
    <tr>
      <td style="padding:16px 0;font-size:14px;color:#334155;line-height:1.6;">
        <p style="margin:0 0 10px;">Tvůj e-mail <strong>${escapeHtml(email)}</strong> byl úspěšně přidán do automatického hlídání dílů a nefunkčních MacBooků Pro 13&quot; M2 (<strong>A2338 / 820-02773</strong>).</p>
        <p style="margin:0 0 8px;"><strong>Co ti teď bude chodit:</strong></p>
        <ul style="margin:0;padding-left:20px;">
          <li><strong>Nové nabídky</strong> – hned jak se objeví nová nabídka (s fotkou, cenou, popisem a odkazem).</li>
          <li><strong>Zmizelé nabídky</strong> – upozornění, když nějaká nabídka zmizí nebo se prodá.</li>
          <li><strong>Oblíbené nabídky</strong> – potvrzení při přidání do oblíbených + celý jejich seznam.</li>
          <li><strong>Denní přehled (1× za den)</strong> – v jednom e-mailu všechny tvé oblíbené a v druhém e-mailu všechny aktuálně aktivní nabídky.</li>
        </ul>
      </td>
    </tr>
  `;

  return wrapEmailLayout({
    eyebrow: "A2338 M2 Parts Radar · Aktivace hlídání",
    heading: "Hlídání nabídek pro MacBook Pro 13&quot; M2 je zapnuté!",
    accentColor: "#059669",
    rowsHtml,
    appUrl,
  });
}

// 2. New listings email
export function buildNewListingsEmailHtml(
  listings: Listing[],
  appUrl?: string
): string {
  const rowsHtml = listings.map((item) => renderListingRow(item)).join("");
  return wrapEmailLayout({
    eyebrow: "A2338 M2 Parts Radar · Nové nabídky",
    heading: `Nalezeno ${listings.length} ${
      listings.length === 1
        ? "nová nabídka"
        : listings.length < 5
          ? "nové nabídky"
          : "nových nabídek"
    }`,
    accentColor: "#1d4ed8",
    intro: "Právě se objevily nové nabídky pro MacBook Pro 13&quot; M2 A2338:",
    rowsHtml,
    appUrl,
  });
}

// 3. Removed / disappeared listings email (works for both general listings and saved favorites)
export function buildRemovedListingsEmailHtml(
  removed: Array<{
    title: string;
    url: string;
    sourceLabel: string;
    priceRaw: string;
    priceCzk: number | null;
    imageUrl?: string | null;
    description?: string;
    note?: string;
  }>,
  isFavoritesOnly = false,
  appUrl?: string
): string {
  const rowsHtml = removed
    .map((item) =>
      renderListingRow({
        ...item,
        removedBadge: true,
      })
    )
    .join("");

  return wrapEmailLayout({
    eyebrow: isFavoritesOnly
      ? "A2338 M2 Parts Radar · Zmizelé oblíbené"
      : "A2338 M2 Parts Radar · Zmizelé nabídky",
    heading:
      removed.length === 1
        ? `${isFavoritesOnly ? "Oblíbená nabídka" : "Nabídka"} zmizela nebo byla prodána`
        : `${removed.length} ${isFavoritesOnly ? "oblíbené nabídky" : "nabídek"} zmizelo nebo bylo prodáno`,
    accentColor: "#dc2626",
    intro: "Tyto nabídky už nejsou v aktivním výpisu na zdrojovém webu:",
    rowsHtml,
    appUrl,
  });
}

export function buildRemovedFavoritesEmailHtml(
  removed: SavedFavoriteRecord[],
  appUrl?: string
): string {
  return buildRemovedListingsEmailHtml(
    removed.map((f) => ({
      title: f.title,
      url: f.url,
      sourceLabel: f.source_label,
      priceRaw: f.price_raw,
      priceCzk: f.price_czk,
      imageUrl: f.image_url,
      note: f.note,
    })),
    true,
    appUrl
  );
}

// 4. Added to favorites email (confirms added item + full list of all favorites)
export function buildFavoriteAddedEmailHtml(
  addedItem: {
    title: string;
    url: string;
    sourceLabel: string;
    priceRaw: string;
    priceCzk: number | null;
    imageUrl?: string | null;
    description?: string;
  },
  allFavorites: Array<{
    title: string;
    url: string;
    sourceLabel: string;
    priceRaw: string;
    priceCzk: number | null;
    imageUrl?: string | null;
    description?: string;
    note?: string;
  }>,
  appUrl?: string
): string {
  const addedRow = renderListingRow(addedItem);
  const allRows = allFavorites.map((item) => renderListingRow(item)).join("");

  const rowsHtml = `
    <tr>
      <td style="padding:12px 0 4px;font-size:12px;font-weight:700;text-transform:uppercase;color:#e11d48;letter-spacing:0.05em;">
        Právě přidáno do oblíbených
      </td>
    </tr>
    ${addedRow}
    <tr>
      <td style="padding:18px 0 4px;font-size:12px;font-weight:700;text-transform:uppercase;color:#334155;letter-spacing:0.05em;">
        Celý tvůj seznam oblíbených (${allFavorites.length})
      </td>
    </tr>
    ${allRows}
  `;

  return wrapEmailLayout({
    eyebrow: "A2338 M2 Parts Radar · Oblíbené",
    heading: `Přidáno do oblíbených: ${escapeHtml(addedItem.title.slice(0, 70))}`,
    accentColor: "#e11d48",
    rowsHtml,
    appUrl,
  });
}

// 5A. Daily digest #1: All favorite listings
export function buildDailyFavoritesDigestHtml(
  favorites: Array<{
    title: string;
    url: string;
    sourceLabel: string;
    priceRaw: string;
    priceCzk: number | null;
    imageUrl?: string | null;
    description?: string;
    note?: string;
    isActive?: boolean;
  }>,
  appUrl?: string
): string {
  const rowsHtml =
    favorites.length > 0
      ? favorites
          .map((item) =>
            renderListingRow({
              ...item,
              removedBadge: item.isActive === false,
            })
          )
          .join("")
      : `<tr><td style="padding:18px 0;font-size:14px;color:#64748b;">Zatím nemáš uložené žádné oblíbené nabídky. Klikni na srdíčko u libovolné nabídky v aplikaci a zobrazí se tady.</td></tr>`;

  return wrapEmailLayout({
    eyebrow: "A2338 M2 Parts Radar · Denní přehled (1/2)",
    heading: `Tvoje oblíbené nabídky (${favorites.length})`,
    accentColor: "#e11d48",
    intro: "Denní souhrn všech tvých uložených oblíbených nabídek:",
    rowsHtml,
    appUrl,
  });
}

// 5B. Daily digest #2: All active listings
export function buildDailyActiveDigestHtml(
  listings: Listing[],
  appUrl?: string
): string {
  const rowsHtml =
    listings.length > 0
      ? listings.map((item) => renderListingRow(item)).join("")
      : `<tr><td style="padding:18px 0;font-size:14px;color:#64748b;">Momentálně nejsou nalezené žádné aktivní nabídky.</td></tr>`;

  return wrapEmailLayout({
    eyebrow: "A2338 M2 Parts Radar · Denní přehled (2/2)",
    heading: `Všechny aktivní nabídky A2338 M2 (${listings.length})`,
    accentColor: "#0f172a",
    intro: "Kompletní denní přehled všech aktuálně aktivních nabídek napříč bazary a e-shopy:",
    rowsHtml,
    appUrl,
  });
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

  // Option 1: Gmail / Custom SMTP via Nodemailer (preferred – sends to ANY recipient email for free!)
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

  // Option 2: Resend API fallback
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

  return {
    sent: false,
    reason:
      "Není nastavený ani SMTP_USER + SMTP_PASS (Gmail), ani RESEND_API_KEY.",
  };
}

export async function sendWelcomeEmail(toEmail: string): Promise<EmailSendResult> {
  return sendEmailTo({
    to: toEmail,
    subject: "[A2338 M2 Radar] Hlídání nabídek je aktivní!",
    html: buildWelcomeEmailHtml(toEmail, process.env.APP_URL?.trim()),
  });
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
    return { sent: false, reason: "Chybí cílový e-mail." };
  }

  const subject = `[A2338 M2 Radar] ${listings.length} ${
    listings.length === 1
      ? "nová nabídka"
      : listings.length < 5
        ? "nové nabídky"
        : "nových nabídek"
  }: ${listings[0].title.slice(0, 55)}`;

  return sendEmailTo({
    to: toEmail,
    subject,
    html: buildNewListingsEmailHtml(listings, process.env.APP_URL?.trim()),
  });
}

export async function sendRemovedListingsEmail(
  removed: Listing[],
  toEmail: string
): Promise<EmailSendResult> {
  if (removed.length === 0) {
    return { sent: false, reason: "Žádné zmizelé nabídky." };
  }

  const subject = `[A2338 M2 Radar] ${
    removed.length === 1
      ? `Nabídka zmizela: ${removed[0].title.slice(0, 50)}`
      : `${removed.length} nabídek zmizelo`
  }`;

  return sendEmailTo({
    to: toEmail,
    subject,
    html: buildRemovedListingsEmailHtml(removed, false, process.env.APP_URL?.trim()),
  });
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

  return sendEmailTo({
    to: toEmail,
    subject,
    html: buildRemovedFavoritesEmailHtml(removed, process.env.APP_URL?.trim()),
  });
}
