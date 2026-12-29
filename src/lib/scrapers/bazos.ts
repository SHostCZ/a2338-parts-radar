import * as cheerio from "cheerio";
import { parsePrice } from "../classifier";
import type { RawListing, SourceId } from "../types";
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

const BAZOS_SK_QUERIES = [
  "A2338",
  "820-02773",
  "MacBook Pro M2",
  "MacBook Pro 13 2022",
  "MacBook Pro diely",
];

export const BAZOS_SEARCH_URL =
  "https://pc.bazos.cz/?hledat=A2338&rubriky=pc&hlokalita=&humkreis=25&cenaod=&cenado=&Submit=Hledat&order=";

export const BAZOS_SK_SEARCH_URL =
  "https://pc.bazos.sk/?hledat=A2338&rubriky=pc&hlokalita=&humkreis=25&cenaod=&cenado=&Submit=Hledat&order=";

interface BazosHostConfig {
  source: Extract<SourceId, "bazos" | "bazos_sk">;
  sourceLabel: string;
  host: string;
  defaultCurrency: "CZK" | "EUR";
  locationPrefix?: string;
}

const CZ_CONFIG: BazosHostConfig = {
  source: "bazos",
  sourceLabel: "Bazoš.cz",
  host: "https://pc.bazos.cz",
  defaultCurrency: "CZK",
};

const SK_CONFIG: BazosHostConfig = {
  source: "bazos_sk",
  sourceLabel: "Bazoš.sk",
  host: "https://pc.bazos.sk",
  defaultCurrency: "EUR",
  locationPrefix: "SK · ",
};

export function parseBazosHtml(
  html: string,
  cfg: BazosHostConfig = CZ_CONFIG
): RawListing[] {
  const $ = cheerio.load(html);
  const results: RawListing[] = [];

  $(".inzeraty.inzeratyflex").each((_, el) => {
    const card = $(el);
    const titleLink = card.find("h2.nadpis a").first();
    const title = cleanWhitespace(titleLink.text());
    const href = titleLink.attr("href");
    if (!title || !href) return;

    const url = href.startsWith("http") ? href : `${cfg.host}${href}`;
    const idMatch = url.match(/\/inzerat\/(\d+)\//);
    const externalId = idMatch ? idMatch[1] : url;

    const description = cleanWhitespace(card.find(".popis").text());
    const priceRaw =
      cleanWhitespace(card.find(".inzeratycena b").text()) || "Dohodou";
    const { priceCzk, currency } = parsePrice(priceRaw, cfg.defaultCurrency);

    const rawLocation = cleanWhitespace(
      card.find(".inzeratylok").text().replace(/\s+/g, " ")
    );
    const location = rawLocation
      ? `${cfg.locationPrefix ?? ""}${rawLocation}`
      : cfg.locationPrefix
        ? "Slovensko"
        : undefined;

    const dateRaw = cleanWhitespace(card.find(".velikost10").text()).replace(
      /^[\s-\[]+|[\s\]]+$/g,
      ""
    );

    const imgSrc = card.find("img.obrazek").attr("src");
    const imageUrl =
      imgSrc && !imgSrc.includes("nophoto")
        ? imgSrc.startsWith("http")
          ? imgSrc
          : `${cfg.host}${imgSrc}`
        : undefined;

    results.push({
      source: cfg.source,
      sourceLabel: cfg.sourceLabel,
      sourceType: "bazar",
      externalId,
      title,
      description,
      url,
      imageUrl,
      priceRaw,
      priceCzk,
      currency,
      location,
      postedAt: dateRaw || undefined,
    });
  });

  return results;
}

async function scrapeBazosHost(
  cfg: BazosHostConfig,
  queries: string[],
  withSecondPage: string[] = []
): Promise<RawListing[]> {
  const all = new Map<string, RawListing>();

  const urls: string[] = [];
  for (const query of queries) {
    urls.push(
      `${cfg.host}/?hledat=${encodeURIComponent(query)}&rubriky=pc&hlokalita=&humkreis=25&cenaod=&cenado=&Submit=Hledat&order=`
    );
    if (withSecondPage.includes(query)) {
      urls.push(
        `${cfg.host}/?hledat=${encodeURIComponent(query)}&rubriky=pc&hlokalita=&humkreis=25&cenaod=&cenado=&Submit=Hledat&order=&crz=20`
      );
    }
  }

  const settled = await Promise.allSettled(
    urls.map(async (url) => {
      const html = await fetchText(url);
      return parseBazosHtml(html, cfg);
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

export function scrapeBazos(): Promise<RawListing[]> {
  return scrapeBazosHost(CZ_CONFIG, BAZOS_QUERIES, ["A2338", "MacBook Pro M2"]);
}

export function scrapeBazosSk(): Promise<RawListing[]> {
  return scrapeBazosHost(SK_CONFIG, BAZOS_SK_QUERIES, ["A2338", "MacBook Pro M2"]);
}
