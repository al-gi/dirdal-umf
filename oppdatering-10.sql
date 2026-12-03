-- Oppdatering 10: avstemming i forumet.
-- Køyr i Supabase → SQL Editor. Trygt å køyre fleire gonger.

-- Ein samtale kan ha ei avstemming. Innlegget kan då vere tomt.
alter table public.threads add column if not exists poll_multi boolean not null default false;
alter table public.threads add column if not exists poll_closed boolean not null default false;
alter table public.threads drop constraint if exists threads_body_check;
alter table public.threads add constraint threads_body_check check (length(body) <= 10000);

create table if not exists public.poll_options (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.threads(id) on delete cascade,
  label text not null check (length(label) between 1 and 200),
  sort int not null default 0
);
create index if not exists poll_options_thread on public.poll_options (thread_id);

create table if not exists public.poll_votes (
  option_id uuid not null references public.poll_options(id) on delete cascade,
  thread_id uuid not null references public.threads(id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (option_id, user_id)
);
create index if not exists poll_votes_thread on public.poll_votes (thread_id);

alter table public.poll_options enable row level security;
alter table public.poll_votes   enable row level security;

-- Alternativ: alle les, berre den som skreiv samtalen kan leggje til
drop policy if exists "les alternativ"         on public.poll_options;
drop policy if exists "legg til alternativ"    on public.poll_options;
create policy "les alternativ"      on public.poll_options for select to authenticated using (true);
create policy "legg til alternativ" on public.poll_options for insert to authenticated
  with check (exists (select 1 from public.threads t where t.id = thread_id and t.author = auth.uid()));

-- Stemmer: alle les. Endring går berre gjennom funksjonen under.
drop policy if exists "les stemmer i avstemming" on public.poll_votes;
create policy "les stemmer i avstemming" on public.poll_votes for select to authenticated using (true);

-- Stem eller fjern stemme. Ved eitt val blir den gamle stemma byta ut.
create or replace function public.poll_vote(p_option uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  tid uuid;
  multi boolean;
  closed boolean;
begin
  if uid is null then raise exception 'not authenticated'; end if;
  select o.thread_id, t.poll_multi, t.poll_closed into tid, multi, closed
    from public.poll_options o join public.threads t on t.id = o.thread_id
    where o.id = p_option;
  if tid is null then raise exception 'Fann ikkje alternativet'; end if;
  if closed then raise exception 'Avstemminga er avslutta'; end if;
  if not p_on then
    delete from public.poll_votes where option_id = p_option and user_id = uid;
    return;
  end if;
  if not multi then
    delete from public.poll_votes where thread_id = tid and user_id = uid and option_id <> p_option;
  end if;
  insert into public.poll_votes (option_id, thread_id, user_id) values (p_option, tid, uid)
    on conflict do nothing;
end $$;
revoke execute on function public.poll_vote(uuid, boolean) from public, anon;
grant execute on function public.poll_vote(uuid, boolean) to authenticated;

do $$ begin alter publication supabase_realtime add table public.poll_options; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.poll_votes;   exception when duplicate_object then null; end $$;
