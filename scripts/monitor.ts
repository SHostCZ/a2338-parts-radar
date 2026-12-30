import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  buildDailyActiveDigestHtml,
  buildDailyFavoritesDigestHtml,
  sendEmailTo,
  sendNewListingsEmail,
  sendRemovedFavoritesEmail,
  sendRemovedListingsEmail,
  sendWelcomeEmail,
} from "../src/lib/email";
import { runAllScrapers } from "../src/lib/scrapers";
import { DEFAULT_HEADERS } from "../src/lib/scrapers/http";
import type {
  Listing,
  SavedFavoriteRecord,
  ScanSnapshot,
  UserPreferences,
} from "../src/lib/types";
import { runBrowserScrapers } from "./browser-scrapers";

const SNAPSHOT_PATH = path.join(process.cwd(), "data", "listings.json");
const SUBSCRIBERS_PATH = path.join(process.cwd(), "data", "subscribers.json");
const FAVORITES_PATH = path.join(process.cwd(), "data", "favorites.json");

interface StoredFavoriteItem {
  id: string;
  source: string;
  sourceLabel: string;
  title: string;
  url: string;
  priceRaw: string;
  priceCzk: number | null;
  imageUrl?: string | null;
  description?: string;
  note?: string;
  isActive: boolean;
  addedAt: string;
  removedAt?: string | null;
}

interface FavoritesFile {
  byEmail: Record<string, StoredFavoriteItem[]>;
}

async function loadFavoritesFile(): Promise<FavoritesFile> {
  try {
    const raw = await readFile(FAVORITES_PATH, "utf-8");
    const parsed = JSON.parse(raw) as FavoritesFile;
    if (parsed && typeof parsed.byEmail === "object") return parsed;
  } catch {
    // ignore
  }
  return { byEmail: {} };
}

interface SubscriberEntry {
  email: string;
  welcomed: boolean;
  notifyNew: boolean;
  notifyRemoved: boolean;
  notifyDaily: boolean;
  onlyBrokenAndBoards?: boolean;
  includeM1?: boolean;
  maxPriceCzk?: number | null;
}

interface SubscribersFile {
  emails: SubscriberEntry[];
  lastDailyDigestDate: string;
}

async function loadPreviousSnapshot(): Promise<ScanSnapshot | null> {
  try {
    const raw = await readFile(SNAPSHOT_PATH, "utf-8");
    return JSON.parse(raw) as ScanSnapshot;
  } catch {
    return null;
  }
}

async function loadSubscribers(): Promise<SubscribersFile> {
  try {
    const raw = await readFile(SUBSCRIBERS_PATH, "utf-8");
    const parsed = JSON.parse(raw) as SubscribersFile;
    if (Array.isArray(parsed.emails)) return parsed;
  } catch {
    // fallback below
  }

  const fallbackEmail = process.env.NOTIFY_EMAIL_TO?.trim();
  return {
    emails: fallbackEmail
      ? [
          {
            email: fallbackEmail,
            welcomed: false,
            notifyNew: true,
            notifyRemoved: true,
            notifyDaily: true,
            onlyBrokenAndBoards: false,
            includeM1: false,
            maxPriceCzk: null,
          },
        ]
      : [],
    lastDailyDigestDate: "",
  };
}

function getPragueDateAndHour(): { dateStr: string; hour: number } {
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Prague",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const hourStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Prague",
    hour: "2-digit",
    hour12: false,
  }).format(now);
  return { dateStr, hour: Number(hourStr) };
}

function matchesNotificationCriteria(
  item: Listing,
  opts: {
    includeM1: boolean;
    maxPriceCzk: number | null;
    onlyBrokenAndBoards: boolean;
  }
): boolean {
  if (!opts.includeM1 && item.chip === "M1") return false;

  if (opts.onlyBrokenAndBoards) {
    const isBrokenOrBoard =
      item.category === "broken_macbook" ||
      item.category === "logic_board" ||
      item.category === "donor_parts";
    if (!isBrokenOrBoard) return false;
  }

  if (
    opts.maxPriceCzk &&
    opts.maxPriceCzk > 0 &&
    item.priceCzk !== null &&
    item.priceCzk > opts.maxPriceCzk
  ) {
    return false;
  }

  return true;
}

