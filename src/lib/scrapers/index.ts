import { classifyListing, isRelevantListing } from "../classifier";
import type {
  Listing,
  RawListing,
  ScanSnapshot,
  SourceId,
  SourceStatus,
  SourceType,
} from "../types";
import { AUKRO_SEARCH_URL, scrapeAukro } from "./aukro";
import {
  BAZOS_SEARCH_URL,
  BAZOS_SK_SEARCH_URL,
  scrapeBazos,
  scrapeBazosSk,
} from "./bazos";
import {
  EBAY_COM_SEARCH_URL,
  EBAY_DE_SEARCH_URL,
  EBAY_UK_SEARCH_URL,
  scrapeEbayCom,
  scrapeEbayDe,
  scrapeEbayUk,
} from "./ebay";
import {
  FIXSHOP_SEARCH_URL,
  PULLEDMACPARTS_SEARCH_URL,
  REPAIRMACPARTS_SEARCH_URL,
  REPLACEBASE_SEARCH_URL,
  scrapeFixShop,
  scrapePulledMacParts,
  scrapeRepairMacParts,
  scrapeReplaceBase,
} from "./eshops";
import {
  KLEINANZEIGEN_SEARCH_URL,
  scrapeKleinanzeigen,
} from "./kleinanzeigen";
import { SBAZAR_SEARCH_URL, scrapeSbazar } from "./sbazar";

interface ScraperDefinition {
  source: SourceId;
  label: string;
  type: SourceType;
  searchUrl: string;
  run: () => Promise<RawListing[]>;
}

const SCRAPERS: ScraperDefinition[] = [
  {
    source: "bazos",
    label: "Bazoš.cz",
    type: "bazar",
    searchUrl: BAZOS_SEARCH_URL,
    run: scrapeBazos,
  },
  {
    source: "bazos_sk",
    label: "Bazoš.sk",
    type: "bazar",
    searchUrl: BAZOS_SK_SEARCH_URL,
    run: scrapeBazosSk,
  },
  {
    source: "sbazar",
    label: "Sbazar.cz",
    type: "bazar",
    searchUrl: SBAZAR_SEARCH_URL,
    run: scrapeSbazar,
  },
  {
    source: "aukro",
    label: "Aukro.cz",
    type: "marketplace",
    searchUrl: AUKRO_SEARCH_URL,
    run: scrapeAukro,
  },
  {
    source: "ebay_de",
    label: "eBay.de",
    type: "marketplace",
    searchUrl: EBAY_DE_SEARCH_URL,
    run: scrapeEbayDe,
  },
  {
    source: "ebay_uk",
    label: "eBay.co.uk",
    type: "marketplace",
    searchUrl: EBAY_UK_SEARCH_URL,
    run: scrapeEbayUk,
  },
  {
    source: "ebay_com",
    label: "eBay.com",
    type: "marketplace",
    searchUrl: EBAY_COM_SEARCH_URL,
    run: scrapeEbayCom,
  },
  {
    source: "kleinanzeigen",
    label: "Kleinanzeigen.de",
    type: "bazar",
    searchUrl: KLEINANZEIGEN_SEARCH_URL,
    run: scrapeKleinanzeigen,
  },
  {
    source: "pulledmacparts",
    label: "Pulled Mac Parts",
    type: "eshop",
    searchUrl: PULLEDMACPARTS_SEARCH_URL,
    run: scrapePulledMacParts,
  },
  {
    source: "repairmacparts",
    label: "Repair Mac Parts",
    type: "eshop",
    searchUrl: REPAIRMACPARTS_SEARCH_URL,
    run: scrapeRepairMacParts,
  },
  {
    source: "replacebase",
    label: "ReplaceBase EU",
    type: "eshop",
    searchUrl: REPLACEBASE_SEARCH_URL,
    run: scrapeReplaceBase,
  },
  {
    source: "fixshop",
    label: "FixShop.cz",
    type: "eshop",
    searchUrl: FIXSHOP_SEARCH_URL,
    run: scrapeFixShop,
  },
];

export async function runAllScrapers(
  previousSnapshot?: ScanSnapshot | null
): Promise<ScanSnapshot> {
  const nowIso = new Date().toISOString();
  const prevFirstSeen = new Map<string, string>();
  const seenSet = new Set<string>(previousSnapshot?.seenIds ?? []);

  for (const prev of previousSnapshot?.listings ?? []) {
    prevFirstSeen.set(prev.id, prev.firstSeenAt);
    seenSet.add(prev.id);
  }

  const results = await Promise.all(
    SCRAPERS.map(async (scraper) => {
      const started = Date.now();
      try {
        const raw = await scraper.run();
        const filtered = raw.filter(isRelevantListing);
        const status: SourceStatus = {
          source: scraper.source,
          label: scraper.label,
          type: scraper.type,
          ok: true,
          count: filtered.length,
          durationMs: Date.now() - started,
          searchUrl: scraper.searchUrl,
        };
        return { status, items: filtered };
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Neznámá chyba při stahování";
        const status: SourceStatus = {
          source: scraper.source,
          label: scraper.label,
          type: scraper.type,
          ok: false,
          count: 0,
          durationMs: Date.now() - started,
          error: message,
          searchUrl: scraper.searchUrl,
        };
        return { status, items: [] as RawListing[] };
      }
    })
  );

  const deduped = new Map<string, Listing>();
  const seenUrls = new Set<string>();

  for (const { items } of results) {
    for (const raw of items) {
      const normalizedUrl = raw.url.replace(/\/+$/, "").toLowerCase();
      if (seenUrls.has(normalizedUrl)) continue;
      seenUrls.add(normalizedUrl);

      const id = `${raw.source}:${raw.externalId}`;
      const classified = classifyListing(raw, nowIso, prevFirstSeen.get(id));
      deduped.set(classified.id, classified);
      seenSet.add(classified.id);
    }
  }

  const listings = Array.from(deduped.values()).sort(
    (a, b) => b.relevanceScore - a.relevanceScore
  );

  return {
    updatedAt: nowIso,
    sources: results.map((r) => r.status),
    listings,
    seenIds: Array.from(seenSet).slice(-5000),
  };
}
