# A2338 M2 Parts Radar

Online webová aplikace (Next.js + Vercel + Supabase) s automatickým hlídačem (GitHub Actions), která vyhledává aktivní nabídky základní desky **820-02773**, nefunkčních MacBooků Pro 13" M2 (`A2338`) na díly a dalších náhradních dílů.

## Co aplikace umí

- **11 živých zdrojů:** Bazoš.cz, Sbazar.cz, Aukro.cz, eBay.de, eBay.co.uk, eBay.com, Kleinanzeigen.de, AppleParts.io, iFixit EU, ReplaceBase EU a FixShop.cz + přímé odkazy na Allegro.cz, Facebook Marketplace, AliExpress (`820-02773`) a PowerbookMedic.
- **Chytrý klasifikátor pro MacBook Pro 13" M2 (`A2338`):**
  - Rozlišuje **M2 (`820-02773`, EMC 8162)** vs. **M1 (`820-02020`, EMC 3578)** i u inzerátů, které nepíší přesný kód `A2338` (např. *MacBook Pro M2 2022 rozbitý displej*).
  - Varuje před **iCloud lockem**, **MDM profilem**, **politím / oxidací** a chybějícím **Touch ID**.
- **Přihlášení přes Supabase + cloudová synchronizace:**
  - Přihlášení e-mailem (heslo nebo Magic Link).
  - Oblíbené nabídky, poznámky a nastavení hlídače se ukládají do cloudu (PC i mobil).
- **Automatické hodinové e-maily (GitHub Actions):**
  - Pošle e-mail na adresu přihlášeného uživatele při **nových nabídkách** (podle tvého cenového filtru).
  - Pošle upozornění **„PRODÁNO / ZMIZELO“**, jakmile některá z tvých oblíbených nabídek zmizí.

---

## Rychlé nastavení (Supabase + Vercel + GitHub Actions)

### 1. Supabase (zdarma)
1. Vytvoř projekt na [supabase.com](https://supabase.com).
2. V **SQL Editoru** spusť celý obsah souboru [`supabase/schema.sql`](supabase/schema.sql).
3. V **Project Settings → API** si zkopíruj:
   - `Project URL`
   - `anon public` klíč
   - `service_role` klíč (pro GitHub Actions)

### 2. Vercel (webová aplikace)
1. Na [vercel.com](https://vercel.com) importuj repozitář `SHostCZ/a2338-parts-radar`.
2. V **Settings → Environment Variables** přidej:
   - `NEXT_PUBLIC_SUPABASE_URL` = tvá Supabase Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = tvůj `anon public` klíč
3. Spusť **Deploy / Redeploy** a v aplikaci se přihlas svým e-mailem.

### 3. GitHub Actions (hodinové e-maily)
V repozitáři otevři **Settings → Secrets and variables → Actions → New repository secret** a přidej:

| Secret | Popis |
| --- | --- |
| `SUPABASE_URL` | Tvá Supabase Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Tvůj `service_role` klíč ze Supabase |
| `SMTP_USER` + `SMTP_PASS` | Gmail adresa + 16znakové **Heslo aplikace (App Password)** |
| *(nebo)* `RESEND_API_KEY` | Alternativa ke Gmailu – API klíč z [resend.com](https://resend.com) |
| `APP_URL` | *(volitelný)* Tvá výsledná URL na Vercelu |

Hlídač pak běží každou hodinu automaticky a lze jej kdykoli otestovat ručně v záložce **Actions → A2338 M2 Parts Monitor → Run workflow**.
