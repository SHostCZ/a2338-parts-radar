import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { sendNewListingsEmail } from "../src/lib/email";
import { runAllScrapers } from "../src/lib/scrapers";
import type { Listing, ScanSnapshot } from "../src/lib/types";

const SNAPSHOT_PATH = path.join(process.cwd(), "data", "listings.json");

async function loadPreviousSnapshot(): Promise<ScanSnapshot | null> {
  try {
    const raw = await readFile(SNAPSHOT_PATH, "utf-8");
    return JSON.parse(raw) as ScanSnapshot;
  } catch {
    return null;
  }
}

function shouldNotifyForListing(item: Listing): boolean {
  const includeM1 = process.env.NOTIFY_INCLUDE_M1 === "true";
  if (!includeM1 && item.chip === "M1") return false;

  const maxPriceEnv = process.env.NOTIFY_MAX_PRICE_CZK;
  if (maxPriceEnv) {
    const maxPrice = Number(maxPriceEnv);
    if (Number.isFinite(maxPrice) && maxPrice > 0 && item.priceCzk !== null && item.priceCzk > maxPrice) {
      return false;
    }
  }

  // Always notify for logic boards, broken MacBooks, and donor parts; skip low-relevance accessories/other parts unless M2 confirmed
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

async function main() {
  console.log("[monitor] Spouštím sken nabídek MacBook Pro 13\" M2 A2338...");
  const previous = await loadPreviousSnapshot();
  const prevSeen = new Set<string>(previous?.seenIds ?? []);
  const isFirstRun = !previous || prevSeen.size === 0;

  const snapshot = await runAllScrapers(previous);

  console.log(`[monitor] Zdroje:`);
  for (const src of snapshot.sources) {
    console.log(
      `  - ${src.label}: ${src.ok ? `OK (${src.count} nabídek, ${src.durationMs} ms)` : `CHYBA (${src.error})`}`
    );
  }
  console.log(`[monitor] Celkem relevantních unikátních nabídek: ${snapshot.listings.length}`);

  const newListings = snapshot.listings.filter(
    (item) => !prevSeen.has(item.id) && shouldNotifyForListing(item)
  );

  console.log(`[monitor] Nově objevené nabídky pro notifikaci: ${newListings.length}`);

  if (newListings.length > 0) {
    const maxPerEmail = 25;
    const toSend = newListings.slice(0, maxPerEmail);
    try {
      const result = await sendNewListingsEmail(toSend);
      if (result.sent) {
        console.log(
          `[monitor] E-mail odeslán (${result.provider}) s ${toSend.length} nabídkami.${
            isFirstRun ? " (první spuštění)" : ""
          }`
        );
      } else {
        console.log(`[monitor] E-mail přeskočen: ${result.reason}`);
      }
    } catch (err) {
      console.error("[monitor] Chyba při odesílání e-mailu:", err);
      // Do not fail snapshot persistence on transient email error, but surface non-zero exit if desired
      process.exitCode = 1;
    }
  }

  // Only rewrite snapshot if listings actually changed or snapshot was empty, avoiding noisy git commits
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
