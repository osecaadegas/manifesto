-- =====================================================================
-- MANIFESTO PLATFORM - 0006 Billing-ready architecture
-- No live payment provider in the Cliente Zero pilot. The data model and
-- entitlement checks exist so a provider (Stripe, Mollie, ...) can be
-- attached later without touching business code.
-- =====================================================================

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null,
  description text,
  monthly_price_cents integer not null default 0 check (monthly_price_cents >= 0),
  currency text not null default 'EUR',
  is_public boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.plan_entitlements (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans (id) on delete cascade,
  feature_key text not null,
  limit_value numeric,          -- null = unlimited
  is_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (plan_id, feature_key)
);

comment on column public.plan_entitlements.limit_value is
  'Numeric ceiling for the feature (seats, GB of storage, ...). NULL means unlimited.';

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null unique references public.organisations (id) on delete cascade,
  plan_id uuid not null references public.plans (id),
  status app.subscription_status not null default 'trialing',
  provider text not null default 'test' check (provider in ('test', 'stripe', 'mollie', 'manual')),
  provider_customer_id text,
  provider_subscription_id text,
  seats_purchased integer,
  trial_ends_at timestamptz,
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz not null default now() + interval '30 days',
  cancel_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.usage_records (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  metric text not null,
  quantity numeric not null default 0,
  recorded_for date not null default current_date,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (organisation_id, metric, recorded_for)
);

create index usage_records_by_org on public.usage_records (organisation_id, recorded_for desc);