function listingsFingerprint(listings: Listing[]): string {
  return listings
    .map((l) => `${l.id}|${l.priceRaw}|${l.title}`)
    .sort()
    .join("\n");
}

async function isUrlExplicitlyGone(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, {
      headers: DEFAULT_HEADERS,
      signal: AbortSignal.timeout(8000),
      redirect: "follow",
    });
    if (res.status === 404 || res.status === 410) return true;
    if (!res.ok) return false;

    const text = (await res.text()).toLowerCase();
    return (
      text.includes("inzerát byl vymazán") ||
      text.includes("inzerat byl vymazan") ||
      text.includes("nabídka byla ukončena") ||
      text.includes("tato nabídka již není aktivní") ||
      text.includes("die gewünschte anzeige ist nicht mehr verfügbar") ||
      text.includes("this listing has ended") ||
      text.includes("dieses angebot wurde beendet")
    );
  } catch {
    return false;
  }
}

async function loadSupabaseFavoritesByEmail(): Promise<
  Map<string, SavedFavoriteRecord[]>
> {
  const map = new Map<string, SavedFavoriteRecord[]>();
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceKey) return map;

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  const [prefsRes, favsRes] = await Promise.all([
    supabase.from("radar_preferences").select("*"),
    supabase.from("radar_favorites").select("*"),
  ]);

  if (prefsRes.error || favsRes.error) return map;

  const emailByUser = new Map<string, string>();
  for (const p of (prefsRes.data ?? []) as UserPreferences[]) {
    if (p.email) emailByUser.set(p.user_id, p.email.toLowerCase());
  }

  for (const fav of (favsRes.data ?? []) as SavedFavoriteRecord[]) {
    const email = emailByUser.get(fav.user_id);
    if (!email) continue;
    const arr = map.get(email) ?? [];
    arr.push(fav);
    map.set(email, arr);
  }

  return map;
}

async function processSupabaseFavoriteRemovals(snapshot: ScanSnapshot) {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceKey) return;

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  const [prefsRes, favsRes] = await Promise.all([
    supabase.from("radar_preferences").select("*"),
    supabase.from("radar_favorites").select("*").eq("is_active", true),
  ]);

  if (prefsRes.error || favsRes.error) return;

  const users = (prefsRes.data ?? []) as UserPreferences[];
  const activeFavs = (favsRes.data ?? []) as SavedFavoriteRecord[];
  const activeListingMap = new Map(snapshot.listings.map((l) => [l.id, l]));
  const healthySources = new Set(
    snapshot.sources.filter((s) => s.ok).map((s) => s.source)
  );
  const prefsByUser = new Map(users.map((u) => [u.user_id, u]));
  const removedByUser = new Map<string, SavedFavoriteRecord[]>();
  const nowIso = new Date().toISOString();

  for (const fav of activeFavs) {
    const liveItem = activeListingMap.get(fav.listing_id);
    if (liveItem) {
      if (fav.missing_count > 0 || fav.price_raw !== liveItem.priceRaw) {
        await supabase
          .from("radar_favorites")
          .update({
            missing_count: 0,
            last_seen_at: nowIso,
            price_raw: liveItem.priceRaw,
            price_czk: liveItem.priceCzk,
          })
          .eq("user_id", fav.user_id)
          .eq("listing_id", fav.listing_id);
      }
      continue;
    }

    if (!healthySources.has(fav.source as Listing["source"])) continue;

    const explicitlyGone = await isUrlExplicitlyGone(fav.url);
    const nextMissingCount = fav.missing_count + 1;

    if (explicitlyGone || nextMissingCount >= 2) {
      await supabase
        .from("radar_favorites")
        .update({
          is_active: false,
          missing_count: nextMissingCount,
          removed_at: nowIso,
          removed_notified_at: nowIso,
        })
        .eq("user_id", fav.user_id)
        .eq("listing_id", fav.listing_id);

      const userPref = prefsByUser.get(fav.user_id);
      if (userPref?.notify_removed_favorites && userPref.email) {
        const list = removedByUser.get(fav.user_id) ?? [];
        list.push(fav);
        removedByUser.set(fav.user_id, list);
      }
    } else {
      await supabase
        .from("radar_favorites")
        .update({ missing_count: nextMissingCount })
        .eq("user_id", fav.user_id)
        .eq("listing_id", fav.listing_id);
    }
  }

  for (const [userId, removedList] of removedByUser.entries()) {
    const userPref = prefsByUser.get(userId);
    if (!userPref?.email) continue;
    try {
      const res = await sendRemovedFavoritesEmail(removedList, userPref.email);
      console.log(
        `[monitor] Zmizelé oblíbené (Supabase) -> ${userPref.email}: ${
          res.sent ? `odesláno (${removedList.length} ks)` : res.reason
        }`
      );
    } catch (err) {
      console.error(`[monitor] Chyba při odesílání zmizelých oblíbených:`, err);
    }
  }
}

