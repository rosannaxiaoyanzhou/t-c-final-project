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

-- ---- Washed-away words (added later; safe to run this whole file again) ----
-- While a reader hovers over a letter, the words under the pointer slowly wash
-- into the blurrier masters of the font, and stay that way. blur holds one value
-- per character, from 0 (Regular) to 400 (Dissolved). Visitors still cannot edit
-- letters: blur_letter can only make characters more washed out, never less.
alter table public.letters add column if not exists blur smallint[] not null default '{}';

create or replace function public.blur_letter(letter_id uuid, levels smallint[])
returns smallint[]
language sql
security definer
set search_path = public
as $$
  update public.letters l
  set blur = (
    select coalesce(array_agg(
      least(400, greatest(0, coalesce(l.blur[i], 0), coalesce(levels[i], 0)))::smallint
      order by i), '{}')
    from generate_series(1, least(
      char_length(l.text),
      greatest(coalesce(array_length(l.blur, 1), 0), coalesce(array_length(levels, 1), 0))
    )) as i
  )
  where l.id = letter_id
  returning l.blur;
$$;

revoke all on function public.blur_letter(uuid, smallint[]) from public;
grant execute on function public.blur_letter(uuid, smallint[]) to anon, authenticated;

-- ---- Stamps (added later; safe to run this whole file again) ----
-- A writer can press up to 8 rubber stamps onto a letter. Each is
-- { kind, x, y, seconds, seed, rotation }: which design, where on the paper,
-- and how long it was pressed (longer presses leave thicker, blurrier ink).
alter table public.letters add column if not exists stamps jsonb not null default '[]'::jsonb;

alter table public.letters drop constraint if exists letters_stamps_check;
alter table public.letters add constraint letters_stamps_check check (
  jsonb_typeof(stamps) = 'array'
  and jsonb_array_length(stamps) <= 8
  and pg_column_size(stamps) <= 4000
);

grant insert (text, x, size, rotation, vx, spin, stamps) on public.letters to anon, authenticated;
