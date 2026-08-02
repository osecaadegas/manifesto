create extension if not exists pgcrypto;

create type public.user_role as enum ('gestor', 'funcionario', 'prestador');
create type public.task_status as enum (
	'planeada', 'atribuida', 'em_execucao', 'bloqueada',
	'concluida_aguar_val', 'aprovada', 'rejeitada'
);
create type public.task_priority as enum ('baixa', 'media', 'alta', 'urgente');
create type public.block_reason as enum (
	'falta_de_material', 'falta_de_acesso', 'dependencia_de_outro_trabalho',
	'equipamento_indisponivel', 'aguardar_decisao', 'outro'
);
create type public.validation_decision as enum ('aprovada', 'rejeitada');

create table public.companies (
	id uuid primary key default gen_random_uuid(),
	name text not null check (char_length(trim(name)) between 2 and 120),
	created_at timestamptz not null default now()
);

create table public.profiles (
	id uuid primary key references auth.users(id) on delete cascade,
	name text not null check (char_length(trim(name)) between 2 and 120),
	email text not null,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now()
);

create table public.company_members (
	id uuid primary key default gen_random_uuid(),
	company_id uuid not null references public.companies(id) on delete cascade,
	profile_id uuid not null references public.profiles(id) on delete cascade,
	role public.user_role not null,
	active boolean not null default true,
	created_at timestamptz not null default now(),
	unique (company_id, profile_id),
	unique (id, company_id)
);

create table public.work_orders (
	id uuid primary key default gen_random_uuid(),
	company_id uuid not null references public.companies(id) on delete cascade,
	title text not null check (char_length(trim(title)) between 2 and 160),
	description text,
	address text not null check (char_length(trim(address)) between 2 and 240),
	location_text text,
	client_name text,
	state text not null default 'aberta' check (state in ('aberta', 'em_curso', 'concluida', 'cancelada')),
	created_by uuid not null,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	unique (id, company_id),
	foreign key (created_by, company_id) references public.company_members(id, company_id)
);

create table public.tasks (
	id uuid primary key default gen_random_uuid(),
	company_id uuid not null references public.companies(id) on delete cascade,
	work_order_id uuid not null,
	title text not null check (char_length(trim(title)) between 2 and 160),
	description text,
	priority public.task_priority not null default 'media',
	due_at timestamptz,
	status public.task_status not null default 'planeada',
	observations text,
	started_at timestamptz,
	completed_at timestamptz,
	validated_at timestamptz,
	validated_by uuid,
	rejection_reason text,
	created_by uuid not null,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	unique (id, company_id),
	unique (id, company_id, work_order_id),
	foreign key (work_order_id, company_id) references public.work_orders(id, company_id) on delete cascade,
	foreign key (created_by, company_id) references public.company_members(id, company_id),
	foreign key (validated_by, company_id) references public.company_members(id, company_id)
);

create table public.task_assignments (
	id uuid primary key default gen_random_uuid(),
	company_id uuid not null references public.companies(id) on delete cascade,
	task_id uuid not null,
	member_id uuid not null,
	assigned_by uuid not null,
	active boolean not null default true,
	assigned_at timestamptz not null default now(),
	ended_at timestamptz,
	foreign key (task_id, company_id) references public.tasks(id, company_id) on delete cascade,
	foreign key (member_id, company_id) references public.company_members(id, company_id),
	foreign key (assigned_by, company_id) references public.company_members(id, company_id)
);
create unique index task_assignments_one_active_idx on public.task_assignments(task_id) where active;

create table public.task_blocks (
	id uuid primary key default gen_random_uuid(),
	company_id uuid not null references public.companies(id) on delete cascade,
	task_id uuid not null,
	member_id uuid not null,
	reason public.block_reason not null,
	details text,
	blocked_at timestamptz not null default now(),
	resolved_at timestamptz,
	foreign key (task_id, company_id) references public.tasks(id, company_id) on delete cascade,
	foreign key (member_id, company_id) references public.company_members(id, company_id),
	check (reason <> 'outro' or nullif(trim(details), '') is not null)
);

