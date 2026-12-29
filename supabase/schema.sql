-- ============================================================
-- A2338 M2 Parts Radar – Izolované tabulky pro sdílený Supabase projekt
-- Bezpečné pro spuštění ve stávajícím projektu (vše má předponu radar_,
-- žádné zásahy do auth.users ani existujících triggerů).
-- ============================================================

-- 1. Nastavení upozornění pro uživatele A2338 Radaru
create table if not exists public.radar_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  notify_new_listings boolean not null default true,
  notify_removed_favorites boolean not null default true,
  notify_include_m1 boolean not null default false,
  notify_max_price_czk integer,
  updated_at timestamptz not null default now()
);

-- 2. Uložené oblíbené nabídky a poznámky (včetně sledování, jestli nezmizely)
create table if not exists public.radar_favorites (
  user_id uuid not null references auth.users (id) on delete cascade,
  listing_id text not null,
  source text not null,
  source_label text not null,
  title text not null,
  url text not null,
  price_raw text not null default '',
  price_czk integer,
  image_url text,
  note text not null default '',
  is_active boolean not null default true,
  missing_count integer not null default 0,
  last_seen_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_notified_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

create index if not exists idx_radar_favorites_active
  on public.radar_favorites (is_active, user_id);

-- 3. Skryté nabídky uživatele
create table if not exists public.radar_hidden_listings (
  user_id uuid not null references auth.users (id) on delete cascade,
  listing_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

-- 4. Row Level Security (RLS) – každý uživatel vidí a upravuje jen svá data
alter table public.radar_preferences enable row level security;
alter table public.radar_favorites enable row level security;
alter table public.radar_hidden_listings enable row level security;

drop policy if exists "Radar users can manage own preferences" on public.radar_preferences;
create policy "Radar users can manage own preferences"
  on public.radar_preferences
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Radar users can manage own favorites" on public.radar_favorites;
create policy "Radar users can manage own favorites"
  on public.radar_favorites
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Radar users can manage own hidden listings" on public.radar_hidden_listings;
create policy "Radar users can manage own hidden listings"
  on public.radar_hidden_listings
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
