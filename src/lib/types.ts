export type SourceId =
  | "bazos"
  | "bazos_sk"
  | "sbazar"
  | "aukro"
  | "ebay_de"
  | "ebay_uk"
  | "ebay_com"
  | "kleinanzeigen"
  | "marktplaats"
  | "pulledmacparts"
  | "repairmacparts"
  | "avenuemac"
  | "placedumac"
  | "aliexpress"
  | "appleparts"
  | "ifixit"
  | "replacebase"
  | "fixshop";

export type SourceType = "bazar" | "marketplace" | "eshop";

export type ChipGeneration = "M2" | "M1" | "A2338_UNKNOWN";

export type ListingCategory =
  | "logic_board"
  | "broken_macbook"
  | "donor_parts"
  | "working_macbook"
  | "other_part";

export type WarningFlag =
  | "icloud_lock"
  | "mdm_lock"
  | "no_touch_id"
  | "m1_mismatch"
  | "liquid_damage";

export type PositiveFlag =
  | "m2_confirmed"
  | "with_touch_id"
  | "tested_working"
  | "unlocked";

export interface ListingSpecs {
  ram?: string;
  ssd?: string;
  boardCode?: string;
}

export interface RawListing {
  source: SourceId;
  sourceLabel: string;
  sourceType: SourceType;
  externalId: string;
  title: string;
  description: string;
  url: string;
  imageUrl?: string;
  priceRaw: string;
  priceCzk: number | null;
  currency: "CZK" | "EUR" | "USD" | "GBP" | "PLN" | null;
  location?: string;
  postedAt?: string;
}

export interface Listing extends RawListing {
  id: string;
  chip: ChipGeneration;
  category: ListingCategory;
  warnings: WarningFlag[];
  positives: PositiveFlag[];
  specs: ListingSpecs;
  relevanceScore: number;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface SourceStatus {
  source: SourceId;
  label: string;
  type: SourceType;
  ok: boolean;
  count: number;
  durationMs: number;
  error?: string;
  searchUrl: string;
}

export interface ScanSnapshot {
  updatedAt: string;
  sources: SourceStatus[];
  listings: Listing[];
  seenIds: string[];
}

export interface ExternalPortalLink {
  id: string;
  name: string;
  region: string;
  type: SourceType;
  description: string;
  url: string;
}

export interface UserPreferences {
  user_id: string;
  email: string;
  notify_new_listings: boolean;
  notify_removed_favorites: boolean;
  notify_include_m1: boolean;
  notify_max_price_czk: number | null;
}

export interface SavedFavoriteRecord {
  user_id: string;
  listing_id: string;
  source: string;
  source_label: string;
  title: string;
  url: string;
  price_raw: string;
  price_czk: number | null;
  image_url: string | null;
  note: string;
  is_active: boolean;
  missing_count: number;
  last_seen_at: string;
  removed_at: string | null;
  removed_notified_at: string | null;
}

export interface SubscriberSettings {
  email: string;
  welcomed: boolean;
  notifyNew: boolean;
  notifyRemoved: boolean;
  notifyDaily: boolean;
  onlyBrokenAndBoards: boolean;
  includeM1: boolean;
  maxPriceCzk: number | null;
}

export interface SubscribersFile {
  emails: SubscriberSettings[];
  lastDailyDigestDate: string;
}
