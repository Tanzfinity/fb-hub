-- F&B Hub · Phase 1 · In-app notifications
-- Created by trusted server code / triggers in later phases. Recipients can read
-- their own notifications and mark them as read.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind ~ '^[a-z][a-z0-9_.]*$'),
  title text not null check (char_length(title) <= 200),
  body text check (body is null or char_length(body) <= 2000),
  link text check (link is null or link ~ '^/'), -- internal links only
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_recipient_unread_idx on public.notifications (recipient_id, created_at desc) where read_at is null;
create index notifications_organisation_id_idx on public.notifications (organisation_id);

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

create policy "Recipients can view their notifications"
  on public.notifications for select to authenticated
  using (recipient_id = (select auth.uid()) and (select private.is_org_member(organisation_id)));

create policy "Recipients can mark their notifications as read"
  on public.notifications for update to authenticated
  using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));
