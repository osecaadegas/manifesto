-- =====================================================================
-- MANIFESTO PLATFORM - 0018 Portability, exports, share links, privacy
-- The professional history belongs to the professional. Exports always
-- distinguish self-declared / validated / audited / disputed / expired.
-- =====================================================================

create table public.exports (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references public.organisations (id) on delete set null,
  requested_by uuid not null references public.profiles (id) on delete cascade,
  subject_user_id uuid references public.profiles (id) on delete cascade,
  scope text not null default 'professional_history' check (scope in (
    'professional_history', 'skills_report', 'tier_history', 'reliability_history',
    'validation_history', 'evidence_manifest', 'organisation_data', 'personal_data_gdpr'
  )),
  format app.export_format not null default 'json',
  status app.export_status not null default 'requested',
  -- What the user chose to include (portability is user-controlled).
  included_sections jsonb not null default '[]'::jsonb,
  payload jsonb,
  storage_path text,
  row_count integer,
  error_message text,
  expires_at timestamptz default now() + interval '30 days',
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index exports_by_user on public.exports (requested_by, created_at desc);

create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references public.organisations (id) on delete set null,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  token_hash text not null unique,
  label text,
  -- Exactly what the recipient will see. Nothing else is ever exposed.
  included_sections jsonb not null default '[]'::jsonb,
  neutral_mode boolean not null default true,
  expires_at timestamptz not null,
  max_views integer,
  view_count integer not null default 0,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

comment on column public.share_links.neutral_mode is
  'When true the link exposes the neutral technical profile only: no unnecessary demographic information.';
comment on column public.share_links.token_hash is
  'SHA-256 of the token. The plaintext link is shown once to its owner and never stored.';

create index share_links_by_owner on public.share_links (owner_id, created_at desc);

-- Access log: the owner must be able to see who opened their profile.
create table public.share_link_accesses (
  id uuid primary key default gen_random_uuid(),
  share_link_id uuid not null references public.share_links (id) on delete cascade,
  accessed_at timestamptz not null default now(),
  request_ip inet,
  request_user_agent text
);
create index share_link_accesses_by_link on public.share_link_accesses (share_link_id, accessed_at desc);

create trigger share_link_accesses_append_only
  before update or delete on public.share_link_accesses
  for each row execute function app.forbid_mutation();

-- ---------------------------------------------------------------------
-- Consent and privacy records (GDPR-compatible workflows)
-- ---------------------------------------------------------------------
create table public.consent_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  organisation_id uuid references public.organisations (id) on delete cascade,
  consent_type text not null check (consent_type in (
    'terms_of_service', 'privacy_policy', 'cross_org_workload', 'evidence_retention', 'ai_assistance'
  )),
  granted boolean not null,
  version text not null default '1.0',
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  request_ip inet
);
create index consent_records_by_user on public.consent_records (user_id, consent_type, granted_at desc);

create trigger consent_records_append_only
  before update or delete on public.consent_records
  for each row execute function app.forbid_mutation();

comment on table public.consent_records is
  'Append-only consent ledger. Revoking consent adds a new record; it never erases the previous one.';

create table public.data_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  organisation_id uuid references public.organisations (id) on delete set null,
  reason text,
  status text not null default 'pending' check (status in ('pending', 'in_review', 'completed', 'refused')),
  -- Evidence tied to a decision cannot simply vanish; the response explains
  -- what can be deleted and what must be retained, and why.
  response_note text,
  handled_by uuid references public.profiles (id) on delete set null,
  requested_at timestamptz not null default now(),
  handled_at timestamptz
);

