-- =====================================================================
-- MANIFESTO PLATFORM - 0001 Foundation
-- Extensions, roles, enums, helper functions, audit primitives.
-- Every later migration depends on this file.
-- =====================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------
-- Roles (already present on Supabase; created defensively for local dev)
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end
$$;

create schema if not exists app;
grant usage on schema app to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Enumerations - business vocabulary lives in the database
-- ---------------------------------------------------------------------
create type app.membership_role as enum (
  'super_admin',
  'org_owner',
  'manager',
  'professional',
  'auditor',
  'mentor'
);

create type app.membership_status as enum ('invited', 'active', 'suspended', 'left');

create type app.organisation_status as enum ('trial', 'active', 'suspended', 'closed');

create type app.skill_scope as enum ('global', 'organisation');

create type app.skill_status as enum ('active', 'archived');

create type app.professional_skill_status as enum (
  'not_assessed',
  'in_development',
  'demonstrated',
  'validated',
  'advanced',
  'expired',
  'disputed'
);

create type app.task_status as enum (
  'draft',
  'scheduled',
  'assigned',
  'accepted',
  'in_progress',
  'blocked',
  'submitted',
  'under_review',
  'correction_requested',
  'validated',
  'rejected',
  'disputed',
  'non_decision',
  'cancelled',
  'archived'
);

create type app.task_priority as enum ('low', 'normal', 'high', 'urgent');

create type app.risk_level as enum ('low', 'medium', 'high', 'critical');

create type app.evidence_kind as enum (
  'text',
  'photo',
  'video',
  'document',
  'checklist',
  'link',
  'time_log',
  'measurement',
  'before_after',
  'comment'
);

create type app.evidence_source_kind as enum (
  'professional_submission',
  'manager_validation',
  'independent_auditor',
  'system_event',
  'erp_integration',
  'sensor_device',
  'customer_confirmation',
  'peer_confirmation',
  'public_record'
);

create type app.evidence_integrity_status as enum ('pending', 'verified', 'suspect', 'quarantined', 'missing');

create type app.confidence_level as enum (
  'insufficient_evidence',
  'low_confidence',
  'medium_confidence',
  'high_confidence',
  'verified'
);

create type app.validation_decision as enum (
  'approve',
  'approve_with_observations',
  'request_correction',
  'reject',
  'escalate_to_auditor',
  'conflict_of_interest',
  'non_decision'
);

create type app.validation_state as enum ('pending', 'recorded', 'awaiting_second_reviewer', 'superseded', 'reversed');

create type app.tier_code as enum ('A', 'B', 'C', 'D', 'E', 'F');

create type app.tier_sublevel as enum (
  'A++', 'A+', 'A', 'A-',
  'B++', 'B+', 'B', 'B-',
  'C++', 'C+', 'C', 'C-',
  'D++', 'D+', 'D', 'D-',
  'E++', 'E+', 'E', 'E-',
  'F', 'F-'
);

create type app.tier_movement as enum ('initial', 'progression', 'stable', 'reduction', 'manual_override', 'reversal', 'blocked');

create type app.workload_alert_level as enum ('info', 'warning', 'critical', 'blocking');

create type app.dispute_status as enum (
  'draft',
  'submitted',
  'awaiting_response',
  'evidence_collection',
  'under_independent_review',
  'non_decision',
  'resolved',
  'withdrawn',
  'escalated'
);

create type app.non_decision_reason as enum (
  'insufficient_evidence',
  'contradictory_evidence',
  'conflict_of_interest',
  'reviewer_unavailable',
  'consequence_too_serious',
  'fraud_signal',
  'confidence_below_threshold'
);

create type app.non_decision_status as enum ('open', 'evidence_requested', 'under_review', 'closed');

create type app.development_status as enum ('proposed', 'active', 'in_review', 'completed', 'abandoned');

create type app.notification_channel as enum ('in_app', 'email', 'push');

create type app.export_format as enum ('json', 'csv', 'pdf', 'evidence_manifest');

create type app.export_status as enum ('requested', 'processing', 'ready', 'failed', 'expired');

create type app.subscription_status as enum ('trialing', 'active', 'past_due', 'cancelled', 'paused');

create type app.security_event_kind as enum (
  'sign_in_success',
  'sign_in_failure',
  'password_reset_requested',
  'session_revoked',
  'rate_limit_hit',
  'permission_denied',
  'impersonation_started',
  'impersonation_ended',
  'suspicious_upload',
  'tenant_isolation_violation'
);

create type app.claim_status as enum ('self_declared', 'organisation_validated', 'independently_audited', 'disputed', 'expired');

-- ---------------------------------------------------------------------
-- Helper: updated_at maintenance
-- ---------------------------------------------------------------------
create or replace function app.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Helper: block updates/deletes on append-only tables
-- ---------------------------------------------------------------------
create or replace function app.forbid_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Table %.% is append-only; % is not permitted',
    tg_table_schema, tg_table_name, tg_op
    using errcode = 'restrict_violation';
end;
$$;

-- ---------------------------------------------------------------------
-- Current actor. On Supabase auth.uid() reads the verified JWT.
-- The local development shim reproduces the same contract.
-- ---------------------------------------------------------------------
create or replace function app.current_user_id()
returns uuid
language plpgsql
stable
as $$
declare
  uid uuid;
begin
  begin
    execute 'select auth.uid()' into uid;
  exception when others then
    uid := nullif(current_setting('app.user_id', true), '')::uuid;
  end;
  return uid;
end;
$$;

comment on function app.current_user_id() is
  'Identity of the caller. Never trust a client-supplied id: this reads the verified JWT.';
