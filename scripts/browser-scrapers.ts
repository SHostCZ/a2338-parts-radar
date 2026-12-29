import { chromium, type Browser } from "playwright";
import { classifyListing, isRelevantListing } from "../src/lib/classifier";
import { parseAukroHtml } from "../src/lib/scrapers/aukro";
import { parseEbayHtml } from "../src/lib/scrapers/ebay";
import { parseKleinanzeigenHtml } from "../src/lib/scrapers/kleinanzeigen";
import type { Listing, RawListing, SourceId, SourceStatus } from "../src/lib/types";

interface BrowserTarget {
  source: SourceId;
  label: string;
  type: "bazar" | "marketplace";
  searchUrl: string;
  urls: string[];
  waitSelector: string;
  parse: (html: string) => RawListing[];
}

const BROWSER_TARGETS: BrowserTarget[] = [
  {
    source: "aukro",
    label: "Aukro.cz",
    type: "marketplace",
    searchUrl: "https://aukro.cz/vysledky-vyhledavani?text=A2338",
    urls: [
      "https://aukro.cz/vysledky-vyhledavani?text=A2338",
      "https://aukro.cz/vysledky-vyhledavani?text=MacBook%20Pro%20M2%2013",
      "https://aukro.cz/vysledky-vyhledavani?text=820-02773",
    ],
    waitSelector: "auk-list-card, auk-advanced-item-card, a[href*='-7']",
    parse: (html) => parseAukroHtml(html),
  },
  {
    source: "kleinanzeigen",
    label: "Kleinanzeigen.de",
    type: "bazar",
    searchUrl: "https://www.kleinanzeigen.de/s-a2338-m2/k0",
    urls: [
      "https://www.kleinanzeigen.de/s-a2338-m2/k0",
      "https://www.kleinanzeigen.de/s-macbook-pro-13-m2-defekt/k0",
    ],
    waitSelector: "article.aditem",
    parse: (html) => parseKleinanzeigenHtml(html),
  },
  {
    source: "ebay_de",
    label: "eBay.de",
    type: "marketplace",
    searchUrl:
      "https://www.ebay.de/sch/i.html?_nkw=820-02773+logic+board&_sop=10",
    urls: [
      "https://www.ebay.de/sch/i.html?_nkw=820-02773+logic+board&_sop=10",
    ],
    waitSelector: "li.s-item, li.s-card",
    parse: (html) =>
      parseEbayHtml(html, {
        source: "ebay_de",
        label: "eBay.de",
        defaultCurrency: "EUR",
      }),
  },
];

function looksBlocked(html: string, status: number): boolean {
  if (status === 403 || status === 429) return true;
  const lower = html.toLowerCase();
  return (
    lower.includes("captcha") ||
    lower.includes("cf-turnstile") ||
    lower.includes("verify you are human") ||
    lower.includes("something went wrong on our end")
  );
}

export async function runBrowserScrapers(
  prevFirstSeen: Map<string, string>,
  nowIso: string
): Promise<{ statuses: SourceStatus[]; listings: Listing[] }> {
  let browser: Browser | null = null;
  const statuses: SourceStatus[] = [];
  const allListings: Listing[] = [];

  try {
    browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const context = await browser.newContext({
      locale: "cs-CZ",
      viewport: { width: 1280, height: 900 },
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    });

    for (const target of BROWSER_TARGETS) {
      const started = Date.now();
      const rawMap = new Map<string, RawListing>();
      let anyLoaded = false;
      let lastError: string | undefined;

      for (const url of target.urls) {
        const page = await context.newPage();
        try {
          const response = await page.goto(url, {
            waitUntil: "domcontentloaded",
            timeout: 18000,
          });
          const status = response?.status() ?? 0;

          // Wait briefly for dynamic SSR/SPA cards to render
          await page
            .waitForSelector(target.waitSelector, { timeout: 6000 })
            .catch(() => {});

          const html = await page.content();
          if (looksBlocked(html, status)) {
            lastError = `HTTP ${status || "blocked"} (bot-check/block)`;
            continue;
          }

          anyLoaded = true;
          const parsed = target.parse(html);
          for (const item of parsed) {
            rawMap.set(item.externalId, item);
          }
        } catch (err) {
          lastError =
            err instanceof Error ? err.message : "Chyba při načítání stránky";
        } finally {
          await page.close();
        }
      }

      const relevant = Array.from(rawMap.values()).filter(isRelevantListing);
      for (const raw of relevant) {
        const id = `${raw.source}:${raw.externalId}`;
        allListings.push(classifyListing(raw, nowIso, prevFirstSeen.get(id)));
      }

      statuses.push({
        source: target.source,
        label: target.label,
        type: target.type,
        ok: anyLoaded,
        count: relevant.length,
        durationMs: Date.now() - started,
        error: anyLoaded ? undefined : lastError,
        searchUrl: target.searchUrl,
      });
    }

    await context.close();
  } catch (err) {
    console.error("[browser-scrapers] Chyba spuštění Chromium:", err);
  } finally {
    if (browser) await browser.close();
  }

  return { statuses, listings: allListings };
}
