create table public.invitations (
	id uuid primary key default gen_random_uuid(),
	company_id uuid not null references public.companies(id) on delete cascade,
	email text not null,
	invited_name text not null check (char_length(trim(invited_name)) between 2 and 120),
	role public.user_role not null check (role <> 'gestor'),
	token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
	status text not null default 'pendente' check (status in ('pendente', 'aceite', 'cancelado', 'expirado')),
	invited_by uuid not null,
	accepted_member_id uuid,
	expires_at timestamptz not null default (now() + interval '7 days'),
	accepted_at timestamptz,
	cancelled_at timestamptz,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	foreign key (invited_by, company_id) references public.company_members(id, company_id),
	foreign key (accepted_member_id, company_id) references public.company_members(id, company_id),
	check ((status = 'aceite') = (accepted_at is not null and accepted_member_id is not null)),
	check ((status = 'cancelado') = (cancelled_at is not null))
);

create unique index invitations_pending_email_idx
on public.invitations(company_id, lower(email))
where status = 'pendente';
create index invitations_company_created_idx on public.invitations(company_id, created_at desc);
create index invitations_expiry_idx on public.invitations(expires_at) where status = 'pendente';

alter table public.invitations enable row level security;

create policy invitations_manager_select on public.invitations for select to authenticated using (
	private.current_role(company_id) = 'gestor'
);

grant select on public.invitations to authenticated;

create or replace function private.audit_invitation_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
	action_name text;
	actor_member uuid;
begin
	if tg_op = 'INSERT' then
		action_name := 'convite_criado';
		actor_member := new.invited_by;
	elsif new.status = 'aceite' and old.status <> 'aceite' then
		action_name := 'convite_aceite';
		actor_member := new.accepted_member_id;
	elsif new.status = 'cancelado' and old.status <> 'cancelado' then
		action_name := 'convite_cancelado';
		actor_member := new.invited_by;
	elsif new.status = 'expirado' and old.status <> 'expirado' then
		action_name := 'convite_expirado';
		actor_member := new.invited_by;
	else
		return new;
	end if;

	insert into public.audit_logs(company_id, entity_type, entity_id, action, member_id, context)
	values (
		new.company_id,
		'invitation',
		new.id,
		action_name,
		actor_member,
		jsonb_build_object('funcao', new.role, 'estado', new.status)
	);
	if action_name = 'convite_aceite' then
		insert into public.audit_logs(company_id, entity_type, entity_id, action, member_id, context)
		values (
			new.company_id,
			'company_member',
			new.accepted_member_id,
			'membro_ativado',
			new.accepted_member_id,
			jsonb_build_object('funcao', new.role, 'invitation_id', new.id)
		);
	end if;
	return new;
end;
$$;
revoke all on function private.audit_invitation_change() from public, anon, authenticated;

create trigger audit_invitations after insert or update on public.invitations
for each row execute function private.audit_invitation_change();

create or replace function public.create_invitation(
	target_email text,
	target_name text,
	target_role public.user_role,
	target_token_hash text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
	manager public.company_members;
	invitation_id uuid;
begin
	select * into manager from public.company_members
	where profile_id = auth.uid() and role = 'gestor' and active
	limit 1;
	if manager.id is null then raise exception 'Sem autorização'; end if;
	if target_role = 'gestor' then raise exception 'Função inválida'; end if;
	if char_length(trim(target_name)) not between 2 and 120
		or char_length(trim(target_email)) not between 3 and 320
		or target_token_hash !~ '^[0-9a-f]{64}$' then
		raise exception 'Convite inválido';
	end if;

	insert into public.invitations(company_id, email, invited_name, role, token_hash, invited_by)
	values (manager.company_id, lower(trim(target_email)), trim(target_name), target_role, target_token_hash, manager.id)
	returning id into invitation_id;
	return invitation_id;
end;
$$;
revoke all on function public.create_invitation(text, text, public.user_role, text) from public, anon;
grant execute on function public.create_invitation(text, text, public.user_role, text) to authenticated;

create or replace function public.cancel_invitation(target_invitation uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
	update public.invitations invitation
	set status = 'cancelado', cancelled_at = now(), updated_at = now()
	where invitation.id = target_invitation
		and invitation.status = 'pendente'
		and private.current_role(invitation.company_id) = 'gestor';
	if not found then raise exception 'Convite indisponível'; end if;
end;
$$;
revoke all on function public.cancel_invitation(uuid) from public, anon;
grant execute on function public.cancel_invitation(uuid) to authenticated;

create or replace function public.accept_invitation(target_token_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
	user_id uuid := auth.uid();
	user_email text;
	invitation public.invitations;
	member_id uuid;
begin
	if user_id is null then raise exception 'Sessão inválida'; end if;
	select lower(email) into user_email from auth.users where id = user_id;
	select * into invitation from public.invitations
	where token_hash = target_token_hash
	for update;

	if invitation.id is null or invitation.status <> 'pendente' then
		raise exception 'Convite indisponível';
	end if;
	if invitation.expires_at <= now() then
		update public.invitations set status = 'expirado', updated_at = now()
		where id = invitation.id;
		return null;
	end if;
	if user_email is null or user_email <> lower(invitation.email) then
		raise exception 'Email não corresponde ao convite';
	end if;
	if exists(select 1 from public.company_members where profile_id = user_id and active) then
		raise exception 'O utilizador já pertence a uma empresa';
	end if;

	insert into public.profiles(id, name, email)
	values (user_id, invitation.invited_name, invitation.email)
	on conflict (id) do update set
		name = excluded.name,
		email = excluded.email,
		updated_at = now();

	insert into public.company_members(company_id, profile_id, role)
	values (invitation.company_id, user_id, invitation.role)
	returning id into member_id;

	update public.invitations set
		status = 'aceite',
		accepted_member_id = member_id,
		accepted_at = now(),
		updated_at = now()
	where id = invitation.id;

	return member_id;
end;
$$;
revoke all on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;