create table public.evidences (
	id uuid primary key default gen_random_uuid(),
	company_id uuid not null references public.companies(id) on delete cascade,
	task_id uuid not null,
	work_order_id uuid not null,
	member_id uuid not null,
	storage_path text not null unique,
	original_name text not null,
	mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
	size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
	server_captured_at timestamptz not null default now(),
	device_captured_at timestamptz,
	latitude double precision check (latitude between -90 and 90),
	longitude double precision check (longitude between -180 and 180),
	location_accuracy double precision check (location_accuracy >= 0),
	location_status text not null check (location_status in ('autorizada', 'recusada', 'indisponivel')),
	task_status_at_submission public.task_status not null,
	foreign key (task_id, company_id, work_order_id) references public.tasks(id, company_id, work_order_id) on delete cascade,
	foreign key (member_id, company_id) references public.company_members(id, company_id)
);

create table public.work_order_photos (
	id uuid primary key default gen_random_uuid(),
	company_id uuid not null references public.companies(id) on delete cascade,
	work_order_id uuid not null,
	member_id uuid not null,
	storage_path text not null unique,
	original_name text not null,
	mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp')),
	size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
	created_at timestamptz not null default now(),
	foreign key (work_order_id, company_id) references public.work_orders(id, company_id) on delete cascade,
	foreign key (member_id, company_id) references public.company_members(id, company_id)
);

create table public.validations (
	id uuid primary key default gen_random_uuid(),
	company_id uuid not null references public.companies(id) on delete cascade,
	task_id uuid not null,
	manager_member_id uuid not null,
	decision public.validation_decision not null,
	note text,
	created_at timestamptz not null default now(),
	foreign key (task_id, company_id) references public.tasks(id, company_id) on delete cascade,
	foreign key (manager_member_id, company_id) references public.company_members(id, company_id),
	check (decision <> 'rejeitada' or nullif(trim(note), '') is not null)
);

create table public.audit_logs (
	id bigint generated always as identity primary key,
	company_id uuid not null references public.companies(id) on delete cascade,
	entity_type text not null,
	entity_id uuid not null,
	action text not null,
	member_id uuid,
	server_created_at timestamptz not null default now(),
	previous_state public.task_status,
	next_state public.task_status,
	context jsonb not null default '{}'::jsonb,
	foreign key (member_id, company_id) references public.company_members(id, company_id)
);

create index company_members_company_idx on public.company_members(company_id);
create index company_members_profile_idx on public.company_members(profile_id);
create index work_orders_company_created_idx on public.work_orders(company_id, created_at desc);
create index tasks_company_status_idx on public.tasks(company_id, status);
create index tasks_company_due_idx on public.tasks(company_id, due_at);
create index tasks_work_order_idx on public.tasks(work_order_id);
create index tasks_created_idx on public.tasks(created_at desc);
create index assignments_member_active_idx on public.task_assignments(member_id, active);
create index assignments_company_idx on public.task_assignments(company_id);
create index evidences_task_idx on public.evidences(task_id, server_captured_at desc);
create index evidences_company_idx on public.evidences(company_id);
create index blocks_task_idx on public.task_blocks(task_id, blocked_at desc);
create index validations_task_idx on public.validations(task_id, created_at desc);
create index audit_company_created_idx on public.audit_logs(company_id, server_created_at desc);
create index audit_entity_idx on public.audit_logs(entity_type, entity_id, server_created_at desc);

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.current_member_id(target_company uuid)
returns uuid language sql stable security definer set search_path = '' as $$
	select id from public.company_members
	where company_id = target_company and profile_id = (select auth.uid()) and active
	limit 1
$$;

create or replace function private.current_role(target_company uuid)
returns public.user_role language sql stable security definer set search_path = '' as $$
	select role from public.company_members
	where company_id = target_company and profile_id = (select auth.uid()) and active
	limit 1
$$;