-- ---------------------------------------------------------------------
-- Builds the professional history export.
-- Every claim is labelled with its provenance.
-- ---------------------------------------------------------------------
create or replace function app.build_professional_export(
  p_organisation_id uuid,
  p_user_id uuid,
  p_sections jsonb default '["profile","skills","tier","reliability","validations","tasks"]'::jsonb,
  p_neutral boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare
  result jsonb := '{}'::jsonb;
  wants text[];
begin
  select array_agg(value::text) into wants from jsonb_array_elements_text(p_sections) as t(value);
  wants := coalesce(wants, '{}');

  result := jsonb_build_object(
    'generated_at', now(),
    'format_version', '1.0',
    'organisation_id', p_organisation_id,
    'neutral_mode', p_neutral,
    'provenance_legend', jsonb_build_object(
      'self_declared', 'Declarado pelo próprio, sem validação.',
      'organisation_validated', 'Validado pela organização com evidência.',
      'independently_audited', 'Confirmado por auditor independente.',
      'disputed', 'Em disputa por resolver.',
      'expired', 'Validade terminada.'
    )
  );

  if 'profile' = any (wants) then
    result := result || jsonb_build_object('profile', (
      select jsonb_build_object(
        'technical_id', p.technical_id,
        'display_name', case when p_neutral then null else p.display_name end,
        'headline', p.headline,
        'member_since', (select min(m.joined_at) from public.organisation_memberships m
                          where m.user_id = p.id and m.organisation_id = p_organisation_id)
      )
      from public.profiles p where p.id = p_user_id
    ));
  end if;

  if 'skills' = any (wants) then
    result := result || jsonb_build_object('skills', coalesce((
      select jsonb_agg(jsonb_build_object(
        'skill', s.name,
        'category', sc.name,
        'difficulty', s.difficulty,
        'status', ps.status,
        'validated_count', ps.validated_count,
        'last_validated_at', ps.last_validated_at,
        'expires_at', ps.expires_at,
        'evidence_confidence', ps.confidence,
        'provenance', case
          when ps.status = 'disputed' then 'disputed'
          when ps.status = 'expired' then 'expired'
          when ps.is_self_declared then 'self_declared'
          when exists (
            select 1 from public.validations v
            where v.id = ps.last_validation_id and v.reviewer_role = 'auditor'
          ) then 'independently_audited'
          when ps.status in ('validated', 'advanced') then 'organisation_validated'
          else 'self_declared'
        end
      ) order by s.name)
      from public.professional_skills ps
      join public.skills s on s.id = ps.skill_id
      left join public.skill_categories sc on sc.id = s.category_id
      where ps.organisation_id = p_organisation_id and ps.user_id = p_user_id
    ), '[]'::jsonb));
  end if;

  if 'tier' = any (wants) then
    result := result || jsonb_build_object(
      'tier_current', (
        select jsonb_build_object(
          'tier', ts.tier, 'sublevel', ts.sublevel, 'composite_score', ts.composite_score,
          'confidence', ts.confidence, 'is_provisional', ts.is_provisional,
          'last_reviewed_at', ts.last_reviewed_at,
          'note', 'Um Tier é uma leitura baseada em evidência, não um juízo definitivo.'
        )
        from public.tier_scores ts
        where ts.organisation_id = p_organisation_id and ts.user_id = p_user_id
      ),
      'tier_history', coalesce((
        select jsonb_agg(jsonb_build_object(
          'at', th.created_at, 'from', th.previous_sublevel, 'to', th.new_sublevel,
          'movement', th.movement, 'reason', th.reason, 'rule_version', th.rule_version_label,
          'confidence', th.confidence, 'reversed', th.reversed_at is not null
        ) order by th.created_at desc)
        from public.tier_history th
        where th.organisation_id = p_organisation_id and th.user_id = p_user_id
      ), '[]'::jsonb)
    );
  end if;

  if 'reliability' = any (wants) then
    result := result || jsonb_build_object(
      'reliability_current', (
        select jsonb_build_object(
          'score', rs.score, 'factors', rs.factors, 'weights', rs.weights,
          'sample_size', rs.sample_size, 'is_provisional', rs.is_provisional
        )
        from public.reliability_scores rs
        where rs.organisation_id = p_organisation_id and rs.user_id = p_user_id
      ),
      'reliability_history', coalesce((
        select jsonb_agg(jsonb_build_object(
          'at', re.created_at, 'from', re.previous_score, 'to', re.new_score,
          'difference', re.difference, 'trigger', re.trigger_event, 'rule_version', re.rule_version
        ) order by re.created_at desc)
        from public.reliability_events re
        where re.organisation_id = p_organisation_id and re.user_id = p_user_id
      ), '[]'::jsonb)
    );
  end if;

  if 'validations' = any (wants) then
    result := result || jsonb_build_object('validations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'task_reference', t.reference,
        'task_title', t.title,
        'decision', v.decision,
        'confidence', v.confidence,
        'quality_score', v.quality_score,
        'on_time', v.was_on_time,
        'decided_at', v.created_at,
        'reversed', v.reversed_at is not null,
        'provenance', case
          when v.reversed_at is not null then 'disputed'
          when v.reviewer_role = 'auditor' then 'independently_audited'
          else 'organisation_validated'
        end
      ) order by v.created_at desc)
      from public.validations v
      join public.tasks t on t.id = v.task_id
      join public.task_assignments ta on ta.task_id = v.task_id and ta.user_id = p_user_id
      where v.organisation_id = p_organisation_id
    ), '[]'::jsonb));
  end if;

  if 'tasks' = any (wants) then
    result := result || jsonb_build_object('tasks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'reference', t.reference, 'title', t.title, 'status', t.status,
        'risk_level', t.risk_level, 'due_at', t.due_at, 'completed_at', t.completed_at
      ) order by t.created_at desc)
      from public.tasks t
      join public.task_assignments ta on ta.task_id = t.id and ta.user_id = p_user_id
      where t.organisation_id = p_organisation_id
    ), '[]'::jsonb));
  end if;

  if 'disputes' = any (wants) then
    result := result || jsonb_build_object('disputes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'reference', d.reference, 'subject', d.subject, 'status', d.status,
        'opened_at', d.created_at, 'resolved_at', d.resolved_at,
        'outcome', (select dr.outcome from public.dispute_resolutions dr where dr.dispute_id = d.id)
      ) order by d.created_at desc)
      from public.disputes d
      where d.organisation_id = p_organisation_id and d.claimant_id = p_user_id
    ), '[]'::jsonb));
  end if;

  if 'evidence_manifest' = any (wants) then
    result := result || jsonb_build_object('evidence_manifest', coalesce((
      select jsonb_agg(jsonb_build_object(
        'task_reference', t.reference,
        'kind', ei.kind,
        'label', ei.label,
        'source', ei.source_kind,
        'versions', ei.current_version,
        'integrity', ei.integrity_status,
        'file_hash', (select ev.file_hash from public.evidence_versions ev
                       where ev.evidence_item_id = ei.id
                       order by ev.version_number desc limit 1),
        'uploaded_at', ei.created_at
      ) order by ei.created_at desc)
      from public.evidence_items ei
      join public.tasks t on t.id = ei.task_id
      where ei.organisation_id = p_organisation_id and ei.uploaded_by = p_user_id
    ), '[]'::jsonb));
  end if;

  return result;
