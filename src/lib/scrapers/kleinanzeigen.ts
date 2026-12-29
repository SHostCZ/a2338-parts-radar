import * as cheerio from "cheerio";
import { parsePrice } from "../classifier";
import type { RawListing } from "../types";
import { cleanWhitespace, fetchText } from "./http";

const KLEINANZEIGEN_PATHS = [
  "/s-a2338-m2/k0",
  "/s-macbook-pro-13-m2-defekt/k0",
  "/s-820-02773/k0",
];

export const KLEINANZEIGEN_SEARCH_URL =
  "https://www.kleinanzeigen.de/s-a2338-m2/k0";

export function parseKleinanzeigenHtml(html: string): RawListing[] {
  const $ = cheerio.load(html);
  const results: RawListing[] = [];

  $("article.aditem").each((_, el) => {
    const card = $(el);
    const adId = card.attr("data-adid");
    const linkEl = card.find("a.ellipsis, h2 a").first();
    const title = cleanWhitespace(linkEl.text());
    const href = linkEl.attr("href") || card.attr("data-href");
    if (!title || !href) return;

    const url = href.startsWith("http")
      ? href
      : `https://www.kleinanzeigen.de${href}`;
    const externalId = adId || url.split("/").pop() || url;

    const description = cleanWhitespace(
      card.find(".aditem-main--middle--description").text()
    );
    const priceRaw =
      cleanWhitespace(
        card.find(".aditem-main--middle--price-shipping--price").text()
      ) || "VB";
    const { priceCzk, currency } = parsePrice(priceRaw, "EUR");

    const location = cleanWhitespace(
      card.find(".aditem-main--top--left").text()
    );
    const postedAt = cleanWhitespace(
      card.find(".aditem-main--top--right").text()
    );

    const imgEl = card.find(".imagebox img, img").first();
    const imageUrl =
      imgEl.attr("src") || imgEl.attr("data-src") || undefined;

    results.push({
      source: "kleinanzeigen",
      sourceLabel: "Kleinanzeigen.de",
      sourceType: "bazar",
      externalId,
      title,
      description,
      url,
      imageUrl: imageUrl?.startsWith("http") ? imageUrl : undefined,
      priceRaw,
      priceCzk,
      currency,
      location: location ? `DE · ${location}` : "Německo",
      postedAt: postedAt || undefined,
    });
  });

  return results;
}

export async function scrapeKleinanzeigen(): Promise<RawListing[]> {
  const all = new Map<string, RawListing>();

  const settled = await Promise.allSettled(
    KLEINANZEIGEN_PATHS.map(async (p) => {
      const html = await fetchText(`https://www.kleinanzeigen.de${p}`, 9500, {
        "Accept-Language": "de-DE,de;q=0.9,en;q=0.6",
      });
      return parseKleinanzeigenHtml(html);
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

  if (!anySuccess && lastError) throw lastError;
  return Array.from(all.values());
}
