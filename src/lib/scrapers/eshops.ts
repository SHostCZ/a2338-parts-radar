import * as cheerio from "cheerio";
import { parsePrice } from "../classifier";
import type { RawListing } from "../types";
import { cleanWhitespace, fetchJson, fetchText } from "./http";

export const PULLEDMACPARTS_SEARCH_URL =
  "https://pulledmacparts.com/products/motherboard-touch-id-macbook-pro-m2-13-a2338";

export const REPAIRMACPARTS_SEARCH_URL =
  "https://repairmacparts.com/en/macbook-pro-13-m1-m2-2020-2022-a2338-logic-board-touch-id/";

export const REPLACEBASE_SEARCH_URL =
  "https://www.replacebase.eu/catalogsearch/result/?q=A2338+M2";

export const FIXSHOP_SEARCH_URL =
  "https://www.fixshop.cz/vyhledavani/?q=A2338";

interface ShopifyProductVariant {
  id: number | string;
  title?: string;
  price?: string;
  available?: boolean;
}

interface ShopifyProductJson {
  product?: {
    id: number | string;
    title?: string;
    handle?: string;
    body_html?: string;
    images?: Array<{ src?: string }>;
    variants?: ShopifyProductVariant[];
  };
}

/**
 * Scrapes PulledMacParts.com (EU Shopify store) for MacBook Pro 13" M2 A2338 logic boards + Touch ID.
 * Fetches all in-stock RAM/SSD variants directly from Shopify's product JSON endpoint.
 */
export async function scrapePulledMacParts(): Promise<RawListing[]> {
  const json = await fetchJson<ShopifyProductJson>(
    "https://pulledmacparts.com/products/motherboard-touch-id-macbook-pro-m2-13-a2338.json"
  );
  const product = json.product;
  if (!product) return [];

  const baseTitle = cleanWhitespace(
    product.title || "Logicboard | Motherboard + Touch ID MacBook Pro M2 13\" A2338"
  );
  const img = product.images?.[0]?.src;
  const variants = product.variants ?? [];
  const results: RawListing[] = [];

  for (const v of variants) {
    if (v.available === false) continue;
    const variantLabel = cleanWhitespace(v.title ?? "");
    const title = variantLabel ? `${baseTitle} (${variantLabel})` : baseTitle;
    const priceRaw = v.price ? `€${v.price}` : "Viz e-shop";
    const { priceCzk, currency } = parsePrice(priceRaw, "EUR");
    if (!priceCzk) continue;

    results.push({
      source: "pulledmacparts",
      sourceLabel: "Pulled Mac Parts",
      sourceType: "eshop",
      externalId: String(v.id),
      title,
      description:
        "Originální použitá základní deska MacBook Pro 13\" M2 A2338 (820-02773) včetně spárovaného Touch ID · Skladem v EU (doručení ~6,95 €).",
      url: `https://pulledmacparts.com/products/motherboard-touch-id-macbook-pro-m2-13-a2338?variant=${v.id}&currency=EUR`,
      imageUrl: img,
      priceRaw,
      priceCzk,
      currency,
      location: "EU sklad (Pulled Mac Parts)",
    });
  }

  return results;
}

/**
 * Scrapes RepairMacParts.com (EU WooCommerce store) for A2338 M2 Logic Board + Touch ID.
 */
export async function scrapeRepairMacParts(): Promise<RawListing[]> {
  const html = await fetchText(REPAIRMACPARTS_SEARCH_URL);
  const $ = cheerio.load(html);

  const title =
    cleanWhitespace($("h1.product_title, h1").first().text()) ||
    'MacBook Pro 13" M2 2022 A2338 Logic Board + Touch ID (820-02773)';
  const priceText = cleanWhitespace($(".price .amount, .woocommerce-Price-amount").first().text());
  const { priceCzk, currency } = parsePrice(priceText || "€405.40", "EUR");
  const img =
    $(".woocommerce-product-gallery__image img").first().attr("src") ||
    $('meta[property="og:image"]').attr("content");

  if (!priceCzk) return [];

  return [
    {
      source: "repairmacparts",
      sourceLabel: "Repair Mac Parts",
      sourceType: "eshop",
      externalId: "a2338-m2-board",
      title: `${title} – zvolit variantu Apple M2`,
      description:
        "Repasovaná základní deska A2338 včetně spárovaného Touch ID · Skladem v EU (na stránce e-shopu vyber procesor Apple M2, ne M1).",
      url: REPAIRMACPARTS_SEARCH_URL,
      imageUrl: img?.startsWith("http") ? img : undefined,
      priceRaw: priceText || "€405.40",
      priceCzk,
      currency,
      location: "EU sklad (Repair Mac Parts)",
    },
  ];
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

    const priceRaw = cleanWhitespace(card.find(".price").first().text());
    const { priceCzk, currency } = parsePrice(priceRaw, "EUR");
    if (!priceCzk) return;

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
    const link = card
      .find("a[href*='/']")
      .filter((_, a) => cleanWhitespace($(a).text()).length > 8)
      .first();
    const title = cleanWhitespace(
      link.text() || card.find("h2, h3, .product-name").first().text()
    );
    const href = link.attr("href");
    if (!title || !href) return;

    const url = href.startsWith("http") ? href : `https://www.fixshop.cz${href}`;
    const priceRaw = cleanWhitespace(
      card.find(".price, .product-price, [class*='price']").first().text()
    );
    const { priceCzk, currency } = parsePrice(priceRaw, "CZK");
    if (!priceCzk) return;

    const img =
      card.find("img").first().attr("data-src") ||
      card.find("img").first().attr("src");

    results.push({
      source: "fixshop",
      sourceLabel: "FixShop.cz",
      sourceType: "eshop",
      externalId:
        card.attr("data-product-id") ||
        url.split("/").filter(Boolean).pop() ||
        String(idx),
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