-- ---------------------------------------------------------------------
-- feature_flags: platform-wide or per-organisation toggles
-- ---------------------------------------------------------------------
create table public.feature_flags (
  id uuid primary key default gen_random_uuid(),
  key text not null,
  organisation_id uuid references public.organisations (id) on delete cascade,
  is_enabled boolean not null default false,
  description text,
  updated_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index feature_flags_global_key on public.feature_flags (key) where organisation_id is null;
create unique index feature_flags_org_key on public.feature_flags (key, organisation_id) where organisation_id is not null;

create trigger plans_touch before update on public.plans
  for each row execute function app.touch_updated_at();
create trigger subscriptions_touch before update on public.subscriptions
  for each row execute function app.touch_updated_at();
create trigger feature_flags_touch before update on public.feature_flags
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- Effective entitlements for an organisation.
-- While `billing_enforcement_enabled` is false (pilot default) all limits
-- are reported as unlimited, so the pilot can never be blocked by billing.
-- ---------------------------------------------------------------------
create or replace function app.effective_entitlements(p_organisation_id uuid)
returns table (
  plan_code text,
  status app.subscription_status,
  enforcement_enabled boolean,
  seat_limit integer,
  storage_limit_mb numeric,
  features jsonb
)
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare
  enforce boolean;
begin
  select coalesce(os.billing_enforcement_enabled, false) into enforce
  from public.organisation_settings os
  where os.organisation_id = p_organisation_id;

  return query
  select
    coalesce(pl.code, 'pilot'),
    coalesce(s.status, 'trialing'::app.subscription_status),
    coalesce(enforce, false),
    case when coalesce(enforce, false) then
      (select pe.limit_value::integer from public.plan_entitlements pe
       where pe.plan_id = pl.id and pe.feature_key = 'seats' and pe.is_enabled)
    else null end,
    case when coalesce(enforce, false) then
      (select pe.limit_value from public.plan_entitlements pe
       where pe.plan_id = pl.id and pe.feature_key = 'storage_mb' and pe.is_enabled)
    else null end,
    coalesce(
      (select jsonb_object_agg(pe.feature_key, jsonb_build_object('enabled', pe.is_enabled, 'limit', pe.limit_value))
       from public.plan_entitlements pe where pe.plan_id = pl.id),
      '{}'::jsonb
    )
  from (select 1) dummy
  left join public.subscriptions s on s.organisation_id = p_organisation_id
  left join public.plans pl on pl.id = s.plan_id;
end;
$$;

grant execute on function app.effective_entitlements(uuid) to authenticated, service_role;

create or replace function app.feature_enabled(p_key text, p_organisation_id uuid default null)
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select coalesce(
    (select f.is_enabled from public.feature_flags f
      where f.key = p_key and f.organisation_id = p_organisation_id),
    (select f.is_enabled from public.feature_flags f
      where f.key = p_key and f.organisation_id is null),
    false
  );
$$;

grant execute on function app.feature_enabled(text, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Seed the pilot plans (idempotent).
-- ---------------------------------------------------------------------
insert into public.plans (code, name, description, monthly_price_cents, sort_order)
values
  ('pilot',      'Cliente Zero (Piloto)', 'Plano de piloto privado. Sem cobrança, sem limites aplicados.', 0, 0),
  ('starter',    'Starter',    'Até 25 lugares.',  4900, 1),
  ('growth',     'Growth',     'Até 100 lugares.', 14900, 2),
  ('enterprise', 'Enterprise', 'Lugares e armazenamento negociados.', 0, 3)
on conflict (code) do nothing;

insert into public.plan_entitlements (plan_id, feature_key, limit_value, is_enabled)
select p.id, v.feature_key, v.limit_value, true
from public.plans p
join (values
  ('pilot', 'seats', null::numeric),
  ('pilot', 'storage_mb', null),
  ('pilot', 'ai_assistant', null),
  ('pilot', 'independent_audit', null),
  ('starter', 'seats', 25),
  ('starter', 'storage_mb', 10240),
  ('growth', 'seats', 100),
  ('growth', 'storage_mb', 51200),
  ('growth', 'ai_assistant', null),
  ('enterprise', 'seats', null),
  ('enterprise', 'storage_mb', null),
  ('enterprise', 'ai_assistant', null),
  ('enterprise', 'independent_audit', null)
) as v(plan_code, feature_key, limit_value) on v.plan_code = p.code
on conflict (plan_id, feature_key) do nothing;

insert into public.feature_flags (key, is_enabled, description)
values
  ('billing_enforcement', false, 'Aplicar limites de plano. Desligado durante o piloto privado.'),
  ('ai_assistant', true, 'Assistente de mediação (não vinculativo).'),
  ('email_notifications', false, 'Envio de notificações por email.'),
  ('push_notifications', false, 'Notificações push para a aplicação móvel.'),
  ('malware_scanning', false, 'Integração de análise antivírus para evidências.')
on conflict (key) where organisation_id is null do nothing;

-- Give every new organisation the pilot subscription automatically.
create or replace function app.create_default_subscription()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  pilot_plan uuid;
begin
  select id into pilot_plan from public.plans where code = 'pilot';
  if pilot_plan is not null then
    insert into public.subscriptions (organisation_id, plan_id, status, provider, trial_ends_at)
    values (new.id, pilot_plan, 'trialing', 'test', now() + interval '18 months')
    on conflict (organisation_id) do nothing;
  end if;
  return new;
end;
$$;

create trigger organisations_default_subscription
  after insert on public.organisations
  for each row execute function app.create_default_subscription();

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.plans enable row level security;
alter table public.plan_entitlements enable row level security;
alter table public.subscriptions enable row level security;
alter table public.usage_records enable row level security;
alter table public.feature_flags enable row level security;

alter table public.subscriptions force row level security;
alter table public.usage_records force row level security;

grant select on public.plans, public.plan_entitlements, public.feature_flags to authenticated;
grant select on public.subscriptions, public.usage_records to authenticated;

create policy plans_select on public.plans
  for select to authenticated using (is_public or app.is_platform_admin());
create policy plan_entitlements_select on public.plan_entitlements
  for select to authenticated using (true);
create policy feature_flags_select on public.feature_flags
  for select to authenticated
  using (organisation_id is null or app.is_member(organisation_id));
create policy subscriptions_select on public.subscriptions
  for select to authenticated using (app.is_member(organisation_id));
create policy usage_records_select on public.usage_records
  for select to authenticated using (app.is_org_admin(organisation_id));