create or replace function private.is_assigned(target_task uuid, target_company uuid)
returns boolean language sql stable security definer set search_path = '' as $$
	select exists (
		select 1 from public.task_assignments
		where task_id = target_task and company_id = target_company and active
			and member_id = private.current_member_id(target_company)
	)
$$;

revoke all on function private.current_member_id(uuid) from public, anon;
revoke all on function private.current_role(uuid) from public, anon;
revoke all on function private.is_assigned(uuid, uuid) from public, anon;
grant execute on function private.current_member_id(uuid) to authenticated;
grant execute on function private.current_role(uuid) to authenticated;
grant execute on function private.is_assigned(uuid, uuid) to authenticated;

create or replace function private.audit_row(
	target_company uuid, target_type text, target_id uuid, target_action text,
	old_status public.task_status default null, new_status public.task_status default null,
	target_context jsonb default '{}'::jsonb
) returns void language plpgsql security definer set search_path = '' as $$
begin
	insert into public.audit_logs(company_id, entity_type, entity_id, action, member_id, previous_state, next_state, context)
	values (target_company, target_type, target_id, target_action,
		private.current_member_id(target_company), old_status, new_status, coalesce(target_context, '{}'::jsonb));
end;
$$;
revoke all on function private.audit_row(uuid, text, uuid, text, public.task_status, public.task_status, jsonb) from public, anon, authenticated;

create or replace function private.guard_task_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
	actor_role public.user_role := private.current_role(old.company_id);
	actor_member uuid := private.current_member_id(old.company_id);
	has_evidence boolean;
begin
	if new.company_id <> old.company_id or new.created_by <> old.created_by then
		raise exception 'Os campos de pertença da tarefa não podem ser alterados';
	end if;
	if actor_role is null then raise exception 'Utilizador sem acesso à empresa'; end if;

	if actor_role <> 'gestor' then
		if not private.is_assigned(old.id, old.company_id) then raise exception 'Tarefa não atribuída ao utilizador'; end if;
		if new.work_order_id is distinct from old.work_order_id
			or new.title is distinct from old.title or new.description is distinct from old.description
			or new.priority is distinct from old.priority or new.due_at is distinct from old.due_at
			or new.validated_at is distinct from old.validated_at or new.validated_by is distinct from old.validated_by
			or new.rejection_reason is distinct from old.rejection_reason then
			raise exception 'O trabalhador não pode alterar campos de gestão';
		end if;
	end if;

	if new.status is distinct from old.status then
		if not ((old.status = 'planeada' and new.status = 'atribuida' and actor_role = 'gestor')
			or (old.status = 'atribuida' and new.status in ('em_execucao', 'bloqueada'))
			or (old.status = 'em_execucao' and new.status in ('bloqueada', 'concluida_aguar_val'))
			or (old.status = 'bloqueada' and new.status = 'em_execucao')
			or (old.status = 'concluida_aguar_val' and new.status in ('aprovada', 'rejeitada') and actor_role = 'gestor')
			or (old.status = 'rejeitada' and new.status = 'em_execucao')) then
			raise exception 'Transição de estado não permitida: % -> %', old.status, new.status;
		end if;

		if new.status = 'concluida_aguar_val' then
			select exists(select 1 from public.evidences where task_id = old.id) into has_evidence;
			if not has_evidence then raise exception 'É necessária pelo menos uma fotografia de prova'; end if;
			new.completed_at := now();
		elsif new.status = 'em_execucao' then
			new.started_at := coalesce(old.started_at, now());
			new.completed_at := null;
			new.validated_at := null;
			new.validated_by := null;
		end if;
	end if;
	new.updated_at := now();
	return new;
end;
$$;

create or replace function private.guard_task_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
	if private.current_role(new.company_id) <> 'gestor'
		or private.current_member_id(new.company_id) <> new.created_by then
		raise exception 'Apenas um gestor da empresa pode criar tarefas';
	end if;
	if new.status <> 'planeada' or new.started_at is not null or new.completed_at is not null
		or new.validated_at is not null or new.validated_by is not null or new.rejection_reason is not null then
		raise exception 'Uma tarefa nova deve iniciar no estado Planeada';
	end if;
	return new;