end;
$$;

grant execute on function app.build_professional_export(uuid, uuid, jsonb, boolean)
  to authenticated, service_role;

-- ---------------------------------------------------------------------
-- request_export
-- ---------------------------------------------------------------------
create or replace function public.request_export(
  p_organisation_id uuid,
  p_scope text default 'professional_history',
  p_format app.export_format default 'json',
  p_sections jsonb default '["profile","skills","tier","reliability","validations","tasks","disputes"]'::jsonb
)
returns public.exports
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  result public.exports;
  payload jsonb;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = 'insufficient_privilege';
  end if;
  if p_organisation_id is not null and not app.is_member(p_organisation_id) then
    raise exception 'Sem acesso a esta organização' using errcode = 'insufficient_privilege';
  end if;

  payload := app.build_professional_export(p_organisation_id, actor, p_sections, false);

  insert into public.exports (
    organisation_id, requested_by, subject_user_id, scope, format, status,
    included_sections, payload, completed_at
  )
  values (
    p_organisation_id, actor, actor, p_scope, p_format, 'ready',
    p_sections, payload, now()
  )
  returning * into result;

  perform app.write_audit(p_organisation_id, 'export.created', 'export', result.id, null,
                          jsonb_build_object('scope', p_scope, 'format', p_format), null);

  return result;
end;
$$;

