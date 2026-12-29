import * as cheerio from "cheerio";
import { parsePrice } from "../classifier";
import type { RawListing } from "../types";
import { cleanWhitespace, fetchJson, fetchText } from "./http";

export const APPLEPARTS_SEARCH_URL =
  "https://appleparts.io/search?q=820-02773";

export const IFIXIT_SEARCH_URL =
  "https://www.ifixit.com/Search?doctype=product&query=A2338+M2";

export const REPLACEBASE_SEARCH_URL =
  "https://www.replacebase.eu/catalogsearch/result/?q=A2338+M2";

export const FIXSHOP_SEARCH_URL =
  "https://www.fixshop.cz/vyhledavani/?q=A2338";

interface ShopifySuggestProduct {
  id: number | string;
  title?: string;
  url?: string;
  price?: string;
  image?: string;
  body?: string;
  available?: boolean;
}

interface ShopifySuggestResponse {
  resources?: {
    results?: {
      products?: ShopifySuggestProduct[];
    };
  };
}

interface IfixitApiResult {
  title?: string;
  display_title?: string;
  url?: string;
  summary?: string;
  image?: { standard?: string; medium?: string; thumbnail?: string };
  price?: number | string;
  dataType?: string;
  itemcode?: string;
}

interface IfixitApiResponse {
  results?: IfixitApiResult[];
}

/**
 * Scrapes iFixit official public JSON API 2.0 for A2338 / MacBook Pro 13 M2 spare parts.
 */
export async function scrapeIfixit(): Promise<RawListing[]> {
  const queries = ["A2338", "MacBook Pro 13 M2", "820-02773"];
  const all = new Map<string, RawListing>();

  const settled = await Promise.allSettled(
    queries.map(async (q) => {
      const url = `https://www.ifixit.com/api/2.0/search/${encodeURIComponent(q)}?filter=product&limit=25`;
      const json = await fetchJson<IfixitApiResponse>(url);
      const products = (json.results ?? []).filter((p) => {
        const itemUrl = p.url ?? "";
        // Strictly keep only actual iFixit spare part product pages, never Guides, Answers, News, or Device wikis
        return (
          itemUrl.includes("/Item/") ||
          itemUrl.includes("/products/") ||
          p.dataType === "product"
        );
      });
      return products.map<RawListing>((p, idx) => {
        const title = cleanWhitespace(p.display_title ?? p.title ?? "");
        const rawPrice =
          typeof p.price === "number"
            ? `$${p.price}`
            : typeof p.price === "string" && p.price.trim()
              ? p.price
              : "Viz e-shop";
        const { priceCzk, currency } = parsePrice(rawPrice, "USD");
        const itemUrl = p.url || IFIXIT_SEARCH_URL;

        return {
          source: "ifixit",
          sourceLabel: "iFixit",
          sourceType: "eshop",
          externalId: p.itemcode || itemUrl.split("/").pop() || `${q}-${idx}`,
          title,
          description: cleanWhitespace(p.summary ?? "Originální náhradní díl iFixit"),
          url: itemUrl,
          imageUrl: p.image?.standard || p.image?.medium || p.image?.thumbnail,
          priceRaw: rawPrice,
          priceCzk,
          currency,
          location: "iFixit (EU / doručuje do ČR)",
        };
      });
    })
  );

  let anySuccess = false;
  let lastError: unknown;
  for (const res of settled) {
    if (res.status === "fulfilled") {
      anySuccess = true;
      for (const item of res.value) {
        if (item.title) all.set(item.externalId, item);
      }
    } else {
      lastError = res.reason;
    }
  }

  if (!anySuccess && lastError) throw lastError;
  return Array.from(all.values());
}

/**
 * Scrapes ReplaceBase EU for A2338 / M2 parts.
 */
