-- ============================================================
-- A2338 M2 Parts Radar – Supabase Schema (Auth + Favorites + Alerts)
-- Spusť celý tento skript jednou v Supabase Dashboard -> SQL Editor
-- ============================================================

-- 1. Nastavení upozornění pro každého přihlášeného uživatele
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  notify_new_listings boolean not null default true,
  notify_removed_favorites boolean not null default true,
  notify_include_m1 boolean not null default false,
  notify_max_price_czk integer,
  updated_at timestamptz not null default now()
);

-- 2. Uložené oblíbené nabídky a poznámky (včetně sledování, jestli nezmizely)
create table if not exists public.user_favorites (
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

create index if not exists idx_user_favorites_active
  on public.user_favorites (is_active, user_id);

-- 3. Skryté nabídky uživatele
create table if not exists public.user_hidden_listings (
  user_id uuid not null references auth.users (id) on delete cascade,
  listing_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

-- 4. Row Level Security (RLS) – každý uživatel vidí a upravuje jen svá data
alter table public.user_preferences enable row level security;
alter table public.user_favorites enable row level security;
alter table public.user_hidden_listings enable row level security;

drop policy if exists "Users can manage own preferences" on public.user_preferences;
create policy "Users can manage own preferences"
  on public.user_preferences
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can manage own favorites" on public.user_favorites;
create policy "Users can manage own favorites"
  on public.user_favorites
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can manage own hidden listings" on public.user_hidden_listings;
create policy "Users can manage own hidden listings"
  on public.user_hidden_listings
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 5. Automatické vytvoření záznamu v user_preferences při registraci nového uživatele
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_preferences (user_id, email)
  values (new.id, coalesce(new.email, ''))
  on conflict (user_id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
