-- Taventra Hub · Events: a readable name for the issued-sheet policy (06/12/2026).
--
-- The policy name given in 20261206110100 was longer than 63 characters, so Postgres cut it off
-- mid-sentence. Rename it; the rule itself is unchanged.

alter policy "Writers, or anyone who can see a confirmed or completed event, " on public.ev_sheet_versions
  rename to "Writers, or viewers of a confirmed event, view issued sheets";
