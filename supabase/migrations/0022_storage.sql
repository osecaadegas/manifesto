-- =====================================================================
-- MANIFESTO PLATFORM - 0022 Storage
-- Evidence files live in a private bucket. Access is only ever granted
-- through short-lived signed URLs, and only to people who can already see
-- the underlying task.
--
-- Object path convention: <task_id>/<uuid>-<filename>
-- The task id in the first path segment is what the policies authorise on.
-- =====================================================================

-- storage.* is managed by Supabase. Guarded so the file is also safe to run
-- against a plain PostgreSQL instance (local tests) where it does not exist.
do $$
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    raise notice 'storage schema not present (local/test environment) - skipping bucket policies';
    return;
  end if;

  -- Private bucket, 50 MB per object, restricted MIME types.
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values (
    'evidence',
    'evidence',
    false,
    52428800,
    array[
      'image/jpeg', 'image/png', 'image/webp', 'image/heic',
      'video/mp4', 'video/quicktime', 'video/webm',
      'application/pdf', 'text/plain', 'text/csv',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ]
  )
  on conflict (id) do update
    set file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types,
        public = false;

  -- Upload: only someone who may attach evidence to that task.
  execute $policy$
    create policy "evidence_insert" on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'evidence'
        and app.can_upload_evidence_for_task((storage.foldername(name))[1]::uuid)
      );
  $policy$;

  -- Read: only someone who can see the task the file belongs to.
  execute $policy$
    create policy "evidence_select" on storage.objects
      for select to authenticated
      using (
        bucket_id = 'evidence'
        and app.can_read_evidence_for_task((storage.foldername(name))[1]::uuid)
      );
  $policy$;

  -- No UPDATE and no DELETE policy: evidence is immutable once stored.
  -- A correction uploads a new object and adds a new evidence version.

exception
  when duplicate_object then
    raise notice 'storage policies already exist - skipping';
  when insufficient_privilege then
    raise notice 'insufficient privilege for storage policies - apply them via the Supabase dashboard';
end
$$;

-- ---------------------------------------------------------------------
-- Authorisation helpers used by the storage policies. Defined
-- unconditionally so they can be unit tested without the storage schema.
-- ---------------------------------------------------------------------
create or replace function app.can_upload_evidence_for_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select exists (
    select 1
    from public.tasks t
    where t.id = p_task_id
      and app.is_member(t.organisation_id)
      and (
        exists (
          select 1 from public.task_assignments ta
          where ta.task_id = t.id
            and ta.user_id = app.current_user_id()
            and ta.unassigned_at is null
        )
        or app.is_reviewer(t.organisation_id)
      )
  );
$$;

create or replace function app.can_read_evidence_for_task(p_task_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select exists (
    select 1
    from public.tasks t
    where t.id = p_task_id
      and app.is_member(t.organisation_id)
      and app.can_view_task(t.id, t.organisation_id, t.team_id)
  );
$$;

grant execute on function app.can_upload_evidence_for_task(uuid), app.can_read_evidence_for_task(uuid)
  to authenticated, service_role;

comment on function app.can_read_evidence_for_task(uuid) is
  'Storage read gate. Mirrors the task visibility rules so a signed URL can never be minted for a task the caller cannot see.';
