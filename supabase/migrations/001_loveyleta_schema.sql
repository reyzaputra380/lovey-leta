-- Loveyleta Supabase Backend Schema, RLS Policies, Storage Bucket & Safe RPCs

-- 1. Cards table
create table if not exists public.cards (
  id text primary key,
  recipient text not null check (char_length(recipient) between 1 and 60),
  sender text not null check (char_length(sender) between 1 and 60),
  game text not null default 'scratch' check (game in ('scratch', 'catch')),
  theme text not null default 'rose' check (theme in ('rose', 'midnight')),
  default_view text not null default 'auto' check (default_view in ('auto', 'mobile', 'desktop')),
  title text not null check (char_length(title) between 1 and 120),
  caption text not null default '' check (char_length(caption) <= 100),
  secret text not null default '' check (char_length(secret) <= 400),
  letter text not null default '' check (char_length(letter) <= 2500),
  photo_url text,
  reactions_count integer not null default 0 check (reactions_count >= 0),
  opened_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_cards_created_at on public.cards (created_at desc);

-- 2. Enable Row Level Security (RLS)
alter table public.cards enable row level security;

-- Anyone with the unguessable card ID can read the card
drop policy if exists "Public read cards by id" on public.cards;
create policy "Public read cards by id"
  on public.cards
  for select
  to anon, authenticated
  using (true);

-- Anyone can create a new card (no direct UPDATE/DELETE allowed for anon)
drop policy if exists "Public insert cards" on public.cards;
create policy "Public insert cards"
  on public.cards
  for insert
  to anon, authenticated
  with check (
    char_length(id) between 6 and 24
    and reactions_count = 0
    and opened_at is null
  );

-- 3. Safe RPCs so recipients can react & mark opened without exposing general UPDATE
create or replace function public.increment_card_reaction(p_id text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  new_count integer;
begin
  update public.cards
  set reactions_count = reactions_count + 1
  where id = p_id
  returning reactions_count into new_count;

  return coalesce(new_count, 0);
end;
$$;

create or replace function public.mark_card_opened(p_id text)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  ts timestamptz;
begin
  update public.cards
  set opened_at = coalesce(opened_at, now())
  where id = p_id
  returning opened_at into ts;

  return ts;
end;
$$;

grant execute on function public.increment_card_reaction(text) to anon, authenticated;
grant execute on function public.mark_card_opened(text) to anon, authenticated;

-- 4. Storage Bucket for WebP compressed Polaroid/Scratch photos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'card-photos',
  'card-photos',
  true,
  2097152, -- 2 MB
  array['image/webp', 'image/png', 'image/jpeg']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Public read card photos" on storage.objects;
create policy "Public read card photos"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'card-photos');

drop policy if exists "Public upload card photos" on storage.objects;
create policy "Public upload card photos"
  on storage.objects
  for insert
  to anon, authenticated
  with check (
    bucket_id = 'card-photos'
    and (storage.extension(name) in ('webp', 'png', 'jpg', 'jpeg'))
  );
