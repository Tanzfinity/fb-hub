-- F&B Hub · Phase 4 · Staff Training Academy
-- Courses have immutable published versions. Quiz answer keys live in a separate
-- table learners cannot read; attempts are scored only by submit_training_attempt().

create table public.courses (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 160),
  description text check (description is null or char_length(description) <= 1000),
  valid_months int check (valid_months is null or valid_months between 1 and 120),
  linked_sop_document_id uuid,
  assign_on_sop_publish boolean not null default false,
  current_version_id uuid,
  archived_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organisation_id),
  foreign key (linked_sop_document_id, organisation_id)
    references public.sop_documents (id, organisation_id) on delete set null (linked_sop_document_id)
);

create table public.course_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  course_id uuid not null,
  version_no int not null check (version_no > 0),
  status text not null default 'draft' check (status in ('draft', 'published', 'superseded')),
  pass_mark int not null default 80 check (pass_mark between 0 and 100),
  published_by uuid references auth.users (id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, organisation_id),
  unique (course_id, version_no),
  foreign key (course_id, organisation_id) references public.courses (id, organisation_id) on delete cascade
);
create unique index course_versions_one_draft on public.course_versions (course_id) where status = 'draft';

alter table public.courses add foreign key (current_version_id, organisation_id)
  references public.course_versions (id, organisation_id) on delete set null (current_version_id);

create table public.course_lessons (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  version_id uuid not null,
  position int not null,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  body text not null default '' check (char_length(body) <= 50000),
  foreign key (version_id, organisation_id) references public.course_versions (id, organisation_id) on delete cascade
);

create table public.course_questions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  version_id uuid not null,
  position int not null,
  prompt text not null check (char_length(btrim(prompt)) between 2 and 500),
  options text[] not null check (cardinality(options) between 2 and 6),
  unique (id, organisation_id),
  foreign key (version_id, organisation_id) references public.course_versions (id, organisation_id) on delete cascade
);

create table public.course_answer_keys (
  question_id uuid primary key,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  correct_index int not null check (correct_index between 0 and 5),
  foreign key (question_id, organisation_id) references public.course_questions (id, organisation_id) on delete cascade
);

create table public.training_assignments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  course_id uuid not null,
  membership_id uuid not null,
  user_id uuid references public.profiles (id) on delete cascade,
  due_on date,
  status text not null default 'assigned' check (status in ('assigned', 'completed', 'cancelled')),
  source text not null default 'manual' check (source in ('manual', 'sop')),
  source_id uuid,
  assigned_by uuid default auth.uid() references auth.users (id) on delete set null,
  assigned_at timestamptz not null default now(),
  completed_at timestamptz,
  completed_version_id uuid references public.course_versions (id) on delete set null,
  score int,
  unique (id, organisation_id),
  foreign key (course_id, organisation_id) references public.courses (id, organisation_id) on delete cascade,
  foreign key (membership_id, organisation_id) references public.memberships (id, organisation_id) on delete cascade
);
create unique index training_assignments_one_open
  on public.training_assignments (course_id, membership_id) where status = 'assigned';

create table public.training_attempts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  assignment_id uuid not null,
  version_id uuid not null references public.course_versions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  answers int[] not null default '{}',
  score int not null check (score between 0 and 100),
  passed boolean not null,
  submitted_at timestamptz not null default now(),
  foreign key (assignment_id, organisation_id) references public.training_assignments (id, organisation_id) on delete cascade
);

