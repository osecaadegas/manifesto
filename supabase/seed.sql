-- Pré-requisito: criar/invitar primeiro 1 gestor, 2 funcionários e 1 prestador
-- através da aplicação. Este seed não inclui palavras-passe nem cria credenciais.
do $$
declare
	demo_company uuid;
	manager_member uuid;
	manager_profile uuid;
	employees uuid[];
	provider_member uuid;
	provider_profile uuid;
	order_one constant uuid := '10000000-0000-4000-8000-000000000001';
	order_two constant uuid := '10000000-0000-4000-8000-000000000002';
	task_running constant uuid := '20000000-0000-4000-8000-000000000001';
	task_blocked constant uuid := '20000000-0000-4000-8000-000000000002';
	task_validation constant uuid := '20000000-0000-4000-8000-000000000003';
	task_rejected constant uuid := '20000000-0000-4000-8000-000000000004';
begin
	select company_id, id, profile_id into demo_company, manager_member, manager_profile
	from public.company_members where role = 'gestor' and active order by created_at limit 1;
	select array_agg(id order by created_at) into employees from (
		select id, created_at from public.company_members where company_id = demo_company and role = 'funcionario' and active order by created_at limit 2
	) selected_employees;
	select id, profile_id into provider_member, provider_profile from public.company_members
	where company_id = demo_company and role = 'prestador' and active order by created_at limit 1;
	if demo_company is null or coalesce(array_length(employees, 1), 0) < 2 or provider_member is null then
		raise exception 'Crie primeiro um gestor, dois funcionários e um prestador na empresa demo';
	end if;
	if exists(select 1 from public.work_orders where id = order_one) then
		raise notice 'Dados de demonstração já existentes'; return;
	end if;

	perform set_config('request.jwt.claim.sub', manager_profile::text, true);
	insert into public.work_orders(id, company_id, title, description, address, client_name, created_by) values
		(order_one, demo_company, 'Reabilitação - Piso 1', 'Trabalhos de reparação e acabamento.', 'Rua da Obra, 10, Lisboa', 'Cliente Demonstração', manager_member),
		(order_two, demo_company, 'Manutenção técnica', 'Intervenções preventivas nas instalações.', 'Avenida Central, 25, Porto', 'Edifício Norte', manager_member);
	insert into public.tasks(id, company_id, work_order_id, title, description, priority, due_at, created_by) values
		(task_running, demo_company, order_one, 'Preparar superfície', 'Limpar e preparar a parede.', 'alta', now() + interval '1 day', manager_member),
		(task_blocked, demo_company, order_one, 'Aplicar revestimento', 'Aplicar o revestimento definido.', 'urgente', now() - interval '1 day', manager_member),
		(task_validation, demo_company, order_two, 'Rever quadro elétrico', 'Verificação visual e aperto.', 'alta', now() + interval '2 days', manager_member),
		(task_rejected, demo_company, order_two, 'Testar iluminação', 'Confirmar todos os pontos de luz.', 'media', now() + interval '3 days', manager_member);
	insert into public.task_assignments(company_id, task_id, member_id, assigned_by) values
		(demo_company, task_running, employees[1], manager_member),
		(demo_company, task_blocked, employees[1], manager_member),
		(demo_company, task_validation, employees[2], manager_member),
		(demo_company, task_rejected, provider_member, manager_member);

	perform set_config('request.jwt.claim.sub', (select profile_id::text from public.company_members where id = employees[1]), true);
	update public.tasks set status = 'em_execucao' where id = task_running;
	insert into public.task_blocks(company_id, task_id, member_id, reason, details)
	values (demo_company, task_blocked, employees[1], 'falta_de_material', 'Material previsto para amanhã.');

	perform set_config('request.jwt.claim.sub', (select profile_id::text from public.company_members where id = employees[2]), true);
	update public.tasks set status = 'em_execucao' where id = task_validation;
	insert into public.evidences(company_id, task_id, work_order_id, member_id, storage_path, original_name, mime_type, size_bytes, location_status, task_status_at_submission)
	values (demo_company, task_validation, order_two, employees[2], demo_company || '/' || task_validation || '/seed-placeholder.jpg', 'prova-demo.jpg', 'image/jpeg', 1, 'indisponivel', 'em_execucao');
	update public.tasks set status = 'concluida_aguar_val' where id = task_validation;

	perform set_config('request.jwt.claim.sub', provider_profile::text, true);
	update public.tasks set status = 'em_execucao' where id = task_rejected;
	insert into public.evidences(company_id, task_id, work_order_id, member_id, storage_path, original_name, mime_type, size_bytes, location_status, task_status_at_submission)
	values (demo_company, task_rejected, order_two, provider_member, demo_company || '/' || task_rejected || '/seed-placeholder.jpg', 'prova-demo.jpg', 'image/jpeg', 1, 'recusada', 'em_execucao');
	update public.tasks set status = 'concluida_aguar_val' where id = task_rejected;
	perform set_config('request.jwt.claim.sub', manager_profile::text, true);
	insert into public.validations(company_id, task_id, manager_member_id, decision, note)
	values (demo_company, task_rejected, manager_member, 'rejeitada', 'A fotografia não mostra o resultado completo.');
end $$;
