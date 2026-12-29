-- Taventra Hub · The same answer for a person who does not exist and one of another business (code audit L3).
-- delete_member, reactivate_member and set_member_dates said "not found" for the first and "you do not
-- have permission" for the second, which told a stranger that the id was real. The last two share
-- check_member_manageable(). Nobody gains or loses anything: only the wording changes. The four staff
-- document functions with the same difference belong to the HR work.
-- Changes the functions in place, so a newer definition of the rest of them is kept.
do $m$
declare
  r record; v text;
begin
  for r in select * from (values
    ('private.check_member_manageable(public.memberships, text)', 'if m.id is null or m.deleted_at is not null then'),
    ('public.delete_member(uuid, text)', 'if not found or m.deleted_at is not null then')) x(fn, anchor)
  loop
    v := pg_get_functiondef(r.fn::regprocedure);
    if (length(v) - length(replace(v, r.anchor, ''))) <> length(r.anchor) then
      raise exception '% is not the version this change was written for', r.fn;
    end if;
    execute replace(v, r.anchor, replace(r.anchor, ' then', ' or not private.is_org_member(m.organisation_id) then'));
  end loop;
end $m$;
