import type { RawListing } from "../types";
import { cleanWhitespace, fetchJson } from "./http";

const SBAZAR_QUERIES = [
  "A2338",
  "MacBook Pro M2",
  "MacBook Pro 13 2022",
  "MacBook Pro 13 dily",
  "820-02773",
];

export const SBAZAR_SEARCH_URL = "https://www.sbazar.cz/hledej/A2338";

interface SbazarItem {
  id: number | string;
  name?: string;
  description?: string;
  price?: number;
  price_by_agreement?: boolean;
  seo_name?: string;
  create_date?: string;
  locality?: {
    municipality?: string;
    district?: string;
    region?: string;
  };
  images?: Array<{ url?: string }>;
  category?: {
    seo_name?: string;
  };
}

interface SbazarResponse {
  results?: SbazarItem[];
}

export function parseSbazarResponse(data: SbazarResponse): RawListing[] {
  const items = data.results ?? [];
  const listings: RawListing[] = [];

  for (const item of items) {
    if (!item.id || !item.name) continue;
    const title = cleanWhitespace(item.name);
    const description = cleanWhitespace(item.description ?? "");
    const priceCzk =
      item.price_by_agreement || typeof item.price !== "number" || item.price <= 0
        ? null
        : Math.round(item.price);
    const priceRaw = priceCzk ? `${priceCzk.toLocaleString("cs-CZ")} Kč` : "Dohodou";

    const slug = item.seo_name ? `-${item.seo_name}` : "";
    const url = `https://www.sbazar.cz/inzerat/${item.id}${slug}`;

    let imageUrl: string | undefined;
    const firstImg = item.images?.[0]?.url;
    if (firstImg) {
      imageUrl = firstImg.startsWith("//")
        ? `https:${firstImg}?fl=exf|res,400,300,1|jpg,80`
        : firstImg;
    }

    const locationParts = [
      item.locality?.municipality,
      item.locality?.district,
    ].filter(Boolean);

    listings.push({
      source: "sbazar",
      sourceLabel: "Sbazar.cz",
      sourceType: "bazar",
      externalId: String(item.id),
      title,
      description,
      url,
      imageUrl,
      priceRaw,
      priceCzk,
      currency: priceCzk ? "CZK" : null,
      location: locationParts.join(", ") || undefined,
      postedAt: item.create_date,
    });
  }

  return listings;
}

export async function scrapeSbazar(): Promise<RawListing[]> {
  const all = new Map<string, RawListing>();

  const settled = await Promise.allSettled(
    SBAZAR_QUERIES.map(async (query) => {
      const url = `https://www.sbazar.cz/api/v1/items/search?phrase=${encodeURIComponent(query)}&limit=30&offset=0`;
      const json = await fetchJson<SbazarResponse>(url);
      return parseSbazarResponse(json);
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