create index courses_org_idx on public.courses (organisation_id);
create index courses_sop_idx on public.courses (linked_sop_document_id);
create index courses_version_idx on public.courses (current_version_id);
create index courses_by_idx on public.courses (created_by);
create index course_versions_org_idx on public.course_versions (organisation_id);
create index course_versions_by_idx on public.course_versions (published_by);
create index course_lessons_version_idx on public.course_lessons (version_id, position);
create index course_lessons_org_idx on public.course_lessons (organisation_id);
create index course_questions_version_idx on public.course_questions (version_id, position);
create index course_questions_org_idx on public.course_questions (organisation_id);
create index course_answer_keys_org_idx on public.course_answer_keys (organisation_id);
create index training_assignments_org_idx on public.training_assignments (organisation_id, status, due_on);
create index training_assignments_course_idx on public.training_assignments (course_id);
create index training_assignments_member_idx on public.training_assignments (membership_id);
create index training_assignments_user_idx on public.training_assignments (user_id);
create index training_assignments_by_idx on public.training_assignments (assigned_by);
create index training_assignments_version_idx on public.training_assignments (completed_version_id);
create index training_attempts_assignment_idx on public.training_attempts (assignment_id);
create index training_attempts_org_idx on public.training_attempts (organisation_id);
create index training_attempts_version_idx on public.training_attempts (version_id);
create index training_attempts_user_idx on public.training_attempts (user_id);

create trigger courses_set_updated_at before update on public.courses
  for each row execute function private.set_updated_at();

-- Assignments: server fills in who and when; completion only through the RPC.
-- SECURITY INVOKER on purpose: current_user tells direct client writes
-- ('authenticated') apart from writes made inside our own RPCs/triggers.
create or replace function private.training_assignment_before_write()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    select m.user_id into new.user_id from public.memberships m
      where m.id = new.membership_id and m.status = 'active';
    if new.user_id is null then
      raise exception 'Training can only be assigned to active members.' using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.courses c where c.id = new.course_id
                   and c.current_version_id is not null and c.archived_at is null) then
      raise exception 'Publish the course before assigning it.' using errcode = 'P0001';
    end if;
    new.assigned_at := now();
    new.completed_at := null;
    new.completed_version_id := null;
    new.score := null;
    if current_user = 'authenticated' then
      new.assigned_by := (select auth.uid());
      new.status := 'assigned';
      new.source := 'manual';
      new.source_id := null;
    end if;
  elsif current_user = 'authenticated' then
    if old.status <> 'assigned' then
      raise exception 'Completed or cancelled training can''t be changed.' using errcode = 'P0001';
    end if;
    if new.status = 'completed' then
      raise exception 'Training is completed by passing the course.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger training_assignments_before_write before insert or update on public.training_assignments
  for each row execute function private.training_assignment_before_write();

create or replace function private.training_assignment_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
begin
  select title into v_title from public.courses where id = new.course_id;
  perform private.notify(new.organisation_id, new.user_id, 'training.assigned',
    'Training: ' || v_title,
    case when new.due_on is null then 'New training has been assigned to you.'
         else 'Please complete by ' || to_char(new.due_on, 'DD/MM/YYYY') || '.' end,
    '/training/assignments/' || new.id);
  return new;
end;
$$;
create trigger training_assignments_after_insert after insert on public.training_assignments
  for each row execute function private.training_assignment_after_insert();

create trigger audit_courses after insert or update or delete on public.courses
  for each row execute function private.audit_row_change('organisation_id');
create trigger audit_course_versions after insert or update or delete on public.course_versions
  for each row execute function private.audit_row_change('organisation_id');
create trigger audit_training_assignments after insert or update or delete on public.training_assignments
  for each row execute function private.audit_row_change('organisation_id');

