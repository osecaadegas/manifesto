alter table public.evidences
	add column sha256 text,
	add column version integer not null default 1,
	add column active boolean not null default true,
	add column replaced_by uuid references public.evidences(id),
	add constraint evidences_sha256_format check (
		sha256 is null or sha256 ~ '^[0-9a-f]{64}$'
	),
	add constraint evidences_version_positive check (version > 0),
	add constraint evidences_replacement_state check (
		(active and replaced_by is null) or (not active and replaced_by is not null)
	);

create unique index evidences_active_content_idx
on public.evidences(task_id, sha256)
where active and sha256 is not null;

comment on column public.evidences.sha256 is
'SHA-256 do conteúdo do ficheiro, calculado no servidor antes do upload.';

comment on column public.evidences.version is
'Versão append-only da prova dentro da tarefa.';
