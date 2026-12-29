import { parsePrice } from "../classifier";
import type { RawListing } from "../types";
import { cleanWhitespace, fetchJson } from "./http";

const AUKRO_QUERIES = [
  "A2338",
  "MacBook Pro M2",
  "MacBook Pro 13 2022",
  "820-02773",
  "MacBook Pro dily",
];

export const AUKRO_SEARCH_URL = "https://aukro.cz/vysledky-vyhledavani?text=A2338";

interface AukroOffer {
  itemId?: number | string;
  itemName?: string;
  seoUrl?: string;
  price?: number;
  buyNowPrice?: number;
  priceWithCurrency?: { amount?: number; currency?: string };
  titleImageUrl?: string;
  images?: { lists?: { small?: Array<{ url?: string }> } };
  location?: string;
  endingTime?: string;
  startingTime?: string;
  attributes?: Array<{ attributeName?: string; attributeValue?: string }>;
}

interface AukroResponse {
  content?: AukroOffer[];
}

export function parseAukroResponse(data: AukroResponse): RawListing[] {
  const offers = data.content ?? [];
  const results: RawListing[] = [];

  for (const offer of offers) {
    if (!offer.itemId || !offer.itemName) continue;
    const title = cleanWhitespace(offer.itemName);
    const amount =
      offer.buyNowPrice ?? offer.price ?? offer.priceWithCurrency?.amount ?? null;
    const priceRaw =
      typeof amount === "number" && amount > 0
        ? `${Math.round(amount).toLocaleString("cs-CZ")} Kč`
        : "Aukce";
    const { priceCzk, currency } = parsePrice(priceRaw, "CZK");

    const url = offer.seoUrl
      ? offer.seoUrl.startsWith("http")
        ? offer.seoUrl
        : `https://aukro.cz/${offer.seoUrl.replace(/^\//, "")}`
      : `https://aukro.cz/nabidka-${offer.itemId}`;

    const imageUrl =
      offer.titleImageUrl ?? offer.images?.lists?.small?.[0]?.url ?? undefined;

    const attrs = (offer.attributes ?? [])
      .map((a) => `${a.attributeName ?? ""}: ${a.attributeValue ?? ""}`.trim())
      .filter(Boolean)
      .join(" · ");

    results.push({
      source: "aukro",
      sourceLabel: "Aukro.cz",
      sourceType: "marketplace",
      externalId: String(offer.itemId),
      title,
      description: attrs,
      url,
      imageUrl,
      priceRaw,
      priceCzk,
      currency,
      location: offer.location || undefined,
      postedAt: offer.startingTime || offer.endingTime,
    });
  }

  return results;
}

export async function scrapeAukro(): Promise<RawListing[]> {
  const all = new Map<string, RawListing>();

  const settled = await Promise.allSettled(
    AUKRO_QUERIES.map(async (query) => {
      const url = `https://aukro.cz/backend/api/offers/search?text=${encodeURIComponent(query)}&size=30&page=0&sort=relevance:DESC`;
      const json = await fetchJson<AukroResponse>(url, 9500, {
        Origin: "https://aukro.cz",
        Referer: "https://aukro.cz/",
      });
      return parseAukroResponse(json);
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
