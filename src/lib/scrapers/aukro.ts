import * as cheerio from "cheerio";
import { parsePrice } from "../classifier";
import type { RawListing } from "../types";
import { cleanWhitespace, DEFAULT_HEADERS, fetchText } from "./http";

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

export function parseAukroHtml(html: string): RawListing[] {
  const $ = cheerio.load(html);
  const results = new Map<string, RawListing>();

  // 1. Try JSON-LD structured data (ItemList / Product)
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).text());
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const node of list) {
        const elements = node?.itemListElement ?? [];
        if (!Array.isArray(elements)) continue;
        for (const entry of elements) {
          const item = entry?.item ?? entry;
          const title = cleanWhitespace(String(item?.name ?? ""));
          const url = String(item?.url ?? "");
          if (!title || !url) continue;
          const idMatch = url.match(/(\d{7,})/);
          const externalId = idMatch ? idMatch[1] : url;
          const priceVal = item?.offers?.price ?? item?.offers?.lowPrice;
          const priceRaw = priceVal ? `${priceVal} Kč` : "Aukce";
          const { priceCzk, currency } = parsePrice(priceRaw, "CZK");
          const img = Array.isArray(item?.image) ? item.image[0] : item?.image;

          results.set(externalId, {
            source: "aukro",
            sourceLabel: "Aukro.cz",
            sourceType: "marketplace",
            externalId,
            title,
            description: cleanWhitespace(String(item?.description ?? "")),
            url: url.startsWith("http") ? url : `https://aukro.cz${url}`,
            imageUrl: typeof img === "string" && img.startsWith("http") ? img : undefined,
            priceRaw,
            priceCzk,
            currency,
          });
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  // 2. Try Angular TransferState JSON embedded in SSR HTML
  $("script[type='application/json'], script#aukro-state").each((_, el) => {
    const raw = $(el).text();
    if (!raw || !raw.includes("itemId") || !raw.includes("itemName")) return;
    try {
      const state = JSON.parse(raw) as Record<string, unknown>;
      for (const val of Object.values(state)) {
        if (val && typeof val === "object" && "content" in (val as Record<string, unknown>)) {
          const parsed = parseAukroResponse(val as AukroResponse);
          for (const item of parsed) results.set(item.externalId, item);
        }
      }
    } catch {
      // Ignore non-matching JSON scripts
    }
  });

  // 3. Fallback DOM card parsing
  $("auk-list-card, auk-advanced-item-card, article[data-item-id], [class*='offer-card']").each(
    (_, el) => {
      const card = $(el);
      const link = card.find("a[href*='-7'], a[href*='-6'], h2 a, h3 a").first();
      const title = cleanWhitespace(link.text() || card.find("h2, h3").first().text());
      const href = link.attr("href");
      if (!title || !href) return;

      const url = href.startsWith("http") ? href : `https://aukro.cz${href}`;
      const idMatch = url.match(/(\d{7,})/);
      const externalId = card.attr("data-item-id") || (idMatch ? idMatch[1] : url);

      const priceRaw =
        cleanWhitespace(card.find("[class*='price'], .price").first().text()) || "Aukce";
      const { priceCzk, currency } = parsePrice(priceRaw, "CZK");
      const img = card.find("img").first().attr("src") || card.find("img").first().attr("data-src");

      if (!results.has(externalId)) {
        results.set(externalId, {
          source: "aukro",
          sourceLabel: "Aukro.cz",
          sourceType: "marketplace",
          externalId,
          title,
          description: "",
          url,
          imageUrl: img?.startsWith("http") ? img : undefined,
          priceRaw,
          priceCzk,
          currency,
        });
      }
    }
  );

  return Array.from(results.values());
}

async function fetchAukroQuery(query: string): Promise<RawListing[]> {
  // Attempt 1: Aukro's official POST search API
  try {
    const postRes = await fetch(
      "https://aukro.cz/backend/api/offers/search?size=60&page=0&sort=relevance:DESC",
      {
        method: "POST",
        headers: {
          ...DEFAULT_HEADERS,
          Accept: "application/json, text/plain, */*",
          "Content-Type": "application/json",
          Origin: "https://aukro.cz",
          Referer: `https://aukro.cz/vysledky-vyhledavani?text=${encodeURIComponent(query)}`,
        },
        body: JSON.stringify({
          text: query,
          fallbackItemsCount: 0,
        }),
        signal: AbortSignal.timeout(9500),
        cache: "no-store",
      }
    );

    if (postRes.ok) {
      const json = (await postRes.json()) as AukroResponse;
      const parsed = parseAukroResponse(json);
      if (parsed.length > 0) return parsed;
    }
  } catch {
    // Fall through to SSR HTML page
  }

  // Attempt 2: Public SSR search HTML page
  const htmlUrl = `https://aukro.cz/vysledky-vyhledavani?text=${encodeURIComponent(query)}`;
  const html = await fetchText(htmlUrl, 9500, {
    Referer: "https://aukro.cz/",
  });
  return parseAukroHtml(html);
}

export async function scrapeAukro(): Promise<RawListing[]> {
  const all = new Map<string, RawListing>();

  const settled = await Promise.allSettled(
    AUKRO_QUERIES.map((query) => fetchAukroQuery(query))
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
