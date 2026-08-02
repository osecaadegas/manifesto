import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDirectory = join(process.cwd(), "supabase/migrations");
const migration = readdirSync(migrationsDirectory)
  .filter((fileName) => fileName.endsWith(".sql"))
  .sort()
  .map((fileName) => readFileSync(join(migrationsDirectory, fileName), "utf8"))
  .join("\n");

describe("guardas críticas da migration", () => {
  it("ativa RLS em todas as tabelas operacionais", () => {
    for (const table of [
      "companies",
      "profiles",
      "company_members",
      "work_orders",
      "tasks",
      "task_assignments",
      "task_blocks",
      "evidences",
      "work_order_photos",
      "validations",
      "audit_logs",
      "invitations",
    ]) {
      expect(migration).toContain(
        `alter table public.${table} enable row level security`,
      );
    }
  });

  it("limita tarefas de trabalhadores às respetivas atribuições", () => {
    expect(migration).toMatch(
      /create policy tasks_select[\s\S]*private\.is_assigned\(id, company_id\)/,
    );
    expect(migration).toMatch(
      /task_assignments[\s\S]*foreign key \(member_id, company_id\)/,
    );
  });

  it("isola relações operacionais pela empresa", () => {
    expect(migration).toContain(
      "foreign key (work_order_id, company_id) references public.work_orders(id, company_id)",
    );
    expect(migration).toContain(
      "foreign key (task_id, company_id, work_order_id) references public.tasks(id, company_id, work_order_id)",
    );
  });

  it("impede trabalhadores de validar e de aprovar a própria tarefa", () => {
    expect(migration).toContain(
      "private.current_role(new.company_id) <> 'gestor'",
    );
    expect(migration).toContain(
      "if assigned_member = new.manager_member_id then raise exception 'Não pode aprovar a própria tarefa'",
    );
  });

  it("exige fotografia antes da conclusão", () => {
    expect(migration).toContain(
      "if not has_evidence then raise exception 'É necessária pelo menos uma fotografia de prova'",
    );
  });

  it("exige fundamentação ao rejeitar", () => {
    expect(migration).toContain(
      "check (decision <> 'rejeitada' or nullif(trim(note), '') is not null)",
    );
  });

  it("permite retomar uma tarefa rejeitada sem permitir aprovação direta", () => {
    expect(migration).toContain(
      "old.status = 'rejeitada' and new.status = 'em_execucao'",
    );
    expect(migration).not.toContain(
      "old.status = 'planeada' and new.status = 'aprovada'",
    );
  });

  it("mantém o histórico imutável", () => {
    expect(migration).toContain(
      "create trigger audit_logs_immutable before update or delete on public.audit_logs",
    );
  });

  it("guarda o hash e impede provas ativas duplicadas na mesma tarefa", () => {
    expect(migration).toContain("add column sha256 text");
    expect(migration).toContain("add column version integer not null default 1");
    expect(migration).toContain("add column active boolean not null default true");
    expect(migration).toMatch(
      /create unique index evidences_active_content_idx\s+on public\.evidences\(task_id, sha256\)\s+where active and sha256 is not null/,
    );
  });

  it("aceita convites de utilização única sem guardar o token original", () => {
    expect(migration).toContain("token_hash text not null unique");
    expect(migration).toContain("for update;");
    expect(migration).toContain("user_email <> lower(invitation.email)");
    expect(migration).toContain("invitation.expires_at <= now()");
    expect(migration).toContain("status = 'aceite'");
    expect(migration).not.toMatch(/public\.invitations[\s\S]*\btoken text\b/);
  });
});