end;
$$;

create trigger guard_task_insert before insert on public.tasks
for each row execute function private.guard_task_insert();

create trigger guard_task_change before update on public.tasks
for each row execute function private.guard_task_change();

create or replace function private.guard_work_order_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
	if new.company_id <> old.company_id or new.created_by <> old.created_by then
		raise exception 'A empresa e o criador da ordem não podem ser alterados';
	end if;
	new.updated_at := now();
	return new;
end;
$$;
create trigger guard_work_order_change before update on public.work_orders
for each row execute function private.guard_work_order_change();

create or replace function private.guard_assignment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
	target_role public.user_role;
	target_status public.task_status;
begin
	if private.current_role(new.company_id) <> 'gestor'
		or private.current_member_id(new.company_id) <> new.assigned_by then
		raise exception 'Apenas um gestor da empresa pode atribuir tarefas';
	end if;

	select role into target_role from public.company_members
	where id = new.member_id and company_id = new.company_id and active;
	if target_role not in ('funcionario', 'prestador') then
		raise exception 'A tarefa deve ser atribuída a um funcionário ou prestador ativo';
	end if;

	select status into target_status from public.tasks
	where id = new.task_id and company_id = new.company_id for update;
	if target_status not in ('planeada', 'atribuida') then
		raise exception 'O responsável só pode ser alterado antes do início da tarefa';
	end if;

	update public.task_assignments
	set active = false, ended_at = now()
	where task_id = new.task_id and active;

	if target_status = 'planeada' then
		update public.tasks set status = 'atribuida'
		where id = new.task_id and company_id = new.company_id;
	end if;
	return new;
end;
$$;
revoke all on function private.guard_assignment() from public, anon, authenticated;

create trigger guard_assignment before insert on public.task_assignments
for each row execute function private.guard_assignment();

create or replace function private.guard_evidence_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare actual_status public.task_status;
begin
	if new.member_id <> private.current_member_id(new.company_id)
		or not private.is_assigned(new.task_id, new.company_id) then
		raise exception 'A prova só pode ser submetida pelo responsável';
	end if;
	select status into actual_status from public.tasks
	where id = new.task_id and company_id = new.company_id;
	if actual_status not in ('em_execucao', 'rejeitada') then
		raise exception 'Não é possível submeter prova no estado atual';
	end if;
	new.task_status_at_submission := actual_status;
	new.server_captured_at := now();
	return new;
end;
$$;
create trigger guard_evidence_insert before insert on public.evidences
for each row execute function private.guard_evidence_insert();

create or replace function private.sync_blocked_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
	update public.tasks set status = 'bloqueada'
	where id = new.task_id and company_id = new.company_id;
	return new;
end;
$$;
create trigger sync_blocked_status after insert on public.task_blocks
for each row execute function private.sync_blocked_status();

create or replace function public.block_task(
	target_task uuid,
	selected_reason public.block_reason,
	details text default null
) returns public.tasks language plpgsql security invoker set search_path = '' as $$
declare
	target_company uuid;
	actor_member uuid;
	updated_task public.tasks;
begin
	select company_id into target_company from public.tasks where id = target_task;
	if target_company is null then raise exception 'Tarefa não encontrada'; end if;
	actor_member := private.current_member_id(target_company);

	insert into public.task_blocks(company_id, task_id, member_id, reason, details)
	values (target_company, target_task, actor_member, selected_reason, nullif(trim(details), ''));

	update public.tasks set status = 'bloqueada'
	where id = target_task
	returning * into updated_task;
	return updated_task;
end;
$$;

create or replace function public.resume_task(target_task uuid)
returns public.tasks language plpgsql security invoker set search_path = '' as $$
declare
	target_company uuid;
	updated_task public.tasks;
