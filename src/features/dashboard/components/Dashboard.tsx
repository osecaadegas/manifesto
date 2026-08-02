import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { getRequestContext } from "@/services/request-context";

export default async function Dashboard() {
  const context = await getRequestContext();
  if (!context) return null;
  const { supabase, user, membership } = context;
  const now = new Date().toISOString();
  const approvedSince = new Date(now);
  approvedSince.setUTCDate(approvedSince.getUTCDate() - 7);
  const [
    active,
    running,
    blocked,
    overdue,
    validation,
    approved,
    urgent,
    currentBlocks,
  ] = await Promise.all([
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("company_id", membership.company_id)
      .in("status", [
        "planeada",
        "atribuida",
        "em_execucao",
        "bloqueada",
        "concluida_aguar_val",
        "rejeitada",
      ]),
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("company_id", membership.company_id)
      .eq("status", "em_execucao"),
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("company_id", membership.company_id)
      .eq("status", "bloqueada"),
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("company_id", membership.company_id)
      .lt("due_at", now)
      .not("status", "in", "(aprovada,rejeitada)"),
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("company_id", membership.company_id)
      .eq("status", "concluida_aguar_val"),
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("company_id", membership.company_id)
      .eq("status", "aprovada")
      .gte("validated_at", approvedSince.toISOString()),
    supabase
      .from("tasks")
      .select("id, title, status, priority, due_at")
      .eq("company_id", membership.company_id)
      .not("status", "in", "(aprovada,rejeitada)")
      .order("due_at", { ascending: true, nullsFirst: false })
      .limit(5),
    supabase
      .from("task_blocks")
      .select("id, reason, details, blocked_at, tasks(id, title)")
      .eq("company_id", membership.company_id)
      .is("resolved_at", null)
      .order("blocked_at", { ascending: false })
      .limit(5),
  ]);

  return (
    <>
      <AppNav />
      <div className="min-h-screen p-4 pb-24 md:ml-56 md:p-8">
        <header className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <div className="flex items-center gap-3">
            {membership.role === "gestor" && (
              <a
                href="/api/exports/tasks"
                className="rounded-md border bg-white px-3 py-2 text-sm font-semibold"
              >
                Exportar CSV
              </a>
            )}
            <span className="hidden text-sm text-slate-600 sm:inline">
              {user.email}
            </span>
          </div>
        </header>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <StatCard title="Tarefas ativas" value={String(active.count ?? 0)} />
          <StatCard title="Em execução" value={String(running.count ?? 0)} />
          <StatCard title="Bloqueadas" value={String(blocked.count ?? 0)} />
          <StatCard title="Atrasadas" value={String(overdue.count ?? 0)} />
          <StatCard
            title="A aguardar validação"
            value={String(validation.count ?? 0)}
          />
          {membership.role === "gestor" && (
            <StatCard
              title="Aprovadas nos últimos 7 dias"
              value={String(approved.count ?? 0)}
            />
          )}
        </div>
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <section>
            <h2 className="mb-3 font-semibold">Mais urgentes</h2>
            <div className="space-y-2">
              {urgent.data?.map((task) => (
                <Link
                  key={task.id}
                  href={`/tasks/${task.id}`}
                  className="block rounded-md border bg-white p-4"
                >
                  <strong>{task.title}</strong>
                  <p className="text-sm text-slate-600">
                    {task.due_at
                      ? new Intl.DateTimeFormat("pt-PT", {
                          dateStyle: "short",
                          timeStyle: "short",
                        }).format(new Date(task.due_at))
                      : "Sem prazo"}{" "}
                    · {task.priority}
                  </p>
                </Link>
              ))}
              {urgent.data?.length === 0 && (
                <p className="text-sm text-slate-600">Sem tarefas ativas.</p>
              )}
            </div>
          </section>
          <section>
            <h2 className="mb-3 font-semibold">Bloqueios atuais</h2>
            <div className="space-y-2">
              {currentBlocks.data?.map((block) => {
                const task = Array.isArray(block.tasks)
                  ? block.tasks[0]
                  : block.tasks;
                return (
                  <Link
                    key={block.id}
                    href={`/tasks/${task?.id}`}
                    className="block rounded-md border border-amber-200 bg-amber-50 p-4"
                  >
                    <strong>{task?.title}</strong>
                    <p className="text-sm text-amber-900">
                      {block.details ||
                        String(block.reason).replaceAll("_", " ")}
                    </p>
                  </Link>
                );
              })}
              {currentBlocks.data?.length === 0 && (
                <p className="text-sm text-slate-600">Sem bloqueios ativos.</p>
              )}
            </div>
          </section>
        </div>
      </div>
    </>
  );
}

function StatCard({ title, value }: { title: string; value: string }) {
  return (
    <div className="bg-white rounded-2xl p-5 shadow">
      <p className="text-sm text-slate-600">{title}</p>
      <p className="text-3xl font-bold mt-1">{value}</p>
    </div>
  );
}
