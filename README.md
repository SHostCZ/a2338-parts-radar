# A2338 M2 Parts Radar

Online webová aplikace (Next.js + Vercel) s automatickým hlídačem (GitHub Actions), která vyhledává aktivní nabídky základní desky **820-02773**, nefunkčních MacBooků Pro 13" M2 (`A2338`) na díly a dalších náhradních dílů napříč českými bazary, eBay i specializovanými e-shopy.

## Co aplikace umí

- **Prohledávání více zdrojů najednou:** Bazoš.cz, Sbazar.cz, Aukro.cz, eBay.de, eBay.com, iFixit EU, ReplaceBase EU, FixShop.cz + přímé předfiltrované odkazy na Allegro.cz, Kleinanzeigen.de, Facebook Marketplace, AliExpress (`820-02773`), AppleParts.io a PowerbookMedic.
- **Chytrý klasifikátor pro MacBook Pro 13" M2 (A2338):**
  - Automaticky rozlišuje **M2 (`820-02773`, EMC 8162)** vs. **M1 (`820-02020`, EMC 3578)**, které sdílejí označení `A2338`, ale nemají kompatibilní základní desku.
  - Rozpoznává kategorie: *Základní deska*, *Nefunkční / na díly*, *Ostatní díly*.
  - Varuje před **iCloud lockem**, **MDM profilem**, **politím / oxidací** a chybějícím **Touch ID**.
  - Přepočítává cizí měny (EUR, USD, GBP) na Kč pro snadné řazení a filtrování.
- **Oblíbené nabídky, poznámky a skrývání:** Ukládáno lokálně v prohlížeči s možností exportu/importu JSON (přenos mezi PC a mobilem).
- **Automatické e-mailové hlídání každou hodinu:** Přes GitHub Actions zdarma (podpora pro Gmail SMTP i Resend API).

---

## Nasazení na Vercel (zdarma)

1. Přihlas se na [vercel.com](https://vercel.com) přes svůj GitHub účet.
2. Klikni na **Add New → Project**.
3. Vyber tento repozitář (`a2338-parts-radar`) a klikni na **Deploy**.
4. Hotovo – během ~1 minuty dostaneš vlastní online URL dostupnou z mobilu i PC.

---

## Zapnutí hodinového e-mailového hlídače (GitHub Actions)

V repozitáři otevři **Settings → Secrets and variables → Actions → New repository secret** a přidej:

| Secret | Povinný | Popis |
| --- | --- | --- |
| `NOTIFY_EMAIL_TO` | Ano | Tvůj e-mail, na který mají chodit nové nabídky |
| `SMTP_USER` | Pro Gmail | Tvá Gmail adresa (např. `jmeno@gmail.com`) |
| `SMTP_PASS` | Pro Gmail | 16znakové **Heslo aplikace (App Password)** z Google účtu |
| `RESEND_API_KEY` | Nebo Resend | Alternativa ke Gmailu – API klíč z [resend.com](https://resend.com) (3 000 e-mailů/měsíc zdarma) |
| `APP_URL` | Volitelný | URL tvé aplikace na Vercelu (přidá odkaz do e-mailu) |
| `NOTIFY_MAX_PRICE_CZK` | Volitelný | Maximální cena v Kč, nad kterou se neposílá upozornění (např. `15000`) |

Po nastavení secretů můžeš hlídač hned otestovat v záložce **Actions → A2338 M2 Parts Monitor → Run workflow**.

## Lokální vývoj

```bash
npm install
npm run dev
```

Další příkazy:
- `npm run test` – spustí testy klasifikátoru a parserů
- `npm run monitor` – spustí jednorázově skript hlídače lokálně
- `npm run build` – produkční build pro Vercel
