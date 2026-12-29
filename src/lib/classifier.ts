import type {
  ChipGeneration,
  Listing,
  ListingCategory,
  ListingSpecs,
  PositiveFlag,
  RawListing,
  WarningFlag,
} from "./types";

const CURRENCY_RATES_TO_CZK: Record<string, number> = {
  CZK: 1,
  EUR: 25.2,
  USD: 23.5,
  GBP: 29.8,
  PLN: 5.9,
};

/**
 * Normalizes Czech/EU/US price strings into numeric CZK value.
 */
export function parsePrice(
  priceRaw: string,
  defaultCurrency: "CZK" | "EUR" | "USD" | "GBP" | "PLN" = "CZK"
): {
  priceCzk: number | null;
  currency: "CZK" | "EUR" | "USD" | "GBP" | "PLN" | null;
} {
  if (!priceRaw) return { priceCzk: null, currency: null };
  const cleaned = priceRaw.replace(/\u00a0/g, " ").trim();
  const lower = cleaned.toLowerCase();

  if (
    !cleaned ||
    lower.includes("dohodou") ||
    lower.includes("nabídněte") ||
    lower.includes("zdarma") ||
    lower.includes("v textu")
  ) {
    return { priceCzk: null, currency: null };
  }

  let currency: "CZK" | "EUR" | "USD" | "GBP" | "PLN" = defaultCurrency;
  if (lower.includes("kč") || lower.includes("czk")) currency = "CZK";
  else if (cleaned.includes("€") || lower.includes("eur")) currency = "EUR";
  else if (cleaned.includes("£") || lower.includes("gbp")) currency = "GBP";
  else if (cleaned.includes("$") || lower.includes("usd")) currency = "USD";
  else if (lower.includes("zł") || lower.includes("pln")) currency = "PLN";

  // Match first price number (avoid picking up range max or shipping)
  const match = cleaned.match(/(\d[\d\s.,]*\d|\d)/);
  if (!match) return { priceCzk: null, currency: null };

  let numStr = match[1].replace(/\s+/g, "");
  // Handle European vs US separators:
  // "12.500,00" -> "12500.00", "349,99" -> "349.99", "1,299.00" -> "1299.00", "12.500" -> "12500"
  if (numStr.includes(",") && numStr.includes(".")) {
    if (numStr.lastIndexOf(",") > numStr.lastIndexOf(".")) {
      numStr = numStr.replace(/\./g, "").replace(",", ".");
    } else {
      numStr = numStr.replace(/,/g, "");
    }
  } else if (numStr.includes(",")) {
    const parts = numStr.split(",");
    if (parts[parts.length - 1].length <= 2) {
      numStr = numStr.replace(",", ".");
    } else {
      numStr = numStr.replace(/,/g, "");
    }
  } else if (numStr.includes(".")) {
    const parts = numStr.split(".");
    if (parts[parts.length - 1].length === 3 && parts.length >= 2) {
      numStr = numStr.replace(/\./g, "");
    }
  }

  const value = Number.parseFloat(numStr);
  if (!Number.isFinite(value) || value <= 0) {
    return { priceCzk: null, currency: null };
  }

  const rate = CURRENCY_RATES_TO_CZK[currency] ?? 1;
  return {
    priceCzk: Math.round(value * rate),
    currency,
  };
}

/**
 * Removes accents for diacritic-insensitive matching on Czech listings.
 */
function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

const NOISE_ACCESSORY_PATTERNS = [
  /\b(pouzdro|obal|kryt|folie|sklo|tvrzene sklo|bra[sš]na|batoh|case|sleeve|cover|shell|skin|sticker|nalepka)\b/i,
  /\b(nabijecka|adapter|kabel|usb-c cable|magsafe|charger|power adapter|hub|redukce|dock)\b/i,
  /\b(sroubek|sroubky|screws|no[zž]i[cč]ky|rubber feet|samolepky|pasty)\b/i,
];

