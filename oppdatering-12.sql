-- Oppdatering 12: avstemming på samlingar og arrangement (dato, stad eller anna), og «dato ikkje bestemt».
-- Køyr i Supabase → SQL Editor. Trygt å køyre fleire gonger.

-- Ei samling/eit arrangement kan opprettast før datoen er bestemt
alter table public.meetings add column if not exists date_open boolean not null default false;

create table if not exists public.meeting_polls (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  kind text not null default 'other' check (kind in ('date', 'place', 'other')),
  question text not null check (length(question) between 1 and 200),
  multi boolean not null default true,
  closed boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists meeting_polls_meeting on public.meeting_polls (meeting_id);

create table if not exists public.meeting_poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.meeting_polls(id) on delete cascade,
  label text not null default '' check (length(label) <= 200),
  opt_date date,
  opt_time text,
  sort int not null default 0,
  added_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists meeting_poll_options_poll on public.meeting_poll_options (poll_id);

create table if not exists public.meeting_poll_votes (
  option_id uuid not null references public.meeting_poll_options(id) on delete cascade,
  poll_id uuid not null references public.meeting_polls(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (option_id, user_id)
);
create index if not exists meeting_poll_votes_poll on public.meeting_poll_votes (poll_id);

alter table public.meeting_polls        enable row level security;
alter table public.meeting_poll_options enable row level security;
alter table public.meeting_poll_votes   enable row level security;

-- Avstemmingar: alle innlogga les, lagar og avsluttar (som samlingane elles); berre den som laga ho kan slette
drop policy if exists "les avstemmingar"     on public.meeting_polls;
drop policy if exists "lag avstemming"       on public.meeting_polls;
drop policy if exists "endre avstemming"     on public.meeting_polls;
drop policy if exists "slett eiga avstemming" on public.meeting_polls;
create policy "les avstemmingar"      on public.meeting_polls for select to authenticated using (true);
create policy "lag avstemming"        on public.meeting_polls for insert to authenticated with check (created_by = auth.uid());
create policy "endre avstemming"      on public.meeting_polls for update to authenticated using (true) with check (true);
create policy "slett eiga avstemming" on public.meeting_polls for delete to authenticated using (created_by = auth.uid());

-- Alternativ: alle kan foreslå; den som la til (eller laga avstemminga) kan slette
drop policy if exists "les alternativ på samling"   on public.meeting_poll_options;
drop policy if exists "foreslå alternativ"          on public.meeting_poll_options;
drop policy if exists "slett eige alternativ"       on public.meeting_poll_options;
create policy "les alternativ på samling" on public.meeting_poll_options for select to authenticated using (true);
create policy "foreslå alternativ"        on public.meeting_poll_options for insert to authenticated
  with check (added_by = auth.uid() and exists (select 1 from public.meeting_polls p where p.id = poll_id and not p.closed));
create policy "slett eige alternativ"     on public.meeting_poll_options for delete to authenticated
  using (added_by = auth.uid() or exists (select 1 from public.meeting_polls p where p.id = poll_id and p.created_by = auth.uid()));

-- Stemmer: alle les; endring berre gjennom funksjonen under
drop policy if exists "les stemmer på samling" on public.meeting_poll_votes;
create policy "les stemmer på samling" on public.meeting_poll_votes for select to authenticated using (true);

create or replace function public.meeting_poll_vote(p_option uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  pid uuid;
  multi boolean;
  closed boolean;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select o.poll_id, p.multi, p.closed into pid, multi, closed
    from public.meeting_poll_options o join public.meeting_polls p on p.id = o.poll_id
    where o.id = p_option;
  if pid is null then raise exception 'Fann ikkje alternativet'; end if;
  if closed then raise exception 'Avstemminga er avslutta'; end if;
  if not p_on then
    delete from public.meeting_poll_votes where option_id = p_option and user_id = uid;
    return;
  end if;
  if not multi then
    delete from public.meeting_poll_votes where poll_id = pid and user_id = uid and option_id <> p_option;
  end if;
  insert into public.meeting_poll_votes (option_id, poll_id, user_id) values (p_option, pid, uid)
    on conflict do nothing;
end $$;
revoke execute on function public.meeting_poll_vote(uuid, boolean) from public, anon;
grant execute on function public.meeting_poll_vote(uuid, boolean) to authenticated;

do $$ begin alter publication supabase_realtime add table public.meeting_polls;        exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.meeting_poll_options; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.meeting_poll_votes;   exception when duplicate_object then null; end $$;