export async function scrapeReplaceBase(): Promise<RawListing[]> {
  const html = await fetchText(REPLACEBASE_SEARCH_URL);
  const $ = cheerio.load(html);
  const results: RawListing[] = [];

  $(".product-item, .item.product").each((idx, el) => {
    const card = $(el);
    const link = card.find("a.product-item-link, h2 a").first();
    const title = cleanWhitespace(link.text());
    const url = link.attr("href");
    if (!title || !url) return;

    const priceRaw =
      cleanWhitespace(card.find(".price").first().text()) || "Neuvedeno";
    const { priceCzk, currency } = parsePrice(priceRaw, "EUR");
    const img = card.find("img.product-image-photo, img").first().attr("src");
    const externalId =
      card.find("[data-product-id]").attr("data-product-id") ||
      url.split("/").filter(Boolean).pop() ||
      String(idx);

    results.push({
      source: "replacebase",
      sourceLabel: "ReplaceBase EU",
      sourceType: "eshop",
      externalId,
      title,
      description: "E-shop s náhradními díly Apple (EU)",
      url,
      imageUrl: img?.startsWith("http") ? img : undefined,
      priceRaw,
      priceCzk,
      currency,
      location: "EU (ReplaceBase)",
    });
  });

  return results;
}

/**
 * Scrapes FixShop.cz (Czech spare parts e-shop) for A2338 parts.
 */
export async function scrapeFixShop(): Promise<RawListing[]> {
  const html = await fetchText(FIXSHOP_SEARCH_URL);
  const $ = cheerio.load(html);
  const results: RawListing[] = [];

  $(".product, .product-card, .product-item, article[data-product-id]").each((idx, el) => {
    const card = $(el);
    const link = card.find("a[href*='/']").filter((_, a) => cleanWhitespace($(a).text()).length > 8).first();
    const title = cleanWhitespace(link.text() || card.find("h2, h3, .product-name").first().text());
    const href = link.attr("href");
    if (!title || !href) return;

    const url = href.startsWith("http") ? href : `https://www.fixshop.cz${href}`;
    const priceRaw =
      cleanWhitespace(card.find(".price, .product-price, [class*='price']").first().text()) ||
      "Neuvedeno";
    const { priceCzk, currency } = parsePrice(priceRaw, "CZK");
    const img = card.find("img").first().attr("data-src") || card.find("img").first().attr("src");

    results.push({
      source: "fixshop",
      sourceLabel: "FixShop.cz",
      sourceType: "eshop",
      externalId: card.attr("data-product-id") || url.split("/").filter(Boolean).pop() || String(idx),
      title,
      description: "Český e-shop s náhradními díly",
      url,
      imageUrl: img?.startsWith("http") ? img : undefined,
      priceRaw,
      priceCzk,
      currency,
      location: "ČR (FixShop.cz)",
    });
  });

  return results;
}

/**
 * Scrapes AppleParts.io (specialist in genuine Apple logic boards, Shopify storefront).
 */
export async function scrapeAppleParts(): Promise<RawListing[]> {
  const queries = ["820-02773", "A2338 M2", "A2338 logic board"];
  const all = new Map<string, RawListing>();

  const settled = await Promise.allSettled(
    queries.map(async (q) => {
      const url = `https://appleparts.io/search/suggest.json?q=${encodeURIComponent(q)}&resources[type]=product&resources[limit]=20`;
      const json = await fetchJson<ShopifySuggestResponse>(url);
      const products = json.resources?.results?.products ?? [];
      return products.map<RawListing>((p) => {
        const priceRaw = p.price ? `$${p.price}` : "Neuvedeno";
        const { priceCzk, currency } = parsePrice(priceRaw, "USD");
        const itemUrl = p.url
          ? p.url.startsWith("http")
            ? p.url
            : `https://appleparts.io${p.url}`
          : APPLEPARTS_SEARCH_URL;

        return {
          source: "appleparts",
          sourceLabel: "AppleParts.io",
          sourceType: "eshop",
          externalId: String(p.id),
          title: cleanWhitespace(p.title ?? ""),
          description: cleanWhitespace((p.body ?? "").replace(/<[^>]+>/g, " ")).slice(0, 260),
          url: itemUrl,
          imageUrl: p.image || undefined,
          priceRaw,
          priceCzk,
          currency,
          location: "AppleParts.io (doručuje do ČR)",
        };
      });
    })
  );

  let anySuccess = false;
  let lastError: unknown;
  for (const res of settled) {
    if (res.status === "fulfilled") {
      anySuccess = true;
      for (const item of res.value) {
        if (item.title) all.set(item.externalId, item);
      }
    } else {
      lastError = res.reason;
    }
  }

  if (!anySuccess && lastError) throw lastError;
  return Array.from(all.values());
}
