import type { ExternalPortalLink } from "./types";

/**
 * Direct pre-filtered search links for additional Czech, EU, and global marketplaces & e-shops
 * (especially portals behind strict Cloudflare/login walls such as Allegro, Facebook Marketplace, or AliExpress).
 */
export const EXTERNAL_PORTALS: ExternalPortalLink[] = [
  {
    id: "allegro-board",
    name: "Allegro.cz (820-02773 / A2338)",
    region: "CZ / PL",
    type: "marketplace",
    description: "Základní desky a díly A2338 M2 z Polska a ČR",
    url: "https://allegro.cz/vyhledavani?string=A2338%20M2%20820-02773",
  },
  {
    id: "allegro-broken",
    name: "Allegro.cz (Poškozené A2338)",
    region: "CZ / PL",
    type: "marketplace",
    description: "Poškozené MacBooky Pro 13 M2 na díly",
    url: "https://allegro.cz/vyhledavani?string=MacBook%20Pro%20A2338%20M2",
  },
  {
    id: "kleinanzeigen",
    name: "Kleinanzeigen.de (A2338 M2)",
    region: "DE",
    type: "bazar",
    description: "Německý bazar – často levné kusy s rozbitým displejem",
    url: "https://www.kleinanzeigen.de/s-a2338-m2/k0",
  },
  {
    id: "fb-marketplace",
    name: "Facebook Marketplace (A2338)",
    region: "CZ",
    type: "bazar",
    description: "Lokální inzeráty v ČR (vyžaduje přihlášení do FB)",
    url: "https://www.facebook.com/marketplace/search/?query=MacBook%20Pro%20A2338%20M2",
  },
  {
    id: "aliexpress-board",
    name: "AliExpress (820-02773 Logic Board)",
    region: "Global",
    type: "eshop",
    description: "Otestované základní desky 820-02773 včetně Touch ID",
    url: "https://www.aliexpress.com/w/wholesale-820%25252d02773-logic-board.html",
  },
  {
    id: "appleparts-io",
    name: "AppleParts.io (A2338 M2)",
    region: "US / EU",
    type: "eshop",
    description: "Specialista na originální použité Apple logic boardy",
    url: "https://appleparts.io/search?q=820-02773",
  },
  {
    id: "powerbookmedic",
    name: "PowerbookMedic (A2338 M2)",
    region: "US",
    type: "eshop",
    description: "Originální servisní díly pro MacBook Pro 13 M2",
    url: "https://www.powerbookmedic.com/xcart1/search.php?mode=search&substring=A2338+M2",
  },
  {
    id: "macbook-dily",
    name: "AppleDíly / Servis ČR",
    region: "CZ",
    type: "eshop",
    description: "Vyhledání českých e-shopů s deskou 820-02773",
    url: "https://www.google.com/search?q=%22820-02773%22+OR+%22A2338+M2%22+%22z%C3%A1kladn%C3%AD+deska%22+site:.cz",
  },
  {
    id: "marktplaats-nl",
    name: "Marktplaats.nl (A2338 M2)",
    region: "NL",
    type: "bazar",
    description: "Nizozemský bazar – časté kusy s rozbitým displejem",
    url: "https://www.marktplaats.nl/q/macbook+pro+a2338+m2/",
  },
  {
    id: "olx-pl",
    name: "OLX.pl (A2338 M2 / 820-02773)",
    region: "PL",
    type: "bazar",
    description: "Polský bazar – blízké doručení do ČR",
    url: "https://www.olx.pl/oferty/q-macbook-pro-a2338-m2/",
  },
  {
    id: "willhaben-at",
    name: "Willhaben.at (A2338 M2)",
    region: "AT",
    type: "bazar",
    description: "Rakouský bazar – sousední trh s MacBooky",
    url: "https://www.willhaben.at/iad/kaufen-und-verkaufen/marktplatz?keyword=MacBook+Pro+A2338+M2",
  },
  {
    id: "subito-it",
    name: "Subito.it (A2338 M2)",
    region: "IT",
    type: "bazar",
    description: "Italský bazar s technikou Apple",
    url: "https://www.subito.it/annunci-italia/vendita/informatica/?q=macbook+pro+a2338+m2",
  },
];
