-- Taventra Hub · HACCP drafts: a save from an out-of-date page is refused (code audit M6).
-- Saving a draft replaces every step, so the last save removed a colleague's hazards and controls. The draft now has the
-- time it was last saved; p_seen is that time as the page showed it, and a save returns the new one, because the builder
-- stays open. Publishing takes it too: what is signed is what the publisher saw.
alter table public.fs_haccp_versions add column saved_at timestamptz not null default now();
comment on column public.fs_haccp_versions.saved_at is 'When the draft was last saved; a save or publication from an older page is refused.';

create function private.fs_haccp_check_seen(p_saved timestamptz, p_seen timestamptz)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_seen is null then
    raise exception '%', private.seen_missing_text() using errcode = 'P0001';
  end if;
  if p_seen <> p_saved then
    raise exception 'This plan was saved on % by a colleague, or by you in another tab, after this page was opened. Nothing was saved, and what you entered is still here. Open this page again to see the change, then make yours.',
      to_char(p_saved at time zone 'Europe/London', 'DD/MM/YYYY "at" HH24:MI') using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function private.fs_haccp_check_seen(timestamptz, timestamptz) from public, anon, authenticated;

drop function public.fs_haccp_save_draft(uuid, uuid, jsonb);
create function public.fs_haccp_save_draft(p_org uuid, p_version uuid, p_draft jsonb, p_seen timestamptz default null)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.fs_haccp_versions;
  v_saved timestamptz;
begin
  select * into v from public.fs_haccp_versions where id = p_version and organisation_id = p_org for update;
  if v.id is null or not private.fs_can_at(p_org, v.location_id, 'food_safety.manage') then
    raise exception 'You cannot change HACCP plans here.' using errcode = '42501';
  end if;
  if v.status = 'draft' then
    perform private.fs_haccp_check_seen(v.saved_at, p_seen);
  end if;
  perform private.fs_haccp_write_draft(v.id, p_draft);
  update public.fs_haccp_versions set saved_at = clock_timestamp() where id = v.id returning saved_at into v_saved;
  return v_saved;
end;
$$;
revoke all on function public.fs_haccp_save_draft(uuid, uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.fs_haccp_save_draft(uuid, uuid, jsonb, timestamptz) to authenticated;

do $p$
declare
  v_def text := pg_get_functiondef('public.fs_haccp_publish(uuid, uuid, date)'::regprocedure);
  c_head constant text := 'p_review_due_on date DEFAULT NULL::date)';
  c_place constant text := '    raise exception ''version_not_draft'' using errcode = ''P0001'';
  end if;';
begin
  if (length(v_def) - length(replace(v_def, c_head, ''))) <> length(c_head)
     or (length(v_def) - length(replace(v_def, c_place, ''))) <> length(c_place) then
    raise exception 'public.fs_haccp_publish has changed: the places for the check were not found once';
  end if;
  v_def := replace(v_def, c_head, 'p_review_due_on date DEFAULT NULL::date, p_seen timestamp with time zone DEFAULT NULL::timestamp with time zone)');
  v_def := replace(v_def, c_place, c_place || '
  perform private.fs_haccp_check_seen(v.saved_at, p_seen);');
  drop function public.fs_haccp_publish(uuid, uuid, date);
  execute v_def;
end;
$p$;
revoke all on function public.fs_haccp_publish(uuid, uuid, date, timestamptz) from public, anon;
grant execute on function public.fs_haccp_publish(uuid, uuid, date, timestamptz) to authenticated;