-- Course editing ------------------------------------------------------------------
-- Saves the course details and replaces the content of its draft version
-- (creating the draft, as the next version number, if there is none).
create or replace function public.save_course_draft(p_organisation_id uuid, p_course_id uuid, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_course uuid := p_course_id;
  v_version uuid;
  v_sop uuid := private.try_uuid(p_payload ->> 'linkedSopId');
  v_lesson jsonb;
  v_question jsonb;
  v_qid uuid;
  v_pos int := 0;
  v_correct int;
begin
  if not private.module_member(p_organisation_id, 'training')
     or not private.has_permission(p_organisation_id, 'training.manage') then
    raise exception 'You don''t have permission to edit training.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_payload -> 'lessons') <> 'array' or jsonb_array_length(p_payload -> 'lessons') not between 1 and 50 then
    raise exception 'Add between 1 and 50 lessons.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_payload -> 'questions') <> 'array' or jsonb_array_length(p_payload -> 'questions') > 50 then
    raise exception 'A course can have up to 50 questions.' using errcode = 'P0001';
  end if;
  if v_sop is not null and not exists (select 1 from public.sop_documents
      where id = v_sop and organisation_id = p_organisation_id) then
    v_sop := null;
  end if;

  if v_course is null then
    insert into public.courses (organisation_id, title, description, valid_months, linked_sop_document_id, assign_on_sop_publish)
    values (p_organisation_id, btrim(p_payload ->> 'title'), nullif(btrim(coalesce(p_payload ->> 'description', '')), ''),
            nullif(p_payload ->> 'validMonths', '')::int, v_sop,
            v_sop is not null and coalesce((p_payload ->> 'assignOnSopPublish')::boolean, false))
    returning id into v_course;
  else
    update public.courses
      set title = btrim(p_payload ->> 'title'),
          description = nullif(btrim(coalesce(p_payload ->> 'description', '')), ''),
          valid_months = nullif(p_payload ->> 'validMonths', '')::int,
          linked_sop_document_id = v_sop,
          assign_on_sop_publish = v_sop is not null and coalesce((p_payload ->> 'assignOnSopPublish')::boolean, false)
      where id = v_course and organisation_id = p_organisation_id;
    if not found then
      raise exception 'Course not found.' using errcode = 'P0001';
    end if;
  end if;

  select id into v_version from public.course_versions where course_id = v_course and status = 'draft';
  if v_version is null then
    insert into public.course_versions (organisation_id, course_id, version_no, pass_mark)
    values (p_organisation_id, v_course,
            coalesce((select max(version_no) from public.course_versions where course_id = v_course), 0) + 1,
            coalesce((p_payload ->> 'passMark')::int, 80))
    returning id into v_version;
  else
    update public.course_versions set pass_mark = coalesce((p_payload ->> 'passMark')::int, 80) where id = v_version;
    delete from public.course_lessons where version_id = v_version;
    delete from public.course_questions where version_id = v_version;
  end if;

  for v_lesson in select * from jsonb_array_elements(p_payload -> 'lessons') loop
    v_pos := v_pos + 1;
    insert into public.course_lessons (organisation_id, version_id, position, title, body)
    values (p_organisation_id, v_version, v_pos, btrim(v_lesson ->> 'title'), coalesce(v_lesson ->> 'body', ''));
  end loop;

  v_pos := 0;
  for v_question in select * from jsonb_array_elements(p_payload -> 'questions') loop
    v_pos := v_pos + 1;
    v_correct := (v_question ->> 'correct')::int;
    if v_correct is null or v_correct < 0 or v_correct >= jsonb_array_length(v_question -> 'options') then
      raise exception 'Question % needs a correct answer.', v_pos using errcode = 'P0001';
    end if;
    insert into public.course_questions (organisation_id, version_id, position, prompt, options)
    values (p_organisation_id, v_version, v_pos, btrim(v_question ->> 'prompt'),
            array(select btrim(x) from jsonb_array_elements_text(v_question -> 'options') x))
    returning id into v_qid;
    insert into public.course_answer_keys (question_id, organisation_id, correct_index)
    values (v_qid, p_organisation_id, v_correct);
  end loop;

  return v_course;
end;
$$;
revoke all on function public.save_course_draft(uuid, uuid, jsonb) from public, anon;
grant execute on function public.save_course_draft(uuid, uuid, jsonb) to authenticated;

create or replace function public.publish_course(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_course public.courses;
  v_version uuid;
begin
  select * into v_course from public.courses where id = p_course_id;
  if v_course.id is null or not private.module_member(v_course.organisation_id, 'training')
     or not private.has_permission(v_course.organisation_id, 'training.manage') then
    raise exception 'You don''t have permission to publish training.' using errcode = '42501';
  end if;
  select id into v_version from public.course_versions where course_id = p_course_id and status = 'draft';
  if v_version is null then
    raise exception 'There is no draft to publish.' using errcode = 'P0001';
  end if;
  update public.course_versions set status = 'superseded' where course_id = p_course_id and status = 'published';
  update public.course_versions set status = 'published', published_at = now(), published_by = (select auth.uid())
    where id = v_version;
  update public.courses set current_version_id = v_version where id = p_course_id;
end;
$$;
revoke all on function public.publish_course(uuid) from public, anon;
grant execute on function public.publish_course(uuid) to authenticated;

-- Learners submit answers; the database scores them.
create or replace function public.submit_training_attempt(p_assignment_id uuid, p_answers int[])
returns table (score int, passed boolean, correct int, total int)
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.training_assignments;
  v_course public.courses;
  v_pass int;
  v_total int;
  v_correct int;
  v_score int;
  v_passed boolean;
begin
  select * into a from public.training_assignments where id = p_assignment_id;
  if a.id is null or a.user_id <> (select auth.uid()) or not private.module_member(a.organisation_id, 'training') then
    raise exception 'Training not found.' using errcode = 'P0001';
  end if;
  if a.status <> 'assigned' then
    raise exception 'This training is no longer open.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.training_attempts t
      where t.assignment_id = a.id and t.submitted_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many attempts. Please try again later.' using errcode = 'P0001';
  end if;
  select * into v_course from public.courses where id = a.course_id;
  select pass_mark into v_pass from public.course_versions where id = v_course.current_version_id;

  select count(*), count(*) filter (where k.correct_index = coalesce(p_answers[q.position], -1))
    into v_total, v_correct
  from public.course_questions q
  join public.course_answer_keys k on k.question_id = q.id
  where q.version_id = v_course.current_version_id;

  v_score := case when v_total = 0 then 100 else round(100.0 * v_correct / v_total)::int end;
  v_passed := v_score >= v_pass;

  insert into public.training_attempts (organisation_id, assignment_id, version_id, user_id, answers, score, passed)
  values (a.organisation_id, a.id, v_course.current_version_id, a.user_id, coalesce(p_answers, '{}'), v_score, v_passed);

  if v_passed then
    update public.training_assignments
      set status = 'completed', completed_at = now(), completed_version_id = v_course.current_version_id, score = v_score
      where id = a.id;
    insert into public.certificates (organisation_id, membership_id, name, issuer, issued_on, expires_on, source, source_id, created_by)
    values (a.organisation_id, a.membership_id, v_course.title, 'In-house training',
            private.org_today(a.organisation_id),
            case when v_course.valid_months is null then null
                 else private.org_today(a.organisation_id) + make_interval(months => v_course.valid_months) end,
            'training', a.id, a.user_id);
    perform private.notify(a.organisation_id, a.assigned_by, 'training.completed',
      'Training completed: ' || v_course.title,
      coalesce((select coalesce(preferred_name, full_name, email) from public.profiles where id = a.user_id), '')
        || ' scored ' || v_score || '%.', '/training/courses/' || v_course.id);
  end if;

  return query select v_score, v_passed, v_correct, v_total;
end;
$$;
revoke all on function public.submit_training_attempt(uuid, int[]) from public, anon;
grant execute on function public.submit_training_attempt(uuid, int[]) to authenticated;

-- When a linked procedure is published, assign its course to everyone who must read it.
create or replace function private.assign_training_for_sop()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  m record;
begin
  if new.current_version_id is null or new.current_version_id is not distinct from old.current_version_id then
    return new;
  end if;
  if not private.module_enabled(new.organisation_id, 'training') then
    return new;
  end if;
  for c in
    select id from public.courses
    where linked_sop_document_id = new.id and assign_on_sop_publish
      and current_version_id is not null and archived_at is null
  loop
    for m in
      select id, user_id from public.memberships
      where organisation_id = new.organisation_id and status = 'active'
    loop
      if private.sop_ack_required(new.current_version_id, m.user_id) then
        insert into public.training_assignments (organisation_id, course_id, membership_id, due_on, source, source_id, assigned_by)
        values (new.organisation_id, c.id, m.id, private.org_today(new.organisation_id) + 14, 'sop',
                new.current_version_id, (select auth.uid()))
        on conflict (course_id, membership_id) where status = 'assigned' do nothing;
      end if;
    end loop;
  end loop;
  return new;
end;
$$;
create trigger sop_documents_assign_training after update of current_version_id on public.sop_documents
  for each row execute function private.assign_training_for_sop();

revoke all on function private.training_assignment_before_write() from public;
revoke all on function private.training_assignment_after_insert() from public;
revoke all on function private.assign_training_for_sop() from public;

-- Row Level Security -------------------------------------------------------------
alter table public.courses enable row level security;
alter table public.course_versions enable row level security;
alter table public.course_lessons enable row level security;
alter table public.course_questions enable row level security;
alter table public.course_answer_keys enable row level security;
alter table public.training_assignments enable row level security;
alter table public.training_attempts enable row level security;

grant select on public.courses, public.course_versions, public.course_lessons, public.course_questions,
  public.course_answer_keys, public.training_assignments, public.training_attempts to authenticated;
grant update (archived_at) on public.courses to authenticated;
grant insert (organisation_id, course_id, membership_id, due_on) on public.training_assignments to authenticated;
grant update (status, due_on) on public.training_assignments to authenticated;

create policy "Members see courses"
  on public.courses for select to authenticated
  using ((select private.module_member(organisation_id, 'training')));
create policy "Training managers archive courses"
  on public.courses for update to authenticated
  using ((select private.module_member(organisation_id, 'training'))
         and (select private.has_permission(organisation_id, 'training.manage')))
  with check ((select private.has_permission(organisation_id, 'training.manage')));

create policy "Members see published versions; managers see drafts"
  on public.course_versions for select to authenticated
  using ((select private.module_member(organisation_id, 'training'))
         and (status <> 'draft' or (select private.has_permission(organisation_id, 'training.manage'))));

create policy "Members see lessons of visible versions"
  on public.course_lessons for select to authenticated
  using ((select private.module_member(organisation_id, 'training'))
         and exists (select 1 from public.course_versions v where v.id = version_id
                     and (v.status <> 'draft' or (select private.has_permission(v.organisation_id, 'training.manage')))));

create policy "Members see questions of visible versions"
  on public.course_questions for select to authenticated
  using ((select private.module_member(organisation_id, 'training'))
         and exists (select 1 from public.course_versions v where v.id = version_id
                     and (v.status <> 'draft' or (select private.has_permission(v.organisation_id, 'training.manage')))));

create policy "Only training managers see answer keys"
  on public.course_answer_keys for select to authenticated
  using ((select private.module_member(organisation_id, 'training'))
         and (select private.has_permission(organisation_id, 'training.manage')));

create policy "Members see their training; assigners see their team's"
  on public.training_assignments for select to authenticated
  using ((select private.module_member(organisation_id, 'training'))
         and (user_id = (select auth.uid()) or (select private.can_manage_member(membership_id, 'training.assign'))));
create policy "Assigners assign training to their team"
  on public.training_assignments for insert to authenticated
  with check ((select private.module_member(organisation_id, 'training'))
              and (select private.can_manage_member(membership_id, 'training.assign')));
create policy "Assigners change due dates or cancel"
  on public.training_assignments for update to authenticated
  using ((select private.module_member(organisation_id, 'training'))
         and (select private.can_manage_member(membership_id, 'training.assign')))
  with check ((select private.can_manage_member(membership_id, 'training.assign')));

create policy "Members see their attempts; assigners see their team's"
  on public.training_attempts for select to authenticated
  using ((select private.module_member(organisation_id, 'training'))
         and (user_id = (select auth.uid())
              or exists (select 1 from public.training_assignments a where a.id = assignment_id
                         and (select private.can_manage_member(a.membership_id, 'training.assign')))));