begin
	select company_id into target_company from public.tasks where id = target_task;
	if target_company is null then raise exception 'Tarefa não encontrada'; end if;

	update public.task_blocks set resolved_at = now()
	where task_id = target_task and company_id = target_company and resolved_at is null;

	update public.tasks set status = 'em_execucao'
	where id = target_task
	returning * into updated_task;
	return updated_task;
end;
$$;

revoke all on function public.block_task(uuid, public.block_reason, text) from public, anon;
revoke all on function public.resume_task(uuid) from public, anon;
grant execute on function public.block_task(uuid, public.block_reason, text) to authenticated;
grant execute on function public.resume_task(uuid) to authenticated;

create or replace function public.bootstrap_company(company_name text, display_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
	user_id uuid := auth.uid();
	company_id uuid;
begin
	if user_id is null then raise exception 'Sessão inválida'; end if;
	if exists(select 1 from public.company_members where profile_id = user_id) then
		raise exception 'O utilizador já pertence a uma empresa';
	end if;
	if char_length(trim(company_name)) not between 2 and 120
		or char_length(trim(display_name)) not between 2 and 120 then
		raise exception 'Nome inválido';
	end if;

	insert into public.profiles(id, name, email)
	select user_id, trim(display_name), email from auth.users where id = user_id
	on conflict (id) do update set name = excluded.name, updated_at = now();

	insert into public.companies(name) values (trim(company_name)) returning id into company_id;
	insert into public.company_members(company_id, profile_id, role)
	values (company_id, user_id, 'gestor');
	return company_id;
end;
$$;
revoke all on function public.bootstrap_company(text, text) from public, anon;
grant execute on function public.bootstrap_company(text, text) to authenticated;

create or replace function private.audit_changes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare action_name text;
begin
	if tg_table_name = 'work_orders' then
		action_name := case when tg_op = 'INSERT' then 'ordem_criada' else 'ordem_alterada' end;
		perform private.audit_row(new.company_id, 'work_order', new.id, action_name, null, null, jsonb_build_object('titulo', new.title));
	elsif tg_table_name = 'tasks' then
		action_name := case
			when tg_op = 'INSERT' then 'tarefa_criada'
			when new.status = 'aprovada' then 'aprovacao'
			when new.status = 'rejeitada' then 'rejeicao'
			when old.status = 'rejeitada' and new.status = 'em_execucao' then 'nova_submissao_iniciada'
			when new.status is distinct from old.status then 'estado_alterado'
			when new.due_at is distinct from old.due_at then 'prazo_alterado'
			else 'tarefa_alterada' end;
		perform private.audit_row(new.company_id, 'task', new.id, action_name,
			case when tg_op = 'UPDATE' then old.status else null end,
			new.status, jsonb_build_object('titulo', new.title));
	elsif tg_table_name = 'task_assignments' then
		perform private.audit_row(new.company_id, 'task', new.task_id,
			case when tg_op = 'INSERT' then 'atribuicao' else 'responsavel_alterado' end,
			null, null, jsonb_build_object('responsavel', new.member_id));
	elsif tg_table_name = 'task_blocks' then
		perform private.audit_row(new.company_id, 'task', new.task_id, 'bloqueio_registado', null, 'bloqueada',
			jsonb_build_object('motivo', new.reason, 'detalhes', new.details));
	elsif tg_table_name = 'evidences' then
		perform private.audit_row(new.company_id, 'task', new.task_id, 'prova_submetida', null, null,
			jsonb_build_object('evidence_id', new.id, 'localizacao', new.location_status));
	end if;
	return new;
end;
$$;

create trigger audit_work_orders after insert or update on public.work_orders for each row execute function private.audit_changes();
create trigger audit_tasks after insert or update on public.tasks for each row execute function private.audit_changes();
create trigger audit_assignments after insert or update on public.task_assignments for each row execute function private.audit_changes();
create trigger audit_blocks after insert on public.task_blocks for each row execute function private.audit_changes();
create trigger audit_evidences after insert on public.evidences for each row execute function private.audit_changes();

create or replace function private.apply_validation()
returns trigger language plpgsql security definer set search_path = '' as $$
declare assigned_member uuid;
begin
	if private.current_role(new.company_id) <> 'gestor'
		or private.current_member_id(new.company_id) <> new.manager_member_id then
		raise exception 'Apenas um gestor da empresa pode validar';
	end if;
	select member_id into assigned_member from public.task_assignments where task_id = new.task_id and active limit 1;
	if assigned_member = new.manager_member_id then raise exception 'Não pode aprovar a própria tarefa'; end if;
	update public.tasks set
		status = new.decision::text::public.task_status,
		validated_at = now(), validated_by = new.manager_member_id,
		rejection_reason = case when new.decision = 'rejeitada' then new.note else null end
	where id = new.task_id and company_id = new.company_id and status = 'concluida_aguar_val';
	if not found then raise exception 'A tarefa não está a aguardar validação'; end if;
	return new;
end;
$$;
create trigger apply_validation before insert on public.validations for each row execute function private.apply_validation();

create or replace function private.prevent_audit_mutation()
returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'O histórico operacional é imutável'; end;
$$;
create trigger audit_logs_immutable before update or delete on public.audit_logs
for each row execute function private.prevent_audit_mutation();

alter table public.companies enable row level security;
alter table public.profiles enable row level security;
alter table public.company_members enable row level security;
alter table public.work_orders enable row level security;
alter table public.tasks enable row level security;
alter table public.task_assignments enable row level security;
alter table public.task_blocks enable row level security;
alter table public.evidences enable row level security;
alter table public.work_order_photos enable row level security;
alter table public.validations enable row level security;
alter table public.audit_logs enable row level security;

create policy companies_select on public.companies for select to authenticated
using ((select private.current_member_id(id)) is not null);
create policy companies_manager_update on public.companies for update to authenticated
using ((select private.current_role(id)) = 'gestor') with check ((select private.current_role(id)) = 'gestor');

create policy profiles_select on public.profiles for select to authenticated using (
	id = (select auth.uid()) or exists (
		select 1 from public.company_members mine
		join public.company_members theirs on theirs.company_id = mine.company_id
		where mine.profile_id = (select auth.uid()) and mine.active and mine.role = 'gestor'
			and theirs.profile_id = profiles.id
	)
);
create policy profiles_self_update on public.profiles for update to authenticated
using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy members_select on public.company_members for select to authenticated using (
	profile_id = (select auth.uid()) or (select private.current_role(company_id)) = 'gestor'
	or id = (select private.current_member_id(company_id))
);
create policy members_manager_write on public.company_members for all to authenticated
using ((select private.current_role(company_id)) = 'gestor')
with check ((select private.current_role(company_id)) = 'gestor');

create policy work_orders_select on public.work_orders for select to authenticated using (
	(select private.current_role(company_id)) = 'gestor' or exists (
		select 1 from public.tasks t where t.work_order_id = work_orders.id
			and private.is_assigned(t.id, t.company_id)
	)
);
create policy work_orders_manager_insert on public.work_orders for insert to authenticated
with check ((select private.current_role(company_id)) = 'gestor' and created_by = (select private.current_member_id(company_id)));
create policy work_orders_manager_update on public.work_orders for update to authenticated
using ((select private.current_role(company_id)) = 'gestor')
with check ((select private.current_role(company_id)) = 'gestor');
create policy work_orders_manager_delete on public.work_orders for delete to authenticated
using ((select private.current_role(company_id)) = 'gestor');

create policy tasks_select on public.tasks for select to authenticated using (
	(select private.current_role(company_id)) = 'gestor' or (select private.is_assigned(id, company_id))
);
create policy tasks_manager_insert on public.tasks for insert to authenticated
with check ((select private.current_role(company_id)) = 'gestor' and created_by = (select private.current_member_id(company_id)));
create policy tasks_update on public.tasks for update to authenticated
using ((select private.current_role(company_id)) = 'gestor' or (select private.is_assigned(id, company_id)))
with check ((select private.current_role(company_id)) = 'gestor' or (select private.is_assigned(id, company_id)));

create policy assignments_select on public.task_assignments for select to authenticated using (
	(select private.current_role(company_id)) = 'gestor' or member_id = (select private.current_member_id(company_id))
);
create policy assignments_manager_write on public.task_assignments for all to authenticated
using ((select private.current_role(company_id)) = 'gestor')
with check ((select private.current_role(company_id)) = 'gestor' and assigned_by = (select private.current_member_id(company_id)));

create policy blocks_select on public.task_blocks for select to authenticated using (
	(select private.current_role(company_id)) = 'gestor' or (select private.is_assigned(task_id, company_id))
);
create policy blocks_worker_insert on public.task_blocks for insert to authenticated with check (
	member_id = (select private.current_member_id(company_id)) and (select private.is_assigned(task_id, company_id))
);
create policy blocks_worker_update on public.task_blocks for update to authenticated
using ((select private.is_assigned(task_id, company_id)))
with check ((select private.is_assigned(task_id, company_id)));

create policy evidences_select on public.evidences for select to authenticated using (
	(select private.current_role(company_id)) = 'gestor' or (select private.is_assigned(task_id, company_id))
);
create policy evidences_insert on public.evidences for insert to authenticated with check (
	member_id = (select private.current_member_id(company_id)) and (select private.is_assigned(task_id, company_id))
	and storage_path like company_id::text || '/' || task_id::text || '/%'
);
create policy order_photos_select on public.work_order_photos for select to authenticated using (
	(select private.current_role(company_id)) = 'gestor' or exists (
		select 1 from public.tasks t where t.work_order_id = work_order_photos.work_order_id
			and private.is_assigned(t.id, t.company_id)
	)
);
create policy order_photos_manager_insert on public.work_order_photos for insert to authenticated with check (
	(select private.current_role(company_id)) = 'gestor' and member_id = (select private.current_member_id(company_id))
);

create policy validations_select on public.validations for select to authenticated using (
	(select private.current_role(company_id)) = 'gestor' or (select private.is_assigned(task_id, company_id))
);
create policy validations_manager_insert on public.validations for insert to authenticated with check (
	(select private.current_role(company_id)) = 'gestor' and manager_member_id = (select private.current_member_id(company_id))
);
create policy audit_select on public.audit_logs for select to authenticated using (
	(select private.current_role(company_id)) = 'gestor' or (
		entity_type = 'task' and (select private.is_assigned(entity_id, company_id))
	)
);

grant select, insert, update, delete on public.companies, public.profiles, public.company_members,
	public.work_orders, public.tasks, public.task_assignments, public.task_blocks, public.evidences,
	public.work_order_photos, public.validations to authenticated;
grant select on public.audit_logs to authenticated;
grant usage, select on sequence public.audit_logs_id_seq to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidencias', 'evidencias', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
	allowed_mime_types = excluded.allowed_mime_types;

create policy evidence_objects_select on storage.objects for select to authenticated using (
	bucket_id = 'evidencias' and (select private.current_member_id(((storage.foldername(name))[1])::uuid)) is not null
	and (
		(select private.current_role(((storage.foldername(name))[1])::uuid)) = 'gestor'
		or (select private.is_assigned(((storage.foldername(name))[2])::uuid, ((storage.foldername(name))[1])::uuid))
	)
);
create policy evidence_objects_insert on storage.objects for insert to authenticated with check (
	bucket_id = 'evidencias' and (storage.foldername(name))[1] is not null and (storage.foldername(name))[2] is not null
	and (select private.is_assigned(((storage.foldername(name))[2])::uuid, ((storage.foldername(name))[1])::uuid))
	and owner_id = (select auth.uid()::text)
);
create policy evidence_objects_delete on storage.objects for delete to authenticated using (
	bucket_id = 'evidencias' and owner_id = (select auth.uid()::text)
	and (select private.is_assigned(((storage.foldername(name))[2])::uuid, ((storage.foldername(name))[1])::uuid))
);
