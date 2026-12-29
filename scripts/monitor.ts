import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  sendNewListingsEmail,
  sendRemovedFavoritesEmail,
} from "../src/lib/email";
import { runAllScrapers } from "../src/lib/scrapers";
import { DEFAULT_HEADERS } from "../src/lib/scrapers/http";
import type {
  Listing,
  SavedFavoriteRecord,
  ScanSnapshot,
  UserPreferences,
} from "../src/lib/types";

const SNAPSHOT_PATH = path.join(process.cwd(), "data", "listings.json");

async function loadPreviousSnapshot(): Promise<ScanSnapshot | null> {
  try {
    const raw = await readFile(SNAPSHOT_PATH, "utf-8");
    return JSON.parse(raw) as ScanSnapshot;
  } catch {
    return null;
  }
}

function matchesNotificationCriteria(
  item: Listing,
  opts: { includeM1: boolean; maxPriceCzk: number | null }
): boolean {
  if (!opts.includeM1 && item.chip === "M1") return false;

  if (
    opts.maxPriceCzk &&
    opts.maxPriceCzk > 0 &&
    item.priceCzk !== null &&
    item.priceCzk > opts.maxPriceCzk
  ) {
    return false;
  }

  if (
    item.category === "logic_board" ||
    item.category === "broken_macbook" ||
    item.category === "donor_parts"
  ) {
    return true;
  }

  return item.chip === "M2" && item.relevanceScore >= 60;
}

function listingsFingerprint(listings: Listing[]): string {
  return listings
    .map((l) => `${l.id}|${l.priceRaw}|${l.title}`)
    .sort()
    .join("\n");
}

/**
 * Verifies whether a favorite URL has explicitly disappeared (HTTP 404/410 or deleted-ad notice).
 */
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

async function processSupabaseNotifications(
  snapshot: ScanSnapshot,
  newlyDiscovered: Listing[]
): Promise<boolean> {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !serviceKey) {
    return false;
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  const { data: prefsRows, error: prefsErr } = await supabase
    .from("radar_preferences")
    .select("*");

  if (prefsErr) {
    console.error("[monitor] Chyba při čtení radar_preferences ze Supabase:", prefsErr.message);
    return false;
  }

  const users = (prefsRows ?? []) as UserPreferences[];
  console.log(`[monitor] Supabase připojen – nalezeno ${users.length} registrovaných uživatelů.`);

  // 1. Send new-listings email to each subscribed user according to their personal settings
  if (newlyDiscovered.length > 0) {
    for (const user of users) {
      if (!user.notify_new_listings || !user.email) continue;
      const matching = newlyDiscovered
        .filter((item) =>
          matchesNotificationCriteria(item, {
            includeM1: user.notify_include_m1,
            maxPriceCzk: user.notify_max_price_czk,
          })
        )
        .slice(0, 25);

      if (matching.length === 0) continue;

      try {
        const res = await sendNewListingsEmail(matching, user.email);
        console.log(
          `[monitor] Nové nabídky -> ${user.email}: ${res.sent ? `odesláno (${matching.length} ks)` : res.reason}`
        );
      } catch (err) {
        console.error(`[monitor] Chyba při odesílání nových nabídek pro ${user.email}:`, err);
      }
    }
  }

  // 2. Check active saved favorites to detect disappeared / sold listings
  const { data: favRows, error: favErr } = await supabase
    .from("radar_favorites")
    .select("*")
    .eq("is_active", true);

  if (favErr) {
    console.error("[monitor] Chyba při čtení radar_favorites ze Supabase:", favErr.message);
    return true;
  }

  const activeFavs = (favRows ?? []) as SavedFavoriteRecord[];
  if (activeFavs.length === 0) return true;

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
      // Still active – reset missing_count and refresh price/last_seen_at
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

    // Listing was not in the active scrape – only check removal if its source succeeded
    if (!healthySources.has(fav.source as Listing["source"])) {
      continue;
    }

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
      // First miss without explicit 404 – increment strike count and verify next hour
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
        `[monitor] Zmizelé oblíbené -> ${userPref.email}: ${res.sent ? `odesláno (${removedList.length} ks)` : res.reason}`
      );
    } catch (err) {
      console.error(`[monitor] Chyba při odesílání zmizelých oblíbených pro ${userPref.email}:`, err);
    }
  }

  return true;
}

async function main() {
  console.log('[monitor] Spouštím sken nabídek MacBook Pro 13" M2 A2338...');
  const previous = await loadPreviousSnapshot();
  const prevSeen = new Set<string>(previous?.seenIds ?? []);

  const snapshot = await runAllScrapers(previous);

  console.log("[monitor] Stav zdrojů:");
  for (const src of snapshot.sources) {
    console.log(
      `  - ${src.label}: ${src.ok ? `OK (${src.count} nabídek, ${src.durationMs} ms)` : `CHYBA (${src.error})`}`
    );
  }
  console.log(`[monitor] Celkem relevantních unikátních nabídek: ${snapshot.listings.length}`);

  const newlyDiscovered = snapshot.listings.filter((item) => !prevSeen.has(item.id));
  console.log(`[monitor] Nově objevené nabídky celkem: ${newlyDiscovered.length}`);

  const handledBySupabase = await processSupabaseNotifications(
    snapshot,
    newlyDiscovered
  );

  // Fallback to single NOTIFY_EMAIL_TO env var when Supabase is not configured
  if (!handledBySupabase) {
    const includeM1 = process.env.NOTIFY_INCLUDE_M1 === "true";
    const maxPriceEnv = process.env.NOTIFY_MAX_PRICE_CZK
      ? Number(process.env.NOTIFY_MAX_PRICE_CZK)
      : null;

    const toSend = newlyDiscovered
      .filter((item) =>
        matchesNotificationCriteria(item, {
          includeM1,
          maxPriceCzk: maxPriceEnv && Number.isFinite(maxPriceEnv) ? maxPriceEnv : null,
        })
      )
      .slice(0, 25);

    if (toSend.length > 0) {
      try {
        const result = await sendNewListingsEmail(toSend);
        console.log(
          `[monitor] E-mail (fallback): ${result.sent ? `odesláno (${result.provider}, ${toSend.length} ks)` : result.reason}`
        );
      } catch (err) {
        console.error("[monitor] Chyba při odesílání e-mailu:", err);
        process.exitCode = 1;
      }
    }
  }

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