const M2_STRONG_PATTERNS = [
  /820[\s-]?02773/i,
  /\bemc\s*8162\b/i,
  /\b(mneh3|mnej3|mnep3|mneq3|z16r|z16s)\b/i,
  /\bmacbook\s*pro\s*(13|13\.3)?["”']?\s*m2\b/i,
  /\bm2\s*(pro\s*)?(13|a2338)\b/i,
  /\ba2338\b.*\bm2\b/i,
  /\bm2\b.*\ba2338\b/i,
  /\b2022\b.*\ba2338\b/i,
  /\ba2338\b.*\b2022\b/i,
];

const M1_STRONG_PATTERNS = [
  /820[\s-]?02020/i,
  /\bemc\s*3578\b/i,
  /\b(myd83|myd92|myda2|mydc2|z11b|z11c)\b/i,
  /\bmacbook\s*pro\s*(13|13\.3)?["”']?\s*m1\b/i,
  /\bm1\s*(13|a2338)\b/i,
  /\ba2338\b.*\bm1\b/i,
  /\bm1\b.*\ba2338\b/i,
  /\b2020\b.*\ba2338\b/i,
  /\ba2338\b.*\b2020\b/i,
];

const LOGIC_BOARD_PATTERNS = [
  /820[\s-]?02773/i,
  /820[\s-]?02020/i,
  /\b(logic\s*board|motherboard|mainboard|mlb|zakladni\s*desk[auy]|zakladovk[auy]|zakladni\s*plosn|deska\s+a2338|mb\s+a2338)\b/i,
];

const BROKEN_MACBOOK_PATTERNS = [
  /\b(nefunkcni|na\s*dily|na\s*nahradni\s*dily|poskozen[eyaiu]|rozbit[eyaiu]|praskl[eyaiu]|vadn[eyaiu]|defekt|bastler|for\s*parts|not\s*working|broken|damaged|cracked|no\s*power|dead|donor|bez\s*displeje|vadny\s*displej|rozbity\s*displej|praskly\s*displej|nejde\s*zapnout)\b/i,
];

const OTHER_PART_PATTERNS = [
  /\b(displej|display|lcd|screen|baterie|battery|klavesnice|keyboard|trackpad|touchpad|topcase|top\s*case|bottom\s*case|spodni\s*kryt|ventilator|fan|reproduktor|speaker|pant|hinge|flex|touchbar|touch\s*bar|kamera|webcam|heatsink|chladic|palmrest|sasi|chassis)\b/i,
];

const NOISE_TITLE_PREFIX_PATTERNS = [
  /^\s*(pouzdro|obal|kryt|folie|tvrzene\s*sklo|brasna|batoh|case|sleeve|cover|shell|skin|sticker|nalepka|nabijecka|adapter|kabel|charger|power\s*adapter|hub|redukce|dock)\b/i,
  /\b(pouzdro\s+na|obal\s+na|kryt\s+na|folie\s+na|sklo\s+na|sleeve\s+for|case\s+for|cover\s+for|charger\s+for|nabijecka\s+pro|adapter\s+pro)\b/i,
];

/**
 * Checks whether a raw listing is relevant to MacBook Pro 13" A2338 / M2 parts or donor units.
 * Key insight: Plain "M2" MacBook Pro (excluding M2 Pro / M2 Max / 14" / 16" / Air) IS always the 13" A2338!
 */
export function isRelevantListing(raw: RawListing): boolean {
  const titleFolded = fold(raw.title);
  const combined = fold(`${raw.title} ${raw.description}`);

  // Exclude "Wanted / Buying" ads (Suche / Gesuch / Koupím)
  if (/^\s*(suche|gesuch|koupim|shanim|poptavam)\b/i.test(titleFolded)) {
    return false;
  }

  const explicitA2338 =
    combined.includes("a2338") ||
    /820[\s-]?(?:02773|02020)/.test(combined) ||
    combined.includes("emc 8162") ||
    /\b(mneh3|mnej3|mnep3|mneq3)\b/.test(combined);

  const isPlainM2Pro =
    /macbook\s*pro/.test(combined) &&
    /\bm2\b/.test(combined) &&
    !/\bm2\s*(pro|max|ultra)\b/.test(combined);

  const isPro13Year2022 =
    /macbook\s*pro/.test(combined) &&
    (/\b13\b/.test(combined) || combined.includes('13"') || combined.includes("13,3") || combined.includes("13.3")) &&
    /\b2022\b/.test(combined);

  const isBrokenMacBookPro13 =
    /macbook\s*pro/.test(combined) &&
    (/\b13\b/.test(combined) || combined.includes('13"')) &&
    BROKEN_MACBOOK_PATTERNS.some((re) => re.test(combined)) &&
    !/\b(2009|2010|2011|2012|2013|2014|2015|2016|2017|2018|2019|intel|i5|i7|a1278|a1398|a1425|a1502|a1706|a1708|a1989|a2159|a2251|a2289)\b/.test(
      combined
    );

  if (!explicitA2338 && !isPlainM2Pro && !isPro13Year2022 && !isBrokenMacBookPro13) {
    return false;
  }

  // Exclude unrelated MacBook Air or 14"/15"/16" models if A2338 / 820-02773 is NOT explicitly mentioned
  if (!explicitA2338) {
    if (
      /\b(air|a2681|a2337|a2442|a2485|a2779|a2780|a2918|a2992|14"|15"|16"|14\s*palc|16\s*palc|14\.2|16\.2)\b/.test(
        combined
      )
    ) {
      return false;
    }
  }

  // Filter out pure accessories (cases, sleeves, chargers, films) unless it also mentions logic board / broken MacBook
  const isLogicBoard = LOGIC_BOARD_PATTERNS.some((re) => re.test(combined));
  const isBroken = BROKEN_MACBOOK_PATTERNS.some((re) => re.test(combined));
  if (!isLogicBoard && !isBroken) {
    if (
      NOISE_TITLE_PREFIX_PATTERNS.some((re) => re.test(titleFolded)) ||
      NOISE_ACCESSORY_PATTERNS.some((re) => re.test(titleFolded))
    ) {
      return false;
    }
  }

  return true;
}

export function detectChip(text: string): ChipGeneration {
  const folded = fold(text);
  const isM2 = M2_STRONG_PATTERNS.some((re) => re.test(folded));
  const isM1 = M1_STRONG_PATTERNS.some((re) => re.test(folded));

  if (isM2 && !isM1) return "M2";
  if (isM1 && !isM2) return "M1";
  // If both mentioned (e.g. "pasuje na A2338 M1 / M2" for a display or housing)
  if (isM2 && isM1) {
    if (/820[\s-]?02773/.test(folded)) return "M2";
    if (/820[\s-]?02020/.test(folded)) return "M1";
    return "A2338_UNKNOWN";
  }
  return "A2338_UNKNOWN";
}

export function detectCategory(title: string, description: string): ListingCategory {
  const titleFolded = fold(title);
  const fullFolded = fold(`${title} ${description}`);

  if (LOGIC_BOARD_PATTERNS.some((re) => re.test(titleFolded))) {
    return "logic_board";
  }

  const isOtherPartInTitle = OTHER_PART_PATTERNS.some((re) => re.test(titleFolded));
  const isBroken = BROKEN_MACBOOK_PATTERNS.some((re) => re.test(fullFolded));
  const isBrokenDisplayLaptop =
    /\b(rozbit[eyaiu]\s*displej|praskl[eyaiu]\s*displej|vadn[eyaiu]\s*displej|bez\s*displeje|cracked\s*screen|broken\s*screen|broken\s*lcd|display\s*defekt)\b/.test(
      titleFolded
    );

  if (isBrokenDisplayLaptop) {
    return "broken_macbook";
  }

  if (LOGIC_BOARD_PATTERNS.some((re) => re.test(fullFolded)) && !isOtherPartInTitle) {
    return "logic_board";
  }

  if (isOtherPartInTitle && !/\b(macbook\s*pro.*na\s*dily|cely\s*na\s*dily)\b/.test(titleFolded)) {
    return "other_part";
  }

  if (isBroken) {
    return "broken_macbook";
  }

  if (/\b(dily|nahradni\s*dily|parts|spare)\b/.test(titleFolded)) {
    return "donor_parts";
  }

  return "working_macbook";
}

export function extractSpecs(text: string): ListingSpecs {
  const folded = fold(text);
  const specs: ListingSpecs = {};

  const boardMatch = text.match(/\b(820[\s-]?(?:02773|02020)(?:-[A-Z0-9]+)?)\b/i);
  if (boardMatch) {
    specs.boardCode = boardMatch[1].toUpperCase().replace(/\s+/g, "-");
  }

  const ramMatch = folded.match(/\b(8|16|24)\s*gb\s*(ram|unified|pamet)?\b/);
  if (ramMatch) {
    specs.ram = `${ramMatch[1]} GB`;
  }

  const ssdMatch = folded.match(/\b(256|512)\s*gb\b|\b(1|2)\s*tb\b/);
  if (ssdMatch) {
    if (ssdMatch[1]) specs.ssd = `${ssdMatch[1]} GB`;
    else if (ssdMatch[2]) specs.ssd = `${ssdMatch[2]} TB`;
  }

  return specs;
}

export function classifyListing(
  raw: RawListing,
  nowIso: string = new Date().toISOString(),
  existingFirstSeen?: string
): Listing {
  const fullText = `${raw.title} ${raw.description}`;
  const folded = fold(fullText);

  const chip = detectChip(fullText);
  const category = detectCategory(raw.title, raw.description);
  const specs = extractSpecs(fullText);

  const warnings: WarningFlag[] = [];
  const positives: PositiveFlag[] = [];

  if (chip === "M2") {
    positives.push("m2_confirmed");
  } else if (chip === "M1") {
    warnings.push("m1_mismatch");
  }

  // iCloud / Activation lock check (avoid false positive on "bez iCloudu" / "no iCloud")
  const hasExplicitUnlocked =
    /\b(bez\s*icloudu|no\s*icloud|icloud\s*(off|free|clean|unlocked)|fmi\s*off|odhlaseny|cisty\s*icloud|unlocked|clean\s*esn)\b/i.test(
      folded
    );
  const hasIcloudLock =
    !hasExplicitUnlocked &&
    /\b(icloud|activation\s*lock|zamceny|uzamceny|blokovany|fmi\s*on|locked|heslo\s*icloud|lost\s*mode)\b/i.test(
      folded
    );

  if (hasExplicitUnlocked) positives.push("unlocked");
  if (hasIcloudLock) warnings.push("icloud_lock");

  // MDM check
  if (/\b(mdm|remote\s*management|firemni\s*profil|dep\s*lock|enrolled)\b/i.test(folded)) {
    warnings.push("mdm_lock");
  }

  // Touch ID check
  if (/\b(bez\s*touch\s*id|no\s*touch\s*id|without\s*touch\s*id)\b/i.test(folded)) {
    warnings.push("no_touch_id");
  } else if (/\b(s\s*touch\s*id|with\s*touch\s*id|vcetne\s*touch\s*id|touch\s*id\s*(included|paired|sparovan))\b/i.test(folded)) {
    positives.push("with_touch_id");
  }

  // Liquid damage check
  if (/\b(polit[eyaiu]|vytopen[eyaiu]|politi|oxidac[ei]|liquid\s*damage|water\s*damage|wasserschaden|koroze)/i.test(folded)) {
    warnings.push("liquid_damage");
  }

  // Tested working board check
  if (
    category === "logic_board" &&
    /\b(otestovan|funkcni|100%|tested|working|gepruft|plne\s*funkcni)/i.test(folded)
  ) {
    positives.push("tested_working");
  }

  // Relevance score (0 - 100) tailored specifically for replacing an A2338 M2 motherboard
  let score = 45;

  if (category === "logic_board") score += 32;
  else if (category === "broken_macbook") score += 26;
  else if (category === "donor_parts") score += 16;
  else if (category === "working_macbook") score += 8;
  else if (category === "other_part") score -= 18;

  if (chip === "M2") score += 20;
  else if (chip === "M1") score -= 35;

  if (specs.boardCode?.includes("820-02773")) score += 15;
  if (positives.includes("with_touch_id")) score += 8;
  if (positives.includes("tested_working")) score += 8;
  if (positives.includes("unlocked")) score += 5;

  if (warnings.includes("icloud_lock")) score -= 22;
  if (warnings.includes("mdm_lock")) score -= 18;
  if (warnings.includes("liquid_damage")) score -= 12;

  // Bonus if broken MacBook has only broken display (meaning motherboard is likely healthy!)
  if (
    category === "broken_macbook" &&
    /\b(rozbit[eyaiu]\s*displej|praskl[eyaiu]\s*displej|vadn[eyaiu]\s*displej|cracked\s*screen|broken\s*screen|broken\s*lcd|display\s*defekt)/i.test(
      folded
    )
  ) {
    score += 12;
  }

  const relevanceScore = Math.max(0, Math.min(100, Math.round(score)));
  const id = `${raw.source}:${raw.externalId}`;

  return {
    ...raw,
    id,
    chip,
    category,
    warnings,
    positives,
    specs,
    relevanceScore,
    firstSeenAt: existingFirstSeen ?? nowIso,
    lastSeenAt: nowIso,
  };
}
