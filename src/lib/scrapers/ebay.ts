import * as cheerio from "cheerio";
import { parsePrice } from "../classifier";
import type { RawListing, SourceId } from "../types";
import { cleanWhitespace, fetchText } from "./http";

export const EBAY_DE_SEARCH_URL =
  "https://www.ebay.de/sch/i.html?_nkw=820-02773+OR+A2338+M2+logic+board&_sop=10";

export const EBAY_UK_SEARCH_URL =
  "https://www.ebay.co.uk/sch/i.html?_nkw=820-02773+OR+A2338+M2+logic+board&_sop=10";

export const EBAY_COM_SEARCH_URL =
  "https://www.ebay.com/sch/i.html?_nkw=820-02773+A2338+M2+logic+board&_sop=10";

interface EbayConfig {
  source: Extract<SourceId, "ebay_de" | "ebay_uk" | "ebay_com">;
  label: string;
  host: string;
  defaultCurrency: "EUR" | "GBP" | "USD";
  queries: string[];
  acceptLanguage: string;
}

const EBAY_DE_CONFIG: EbayConfig = {
  source: "ebay_de",
  label: "eBay.de",
  host: "https://www.ebay.de",
  defaultCurrency: "EUR",
  queries: [
    "820-02773",
    "A2338 M2 logic board",
    "MacBook Pro A2338 M2 defekt",
    "MacBook Pro 13 M2 defekt",
    "A2338 M2 ersatzteile",
  ],
  acceptLanguage: "de-DE,de;q=0.9,en;q=0.7",
};

const EBAY_UK_CONFIG: EbayConfig = {
  source: "ebay_uk",
  label: "eBay.co.uk",
  host: "https://www.ebay.co.uk",
  defaultCurrency: "GBP",
  queries: [
    "820-02773",
    "A2338 M2 logic board",
    "MacBook Pro A2338 M2 spares repairs",
    "MacBook Pro 13 M2 faulty",
  ],
  acceptLanguage: "en-GB,en;q=0.9",
};

const EBAY_COM_CONFIG: EbayConfig = {
  source: "ebay_com",
  label: "eBay.com",
  host: "https://www.ebay.com",
  defaultCurrency: "USD",
  queries: [
    "820-02773",
    "A2338 M2 logic board",
    "MacBook Pro A2338 M2 for parts",
    "A2338 M2 motherboard",
  ],
  acceptLanguage: "en-US,en;q=0.9",
};

export function parseEbayHtml(
  html: string,
  config: Pick<EbayConfig, "source" | "label" | "defaultCurrency">
): RawListing[] {
  const $ = cheerio.load(html);
  const results: RawListing[] = [];

  $("li.s-item, li.s-card").each((_, el) => {
    const item = $(el);
    const titleEl = item.find(".s-item__title, .s-card__title").first();
    const rawTitle = cleanWhitespace(titleEl.text())
      .replace(/^New Listing\s*/i, "")
      .replace(/^Neues Angebot\s*/i, "");
    if (
      !rawTitle ||
      rawTitle.toLowerCase().includes("shop on ebay") ||
      rawTitle.toLowerCase().includes("ergebnisse")
    ) {
      return;
    }

    const linkEl = item.find("a.s-item__link, a.s-card__link").first();
    const rawUrl = linkEl.attr("href");
    if (!rawUrl || !rawUrl.includes("/itm/")) return;

    const cleanUrl = rawUrl.split("?")[0];
    const idMatch = cleanUrl.match(/\/itm\/(?:[^/]+\/)?(\d+)/);
    const externalId = idMatch ? idMatch[1] : cleanUrl;

    const priceRaw =
      cleanWhitespace(item.find(".s-item__price, .s-card__price").first().text()) ||
      "";
    const { priceCzk, currency } = parsePrice(priceRaw, config.defaultCurrency);

    const subtitle = cleanWhitespace(
      item.find(".s-item__subtitle, .s-card__subtitle").first().text()
    );
    const shipping = cleanWhitespace(
      item.find(".s-item__shipping, .s-item__logisticsCost").first().text()
    );
    const location = cleanWhitespace(
      item.find(".s-item__location, .s-item__itemLocation").first().text()
    ).replace(/^(from|aus)\s+/i, "");

    const imgEl = item.find("img").first();
    const imageUrl = imgEl.attr("src") || imgEl.attr("data-src") || undefined;

    const description = [subtitle, shipping].filter(Boolean).join(" · ");

    results.push({
      source: config.source,
      sourceLabel: config.label,
      sourceType: "marketplace",
      externalId,
      title: rawTitle,
      description,
      url: cleanUrl,
      imageUrl: imageUrl?.startsWith("http") ? imageUrl : undefined,
      priceRaw: priceRaw || "Neuvedeno",
      priceCzk,
      currency,
      location:
        location ||
        (config.source === "ebay_de"
          ? "EU / Německo"
          : config.source === "ebay_uk"
            ? "UK"
            : "Zahraničí"),
    });
  });

  return results;
}

async function scrapeEbay(config: EbayConfig): Promise<RawListing[]> {
  const all = new Map<string, RawListing>();

  const settled = await Promise.allSettled(
    config.queries.map(async (q) => {
      const url = `${config.host}/sch/i.html?_nkw=${encodeURIComponent(q)}&_sop=10&_ipg=48`;
      const html = await fetchText(url, 9500, {
        "Accept-Language": config.acceptLanguage,
      });
      return parseEbayHtml(html, config);
    })
  );

  let anySuccess = false;
  let lastError: unknown;

  for (const res of settled) {
    if (res.status === "fulfilled") {
      anySuccess = true;
      for (const item of res.value) {
        all.set(item.externalId, item);
      }
    } else {
      lastError = res.reason;
    }
  }

  if (!anySuccess && lastError) {
    throw lastError;
  }

  return Array.from(all.values());
}

export function scrapeEbayDe(): Promise<RawListing[]> {
  return scrapeEbay(EBAY_DE_CONFIG);
}

export function scrapeEbayUk(): Promise<RawListing[]> {
  return scrapeEbay(EBAY_UK_CONFIG);
}

export function scrapeEbayCom(): Promise<RawListing[]> {
  return scrapeEbay(EBAY_COM_CONFIG);
}