async function main() {
  console.log('[monitor] Spouštím sken nabídek MacBook Pro 13" M2 A2338...');
  const previous = await loadPreviousSnapshot();
  const subscribers = await loadSubscribers();
  const prevSeen = new Set<string>(previous?.seenIds ?? []);
  const hadPreviousListings = Boolean(previous && previous.listings.length > 0);

  const snapshot = await runAllScrapers(previous);

  // Run headless Chromium Playwright scrapers for Aukro.cz, Kleinanzeigen.de, and eBay.de when enabled
  if (process.env.USE_BROWSER === "true") {
    console.log("[monitor] Spouštím Playwright Chromium pro Aukro.cz, Kleinanzeigen.de a eBay.de...");
    const prevFirstSeen = new Map<string, string>();
    for (const prev of previous?.listings ?? []) {
      prevFirstSeen.set(prev.id, prev.firstSeenAt);
    }

    const browserRes = await runBrowserScrapers(prevFirstSeen, snapshot.updatedAt);
    const mergedListings = new Map(snapshot.listings.map((l) => [l.id, l]));
    const mergedSeen = new Set(snapshot.seenIds);

    for (const item of browserRes.listings) {
      mergedListings.set(item.id, item);
      mergedSeen.add(item.id);
    }

    for (const bStatus of browserRes.statuses) {
      const idx = snapshot.sources.findIndex((s) => s.source === bStatus.source);
      if (idx >= 0) {
        if (bStatus.ok || !snapshot.sources[idx].ok) {
          snapshot.sources[idx] = bStatus;
        }
      } else {
        snapshot.sources.push(bStatus);
      }
    }

    snapshot.listings = Array.from(mergedListings.values()).sort(
      (a, b) => b.relevanceScore - a.relevanceScore
    );
    snapshot.seenIds = Array.from(mergedSeen).slice(-5000);
  }

  console.log("[monitor] Stav zdrojů:");
  for (const src of snapshot.sources) {
    console.log(
      `  - ${src.label}: ${
        src.ok
          ? `OK (${src.count} nabídek, ${src.durationMs} ms)`
          : `CHYBA (${src.error})`
      }`
    );
  }
  console.log(
    `[monitor] Celkem relevantních unikátních nabídek: ${snapshot.listings.length}`
  );

  // Merge any extra NOTIFY_EMAIL_TO env var into subscribers list if not already present
  const envEmail = process.env.NOTIFY_EMAIL_TO?.trim();
  if (
    envEmail &&
    !subscribers.emails.some(
      (s) => s.email.toLowerCase() === envEmail.toLowerCase()
    )
  ) {
    subscribers.emails.push({
      email: envEmail,
      welcomed: false,
      notifyNew: true,
      notifyRemoved: true,
      notifyDaily: true,
      includeM1: false,
    });
  }

  let subscribersDirty = false;

  // 1. Send Welcome Email to any newly added email address (welcomed === false)
  for (const sub of subscribers.emails) {
    if (!sub.welcomed) {
      try {
        const res = await sendWelcomeEmail(sub.email);
        if (res.sent) {
          sub.welcomed = true;
          subscribersDirty = true;
          console.log(`[monitor] Uvítací e-mail odeslán na ${sub.email} (${res.provider}).`);
        } else {
          console.log(`[monitor] Uvítací e-mail pro ${sub.email} přeskočen: ${res.reason}`);
        }
      } catch (err) {
        console.error(`[monitor] Chyba při odesílání uvítacího e-mailu na ${sub.email}:`, err);
      }
    }
  }

  // 2. Detect NEW listings and send immediate alert
  const newlyDiscovered = snapshot.listings.filter((item) => !prevSeen.has(item.id));
  console.log(`[monitor] Nově objevené nabídky: ${newlyDiscovered.length}`);

  if (newlyDiscovered.length > 0 && hadPreviousListings) {
    for (const sub of subscribers.emails) {
      if (!sub.notifyNew) continue;
      const matching = newlyDiscovered
        .filter((item) =>
          matchesNotificationCriteria(item, {
            includeM1: Boolean(sub.includeM1),
            maxPriceCzk: sub.maxPriceCzk ?? null,
            onlyBrokenAndBoards: Boolean(sub.onlyBrokenAndBoards),
          })
        )
        .slice(0, 30);

      if (matching.length === 0) continue;
      try {
        const res = await sendNewListingsEmail(matching, sub.email);
        console.log(
          `[monitor] Nové nabídky -> ${sub.email}: ${
            res.sent ? `odesláno (${matching.length} ks)` : res.reason
          }`
        );
      } catch (err) {
        console.error(`[monitor] Chyba při odesílání nových nabídek na ${sub.email}:`, err);
      }
    }
  }

  // Preserve existing listings from sources that failed or returned 0 items (e.g. cloud-IP-blocked Aukro/eBay/Kleinanzeigen)
  const workingSources = new Set(
    snapshot.sources.filter((s) => s.ok && s.count > 0).map((s) => s.source)
  );
  if (previous?.listings?.length) {
    const mergedMap = new Map(snapshot.listings.map((l) => [l.id, l]));
    for (const prevItem of previous.listings) {
      if (prevItem.source === "ifixit" || prevItem.source === "appleparts") continue;
      if (!workingSources.has(prevItem.source) && !mergedMap.has(prevItem.id)) {
        mergedMap.set(prevItem.id, prevItem);
      }
    }
    snapshot.listings = Array.from(mergedMap.values()).sort(
      (a, b) => b.relevanceScore - a.relevanceScore
    );
  }

  // 3. Detect DISAPPEARED listings (only for sources that actually returned >0 active items right now)
  const currentIds = new Set(snapshot.listings.map((l) => l.id));
  const healthySources = workingSources;
  const disappearedListings = (previous?.listings ?? []).filter((old) => {
    if (currentIds.has(old.id) || !healthySources.has(old.source)) return false;
    if (
      old.source === "ifixit" &&
      !old.url.includes("/Item/") &&
      !old.url.includes("/products/")
    ) {
      return false;
    }
    return true;
  });

  console.log(`[monitor] Zmizelé nabídky z funkčních zdrojů: ${disappearedListings.length}`);

  if (disappearedListings.length > 0) {
    for (const sub of subscribers.emails) {
      if (!sub.notifyRemoved) continue;
      const matchingRemoved = disappearedListings
        .filter((item) =>
          matchesNotificationCriteria(item, {
            includeM1: Boolean(sub.includeM1),
            maxPriceCzk: sub.maxPriceCzk ?? null,
            onlyBrokenAndBoards: Boolean(sub.onlyBrokenAndBoards),
          })
        )
        .slice(0, 20);

      if (matchingRemoved.length === 0) continue;
      try {
        const res = await sendRemovedListingsEmail(matchingRemoved, sub.email);
        console.log(
          `[monitor] Zmizelé nabídky -> ${sub.email}: ${
            res.sent ? `odesláno (${matchingRemoved.length} ks)` : res.reason
          }`
        );
      } catch (err) {
        console.error(`[monitor] Chyba při odesílání zmizelých nabídek na ${sub.email}:`, err);
      }
    }
  }

  // Also check Supabase saved favorites removals if Supabase is configured
  await processSupabaseFavoriteRemovals(snapshot);

  // 3B. Check per-email favorites stored in data/favorites.json
  const favoritesFile = await loadFavoritesFile();
  let favoritesDirty = false;
  const nowIsoFav = new Date().toISOString();

  for (const [emailKey, favList] of Object.entries(favoritesFile.byEmail)) {
    const removedForThisEmail: StoredFavoriteItem[] = [];
    for (const fav of favList) {
      if (!fav.isActive) continue;
      if (currentIds.has(fav.id)) continue;
      if (!healthySources.has(fav.source as Listing["source"])) continue;

      const gone = await isUrlExplicitlyGone(fav.url);
      if (gone || !currentIds.has(fav.id)) {
        fav.isActive = false;
        fav.removedAt = nowIsoFav;
        favoritesDirty = true;
        removedForThisEmail.push(fav);
      }
    }

    if (removedForThisEmail.length > 0) {
      try {
        const res = await sendRemovedFavoritesEmail(
          removedForThisEmail.map((f) => ({
            user_id: emailKey,
            listing_id: f.id,
            source: f.source,
            source_label: f.sourceLabel,
            title: f.title,
            url: f.url,
            price_raw: f.priceRaw,
            price_czk: f.priceCzk,
            image_url: f.imageUrl ?? null,
            note: f.note ?? "",
            is_active: false,
            missing_count: 1,
            last_seen_at: f.addedAt,
            removed_at: nowIsoFav,
            removed_notified_at: nowIsoFav,
          })),
          emailKey
        );
        console.log(
          `[monitor] Zmizelé oblíbené (JSON) -> ${emailKey}: ${
            res.sent ? `odesláno (${removedForThisEmail.length} ks)` : res.reason
          }`
        );
      } catch (err) {
        console.error(`[monitor] Chyba při odesílání zmizelých oblíbených pro ${emailKey}:`, err);
      }
    }
  }

  // 4. Daily Digest (1× per day, at/after 08:00 Prague time OR when FORCE_DAILY_DIGEST=true)
  // Sends TWO separate emails: (1) all favorites, (2) all active listings
  const { dateStr: todayPrague, hour: pragueHour } = getPragueDateAndHour();
  const forceDaily = process.env.FORCE_DAILY_DIGEST === "true";
  const shouldSendDaily =
    forceDaily ||
    (subscribers.lastDailyDigestDate !== todayPrague && pragueHour >= 8);

  if (shouldSendDaily && subscribers.emails.length > 0) {
    const supabaseFavsByEmail = await loadSupabaseFavoritesByEmail();
    const appUrl = process.env.APP_URL?.trim();
    let anyDailySent = false;

    for (const sub of subscribers.emails) {
      if (!sub.notifyDaily) continue;

      const emailLower = sub.email.toLowerCase();
      const jsonFavs = (favoritesFile.byEmail[emailLower] ?? []).map((f) => ({
        title: f.title,
        url: f.url,
        sourceLabel: f.sourceLabel,
        priceRaw: f.priceRaw,
        priceCzk: f.priceCzk,
        imageUrl: f.imageUrl,
        description: f.description,
        note: f.note,
        isActive: f.isActive,
      }));
      const sbFavs = (supabaseFavsByEmail.get(emailLower) ?? []).map((f) => ({
        title: f.title,
        url: f.url,
        sourceLabel: f.source_label,
        priceRaw: f.price_raw,
        priceCzk: f.price_czk,
        imageUrl: f.image_url,
        note: f.note,
        isActive: f.is_active,
      }));
      const userFavs = jsonFavs.length > 0 ? jsonFavs : sbFavs;

      const activeForUser = snapshot.listings.filter((item) =>
        matchesNotificationCriteria(item, {
          includeM1: Boolean(sub.includeM1),
          maxPriceCzk: sub.maxPriceCzk ?? null,
          onlyBrokenAndBoards: Boolean(sub.onlyBrokenAndBoards),
        })
      );

      try {
        // Email #1: All favorite listings
        const favRes = await sendEmailTo({
          to: sub.email,
          subject: `[A2338 M2 Radar] Denní přehled (1/2) – Tvoje oblíbené nabídky (${userFavs.length})`,
          html: buildDailyFavoritesDigestHtml(userFavs, appUrl),
        });

        // Email #2: All active listings
        const activeRes = await sendEmailTo({
          to: sub.email,
          subject: `[A2338 M2 Radar] Denní přehled (2/2) – Všechny aktivní nabídky (${activeForUser.length})`,
          html: buildDailyActiveDigestHtml(activeForUser, appUrl),
        });

        if (favRes.sent || activeRes.sent) {
          anyDailySent = true;
          console.log(
            `[monitor] Denní přehled (2 e-maily) odeslán na ${sub.email} (oblíbené: ${userFavs.length}, aktivní: ${activeForUser.length}).`
          );
        } else {
          console.log(`[monitor] Denní přehled pro ${sub.email} přeskočen: ${favRes.reason}`);
        }
      } catch (err) {
        console.error(`[monitor] Chyba při odesílání denního přehledu na ${sub.email}:`, err);
      }
    }

    if (anyDailySent) {
      subscribers.lastDailyDigestDate = todayPrague;
      subscribersDirty = true;
    }
  }

  if (favoritesDirty) {
    await mkdir(path.dirname(FAVORITES_PATH), { recursive: true });
    await writeFile(
      FAVORITES_PATH,
      JSON.stringify(favoritesFile, null, 2) + "\n",
      "utf-8"
    );
    console.log(`[monitor] Uložen aktualizovaný stav oblíbených do ${FAVORITES_PATH}`);
  }

  // Persist updated subscribers state (welcomed flags & lastDailyDigestDate)
  if (subscribersDirty) {
    await mkdir(path.dirname(SUBSCRIBERS_PATH), { recursive: true });
    await writeFile(
      SUBSCRIBERS_PATH,
      JSON.stringify(subscribers, null, 2) + "\n",
      "utf-8"
    );
    console.log(`[monitor] Uložen aktualizovaný stav odběratelů do ${SUBSCRIBERS_PATH}`);
  }

  // Persist updated listings snapshot if changed
  const prevFp = previous ? listingsFingerprint(previous.listings) : "";
  const nextFp = listingsFingerprint(snapshot.listings);
  if (prevFp !== nextFp || !previous?.updatedAt) {
    await mkdir(path.dirname(SNAPSHOT_PATH), { recursive: true });
    await writeFile(SNAPSHOT_PATH, JSON.stringify(snapshot, null, 2) + "\n", "utf-8");
    console.log(`[monitor] Uložen aktualizovaný snapshot do ${SNAPSHOT_PATH}`);
  } else {
    console.log("[monitor] Nabídky jsou beze změny – snapshot se nepřepisuje.");
  }
}

main().catch((err) => {
  console.error("[monitor] Fatální chyba:", err);
  process.exit(1);
});
