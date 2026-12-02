-- F&B Hub · Stage I fix: the example in the National Insurance error message
-- used HMRC's "QQ" placeholder, which is not a valid prefix. Use a valid one.
create or replace function private.normalise_ni(raw text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare v text := upper(regexp_replace(coalesce(raw, ''), '\s', '', 'g'));
begin
  if v = '' then return null; end if;
  -- HMRC format: two letters, six digits, a suffix A–D; some prefixes are never issued.
  if v !~ '^[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z][0-9]{6}[A-D]$'
     or left(v, 2) in ('BG', 'GB', 'KN', 'NK', 'NT', 'TN', 'ZZ') then
    raise exception 'That National Insurance number does not look right (for example AB 12 34 56 C).'
      using errcode = 'P0001';
  end if;
  return v;
end;
$$;
