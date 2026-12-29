import assert from "node:assert/strict";
import { classifyListing, isRelevantListing, parsePrice } from "../src/lib/classifier";
import { parseAukroResponse } from "../src/lib/scrapers/aukro";
import { parseBazosHtml } from "../src/lib/scrapers/bazos";
import { parseEbayHtml } from "../src/lib/scrapers/ebay";
import { parseSbazarResponse } from "../src/lib/scrapers/sbazar";
import type { RawListing } from "../src/lib/types";

// 1. Price parsing
assert.equal(parsePrice("8 500 Kč", "CZK").priceCzk, 8500);
assert.equal(parsePrice("Dohodou", "CZK").priceCzk, null);
assert.equal(parsePrice("EUR 349,99", "EUR").currency, "EUR");
assert.equal(parsePrice("$420.00", "USD").currency, "USD");
assert.ok((parsePrice("€300", "EUR").priceCzk ?? 0) > 7000);

// 2. Classifier & relevance filtering
const m2Board: RawListing = {
  source: "ebay_de",
  sourceLabel: "eBay.de",
  sourceType: "marketplace",
  externalId: "12345",
  title: "Apple MacBook Pro 13 A2338 M2 2022 Logic Board 820-02773 16GB 512GB with Touch ID tested",
  description: "Original tested working board, FMI OFF, unlocked",
  url: "https://www.ebay.de/itm/12345",
  priceRaw: "€399.00",
  priceCzk: 10055,
  currency: "EUR",
};

assert.equal(isRelevantListing(m2Board), true);
const classifiedM2 = classifyListing(m2Board);
assert.equal(classifiedM2.chip, "M2");
assert.equal(classifiedM2.category, "logic_board");
assert.equal(classifiedM2.specs.boardCode, "820-02773");
assert.equal(classifiedM2.specs.ram, "16 GB");
assert.equal(classifiedM2.specs.ssd, "512 GB");
assert.ok(classifiedM2.positives.includes("m2_confirmed"));
assert.ok(classifiedM2.positives.includes("with_touch_id"));
assert.ok(classifiedM2.positives.includes("tested_working"));
assert.ok(classifiedM2.positives.includes("unlocked"));
assert.equal(classifiedM2.warnings.length, 0);
assert.ok(classifiedM2.relevanceScore >= 90);

const m1Broken: RawListing = {
  source: "bazos",
  sourceLabel: "Bazoš.cz",
  sourceType: "bazar",
  externalId: "999",
  title: "MacBook Pro 13 A2338 M1 2020 na díly - iCloud zamčený",
  description: "Polité, deska 820-02020, bez Touch ID",
  url: "https://pc.bazos.cz/inzerat/999/test.php",
  priceRaw: "4 500 Kč",
  priceCzk: 4500,
  currency: "CZK",
};

assert.equal(isRelevantListing(m1Broken), true);
const classifiedM1 = classifyListing(m1Broken);
assert.equal(classifiedM1.chip, "M1");
assert.ok(classifiedM1.warnings.includes("m1_mismatch"));
assert.ok(classifiedM1.warnings.includes("icloud_lock"));
assert.ok(classifiedM1.warnings.includes("no_touch_id"));
assert.ok(classifiedM1.warnings.includes("liquid_damage"));

const sleeveNoise: RawListing = {
  source: "aukro",
  sourceLabel: "Aukro.cz",
  sourceType: "marketplace",
  externalId: "777",
  title: "Ochranné pouzdro obal pro MacBook Pro 13 A2338 M2",
  description: "Nový kryt",
  url: "https://aukro.cz/nabidka-777",
  priceRaw: "399 Kč",
  priceCzk: 399,
  currency: "CZK",
};
assert.equal(isRelevantListing(sleeveNoise), false);

// 3. Scraper HTML/JSON parsers
const bazosSample = `
  <div class="inzeraty inzeratyflex">
    <div class="inzeratynadpis">
      <a href="/inzerat/198765432/macbook-pro-a2338-m2.php"><img class="obrazek" src="https://www.bazos.cz/img/1t/432/198765432.jpg" /></a>
      <h2 class="nadpis"><a href="/inzerat/198765432/macbook-pro-a2338-m2.php">MacBook Pro 13 M2 A2338 rozbitý displej</a></h2>
      <span class="velikost10"> - [29.12. 2026]</span>
      <div class="popis">Plně funkční základní deska 8GB 256GB, bez iCloudu, jen prasklý LCD.</div>
    </div>
    <div class="inzeratycena"><b>7 900 Kč</b></div>
    <div class="inzeratylok">Praha 4<br>140 00</div>
  </div>
`;
const bazosParsed = parseBazosHtml(bazosSample);
assert.equal(bazosParsed.length, 1);
assert.equal(bazosParsed[0].externalId, "198765432");
assert.equal(bazosParsed[0].priceCzk, 7900);
assert.equal(classifyListing(bazosParsed[0]).category, "broken_macbook");

const sbazarParsed = parseSbazarResponse({
  results: [
    {
      id: 554433,
      name: "MacBook Pro 13 M2 A2338 na díly",
      description: "Vadný displej, deska OK",
      price: 8200,
      seo_name: "macbook-pro-13-m2-a2338",
      locality: { municipality: "Brno" },
    },
  ],
});
assert.equal(sbazarParsed.length, 1);
assert.equal(sbazarParsed[0].priceCzk, 8200);

const aukroParsed = parseAukroResponse({
  content: [
    {
      itemId: 700112233,
      itemName: "Základní deska MacBook Pro A2338 M2 820-02773",
      buyNowPrice: 9500,
      seoUrl: "zakladni-deska-a2338-700112233",
    },
  ],
});
assert.equal(aukroParsed.length, 1);
assert.equal(aukroParsed[0].priceCzk, 9500);

const ebaySample = `
  <ul>
    <li class="s-item">
      <a class="s-item__link" href="https://www.ebay.de/itm/315000111222?hash=abc">
        <div class="s-item__title">Logic Board 820-02773 MacBook Pro 13 A2338 M2 8GB 256GB</div>
      </a>
      <span class="s-item__price">EUR 329,00</span>
      <span class="s-item__subtitle">Gebraucht · Geprüft</span>
    </li>
  </ul>
`;
const ebayParsed = parseEbayHtml(ebaySample, {
  source: "ebay_de",
  label: "eBay.de",
  defaultCurrency: "EUR",
});
assert.equal(ebayParsed.length, 1);
assert.equal(ebayParsed[0].externalId, "315000111222");

console.log("✓ Všechny testy klasifikátoru a parserů prošly úspěšně!");
