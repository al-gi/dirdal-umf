-- Oppdatering 11: ei samling kan vere vanleg bibelgruppe eller eit arrangement (julemøte, tur, fest …).
-- Køyr i Supabase → SQL Editor. Trygt å køyre fleire gonger.

alter table public.meetings add column if not exists kind text not null default 'meeting';
alter table public.meetings add column if not exists title text;

do $$ begin
  alter table public.meetings add constraint meetings_kind_check check (kind in ('meeting', 'event'));
exception when duplicate_object then null; end $$;
