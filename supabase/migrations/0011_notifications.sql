-- =====================================================================
-- MANIFESTO PLATFORM - 0011 Notifications
-- In-app notifications are delivered now; email and push are modelled as
-- queued deliveries so adapters can be added without schema changes.
-- =====================================================================

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  entity_type text,
  entity_id uuid,
  -- Deep link used by both the web app and the future mobile app.
  action_path text,
  severity text not null default 'info' check (severity in ('info', 'success', 'warning', 'critical')),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_by_user on public.notifications (user_id, created_at desc);
create index notifications_unread on public.notifications (user_id) where read_at is null;

create table public.notification_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  organisation_id uuid references public.organisations (id) on delete cascade,
  kind text not null,
  channel app.notification_channel not null,
  is_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, organisation_id, kind, channel)
);
create trigger notification_preferences_touch before update on public.notification_preferences
  for each row execute function app.touch_updated_at();

-- Outbox for channels that leave the database (email, push).
create table public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications (id) on delete cascade,
  channel app.notification_channel not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notification_deliveries_pending on public.notification_deliveries (status, created_at)
  where status = 'queued';
create trigger notification_deliveries_touch before update on public.notification_deliveries
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- app.notify - the only way notifications are created.
-- Respects per-user preferences and queues external channels.
-- ---------------------------------------------------------------------
create or replace function app.notify(
  p_organisation_id uuid,
  p_user_id uuid,
  p_kind text,
  p_title text,
  p_body text default '',
  p_entity_type text default null,
  p_entity_id uuid default null,
  p_severity text default 'info',
  p_action_path text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  notification_id uuid;
  wants_in_app boolean;
  target_channel app.notification_channel;
begin
  if p_user_id is null then
    return null;
  end if;

  select coalesce(
    (select np.is_enabled from public.notification_preferences np
      where np.user_id = p_user_id
        and np.kind = p_kind
        and np.channel = 'in_app'
        and (np.organisation_id = p_organisation_id or np.organisation_id is null)
      order by np.organisation_id nulls last
      limit 1),
    true
  ) into wants_in_app;

  if not wants_in_app then
    return null;
  end if;

  insert into public.notifications (
    organisation_id, user_id, kind, title, body, entity_type, entity_id, severity, action_path
  )
  values (
    p_organisation_id, p_user_id, p_kind, p_title, coalesce(p_body, ''),
    p_entity_type, p_entity_id, coalesce(p_severity, 'info'),
    coalesce(p_action_path,
      case p_entity_type
        when 'task' then '/tasks/' || p_entity_id::text
        when 'dispute' then '/disputes/' || p_entity_id::text
        when 'tier' then '/tier'
        else null
      end)
  )
  returning id into notification_id;

  -- Queue external channels the user has explicitly enabled.
  foreach target_channel in array array['email', 'push']::app.notification_channel[] loop
    if exists (
      select 1 from public.notification_preferences np
      where np.user_id = p_user_id
        and np.kind = p_kind
        and np.channel = target_channel
        and np.is_enabled
    ) and app.feature_enabled(
      case target_channel when 'email' then 'email_notifications' else 'push_notifications' end,
      p_organisation_id
    ) then
      insert into public.notification_deliveries (notification_id, channel)
      values (notification_id, target_channel);
    end if;
  end loop;

  return notification_id;
end;
$$;

grant execute on function app.notify(uuid, uuid, text, text, text, text, uuid, text, text)
  to authenticated, service_role;

create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  affected integer;
begin
  update public.notifications
  set read_at = now()
  where user_id = app.current_user_id()
    and read_at is null
    and (p_ids is null or id = any (p_ids));
  get diagnostics affected = row_count;
  return affected;
end;
$$;

grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

-- ---------------------------------------------------------------------
-- RLS - a notification is strictly personal.
-- ---------------------------------------------------------------------
alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.notification_deliveries enable row level security;

alter table public.notifications force row level security;
alter table public.notification_preferences force row level security;

grant select, update on public.notifications to authenticated;
grant select, insert, update, delete on public.notification_preferences to authenticated;

create policy notifications_select on public.notifications
  for select to authenticated using (user_id = app.current_user_id());
create policy notifications_update on public.notifications
  for update to authenticated
  using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

create policy notification_preferences_all on public.notification_preferences
  for all to authenticated
  using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());
