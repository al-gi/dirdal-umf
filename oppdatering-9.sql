-- Oppdatering 9: del podkastar (og andre lydlenkjer) til ei samling.
-- Køyr i Supabase → SQL Editor. Trygt å køyre fleire gonger.

create table if not exists public.podcasts (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid references public.meetings(id) on delete cascade,
  url text not null check (url ~* '^https?://' and length(url) <= 2000),
  title text not null default '' check (length(title) <= 200),
  note text not null default '' check (length(note) <= 2000),
  added_by uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists podcasts_meeting on public.podcasts (meeting_id);

alter table public.podcasts enable row level security;

drop policy if exists "les podkastar"        on public.podcasts;
drop policy if exists "del podkast"          on public.podcasts;
drop policy if exists "endre eigen podkast"  on public.podcasts;
drop policy if exists "slett eigen podkast"  on public.podcasts;
create policy "les podkastar"       on public.podcasts for select to authenticated using (true);
create policy "del podkast"         on public.podcasts for insert to authenticated with check (added_by = auth.uid());
create policy "endre eigen podkast" on public.podcasts for update to authenticated using (added_by = auth.uid()) with check (added_by = auth.uid());
create policy "slett eigen podkast" on public.podcasts for delete to authenticated using (added_by = auth.uid());

do $$ begin alter publication supabase_realtime add table public.podcasts; exception when duplicate_object then null; end $$;