grant execute on function public.request_export(uuid, text, app.export_format, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Share links: expiring, revocable, access-logged.
-- ---------------------------------------------------------------------
create or replace function public.create_share_link(
  p_organisation_id uuid,
  p_label text,
  p_sections jsonb default '["profile","skills","tier"]'::jsonb,
  p_days_valid integer default 30,
  p_neutral boolean default true,
  p_max_views integer default null
)
returns table (share_link_id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  raw_token text;
  link public.share_links;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(p_days_valid, 0) <= 0 or p_days_valid > 365 then
    raise exception 'A validade da ligação deve estar entre 1 e 365 dias' using errcode = 'check_violation';
  end if;

  raw_token := encode(gen_random_bytes(32), 'hex');

  insert into public.share_links (
    organisation_id, owner_id, token_hash, label, included_sections,
    neutral_mode, expires_at, max_views
  )
  values (
    p_organisation_id, actor, encode(digest(raw_token, 'sha256'), 'hex'), p_label,
    p_sections, coalesce(p_neutral, true), now() + make_interval(days => p_days_valid), p_max_views
  )
  returning * into link;

  perform app.write_audit(p_organisation_id, 'share_link.created', 'share_link', link.id, null,
                          jsonb_build_object('sections', p_sections, 'expires_at', link.expires_at,
                                             'neutral_mode', link.neutral_mode), null);

  return query select link.id, raw_token, link.expires_at;
end;
$$;

grant execute on function public.create_share_link(uuid, text, jsonb, integer, boolean, integer) to authenticated;

-- Resolve a share link. Callable anonymously: the token is the credential.
create or replace function public.resolve_share_link(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  link public.share_links;
  payload jsonb;
begin
  select * into link
  from public.share_links
  where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex');

  if link.id is null then
    raise exception 'Ligação inválida' using errcode = 'no_data_found';
  end if;
  if link.revoked_at is not null then
    raise exception 'Esta ligação foi revogada' using errcode = 'check_violation';
  end if;
  if link.expires_at < now() then
    raise exception 'Esta ligação expirou' using errcode = 'check_violation';
  end if;
  if link.max_views is not null and link.view_count >= link.max_views then
    raise exception 'Esta ligação atingiu o número máximo de visualizações' using errcode = 'check_violation';
  end if;

  payload := app.build_professional_export(
    link.organisation_id, link.owner_id, link.included_sections, link.neutral_mode
  );

  update public.share_links set view_count = view_count + 1 where id = link.id;

  -- Every access is recorded, so the owner can see who opened the profile.
  insert into public.share_link_accesses (share_link_id, request_ip, request_user_agent)
  values (link.id,
          nullif(current_setting('app.request_ip', true), '')::inet,
          nullif(current_setting('app.request_user_agent', true), ''));

  return payload || jsonb_build_object('shared_label', link.label, 'expires_at', link.expires_at);
end;
$$;

grant execute on function public.resolve_share_link(text) to authenticated, anon;

create or replace function public.revoke_share_link(p_share_link_id uuid)
returns void
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  link public.share_links;
begin
  select * into link from public.share_links where id = p_share_link_id;
  if link.id is null or link.owner_id <> app.current_user_id() then
    raise exception 'Ligação não encontrada' using errcode = 'no_data_found';
  end if;
  update public.share_links set revoked_at = now() where id = p_share_link_id;
  perform app.write_audit(link.organisation_id, 'share_link.revoked', 'share_link', p_share_link_id,
                          null, null, null);
end;
$$;

grant execute on function public.revoke_share_link(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.exports enable row level security;
alter table public.share_links enable row level security;
alter table public.share_link_accesses enable row level security;
alter table public.consent_records enable row level security;
alter table public.data_deletion_requests enable row level security;
alter table public.exports force row level security;
alter table public.share_links force row level security;

grant select on public.exports to authenticated;
grant select, update on public.share_links to authenticated;
grant select on public.share_link_accesses to authenticated;
grant select, insert on public.consent_records to authenticated;
grant select, insert on public.data_deletion_requests to authenticated;

create policy exports_select on public.exports
  for select to authenticated
  using (requested_by = app.current_user_id() or subject_user_id = app.current_user_id());

create policy share_links_select on public.share_links
  for select to authenticated using (owner_id = app.current_user_id());
create policy share_links_update on public.share_links
  for update to authenticated
  using (owner_id = app.current_user_id())
  with check (owner_id = app.current_user_id());

create policy share_link_accesses_select on public.share_link_accesses
  for select to authenticated
  using (exists (
    select 1 from public.share_links sl
    where sl.id = share_link_accesses.share_link_id and sl.owner_id = app.current_user_id()
  ));

create policy consent_records_select on public.consent_records
  for select to authenticated
  using (user_id = app.current_user_id()
         or (organisation_id is not null and app.is_org_admin(organisation_id)));
create policy consent_records_insert on public.consent_records
  for insert to authenticated with check (user_id = app.current_user_id());

create policy deletion_requests_select on public.data_deletion_requests
  for select to authenticated
  using (user_id = app.current_user_id()
         or (organisation_id is not null and app.is_org_admin(organisation_id)));
create policy deletion_requests_insert on public.data_deletion_requests
  for insert to authenticated with check (user_id = app.current_user_id());
