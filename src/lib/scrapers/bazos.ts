import * as cheerio from "cheerio";
import { parsePrice } from "../classifier";
import type { RawListing } from "../types";
import { cleanWhitespace, fetchText } from "./http";

const BAZOS_QUERIES = [
  "A2338",
  "820-02773",
  "MacBook Pro M2",
  "MacBook Pro 13 2022",
  "MacBook Pro M2 dily",
  "MacBook Pro 13 dily",
  "MacBook Pro nefunkcni",
];

export const BAZOS_SEARCH_URL =
  "https://pc.bazos.cz/?hledat=A2338&rubriky=pc&hlokalita=&humkreis=25&cenaod=&cenado=&Submit=Hledat&order=";

export function parseBazosHtml(html: string): RawListing[] {
  const $ = cheerio.load(html);
  const results: RawListing[] = [];

  $(".inzeraty.inzeratyflex").each((_, el) => {
    const card = $(el);
    const titleLink = card.find("h2.nadpis a").first();
    const title = cleanWhitespace(titleLink.text());
    const href = titleLink.attr("href");
    if (!title || !href) return;

    const url = href.startsWith("http") ? href : `https://pc.bazos.cz${href}`;
    const idMatch = url.match(/\/inzerat\/(\d+)\//);
    const externalId = idMatch ? idMatch[1] : url;

    const description = cleanWhitespace(card.find(".popis").text());
    const priceRaw = cleanWhitespace(card.find(".inzeratycena b").text()) || "Dohodou";
    const { priceCzk, currency } = parsePrice(priceRaw, "CZK");

    const location = cleanWhitespace(card.find(".inzeratylok").text().replace(/\s+/g, " "));
    const dateRaw = cleanWhitespace(card.find(".velikost10").text()).replace(/^[\s-\[]+|[\s\]]+$/g, "");

    const imgSrc = card.find("img.obrazek").attr("src");
    const imageUrl =
      imgSrc && !imgSrc.includes("nophoto")
        ? imgSrc.startsWith("http")
          ? imgSrc
          : `https://pc.bazos.cz${imgSrc}`
        : undefined;

    results.push({
      source: "bazos",
      sourceLabel: "Bazoš.cz",
      sourceType: "bazar",
      externalId,
      title,
      description,
      url,
      imageUrl,
      priceRaw,
      priceCzk,
      currency,
      location: location || undefined,
      postedAt: dateRaw || undefined,
    });
  });

  return results;
}

export async function scrapeBazos(): Promise<RawListing[]> {
  const all = new Map<string, RawListing>();

  const settled = await Promise.allSettled(
    BAZOS_QUERIES.map(async (query) => {
      const url = `https://pc.bazos.cz/?hledat=${encodeURIComponent(query)}&rubriky=pc&hlokalita=&humkreis=25&cenaod=&cenado=&Submit=Hledat&order=`;
      const html = await fetchText(url);
      return parseBazosHtml(html);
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
