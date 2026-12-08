-- Run this once in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.

create table if not exists public.letters (
  id uuid primary key default gen_random_uuid(),
  text text not null check (char_length(btrim(text)) between 1 and 2000),
  x double precision not null default 606 check (x between 0 and 1280),
  size double precision not null default 68 check (size between 40 and 100),
  rotation double precision not null default 0 check (rotation between -45 and 45),
  vx double precision not null default 0 check (vx between -300 and 300),
  spin double precision not null default 0 check (spin between -100 and 100),
  created_at timestamptz not null default now()
);

create index if not exists letters_created_at_idx on public.letters (created_at);

-- Visitors may read every letter and add new ones, but never edit or delete.
alter table public.letters enable row level security;

drop policy if exists "anyone can read letters" on public.letters;
create policy "anyone can read letters" on public.letters
  for select to anon, authenticated using (true);

drop policy if exists "anyone can add letters" on public.letters;
create policy "anyone can add letters" on public.letters
  for insert to anon, authenticated with check (true);

revoke all on public.letters from anon, authenticated;
grant select on public.letters to anon, authenticated;
-- Visitors can only fill in these columns; id and created_at are set by the database.
grant insert (text, x, size, rotation, vx, spin) on public.letters to anon, authenticated;

-- The first letter, so the beach is never empty.
insert into public.letters (text, x, size, rotation, created_at)
select 'Hi friend, this is the first letter in the bottle for this project. Hope you like it. Nice to meet you stranger.',
       606, 68, -8, '2026-01-01T00:00:00Z'
where not exists (select 1 from public.letters);

-- ---- Read counts (added later; safe to run this whole file again) ----
-- Each time someone opens a letter it is read once more, and the letter is shown
-- in the next blur level of the font. Visitors still cannot edit letters: the only
-- change they can make is through read_letter, which adds one to the count.
alter table public.letters add column if not exists reads integer not null default 0;

create or replace function public.read_letter(letter_id uuid)
returns integer
language sql
security definer
set search_path = public
as $$
  update public.letters set reads = reads + 1 where id = letter_id returning reads;
$$;

revoke all on function public.read_letter(uuid) from public;
grant execute on function public.read_letter(uuid) to anon, authenticated;
