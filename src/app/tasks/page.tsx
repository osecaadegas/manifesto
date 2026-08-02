import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { getRequestContext } from "@/services/request-context";

const statusLabels: Record<string, string> = {
  planeada: "Planeada",
  atribuida: "Atribuída",
  em_execucao: "Em execução",
  bloqueada: "Bloqueada",
  concluida_aguar_val: "A aguardar validação",
  aprovada: "Aprovada",
  rejeitada: "Rejeitada",
};

export const dynamic = "force-dynamic";

export default async function TasksPage() {
  const context = await getRequestContext();
  if (!context) return null;
  const { data: tasks, error } = await context.supabase
    .from("tasks")
    .select("id, title, status, priority, due_at, work_orders(title, address)")
    .eq("company_id", context.membership.company_id)
    .order("due_at", { ascending: true, nullsFirst: false });

  return (
    <>
      <AppNav />
      <main className="min-h-screen px-4 pb-24 pt-6 md:ml-56 md:px-8 md:pb-8">
        <header className="mx-auto mb-6 flex max-w-4xl items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-500">
              Trabalho operacional
            </p>
            <h1 className="text-2xl font-bold">Tarefas</h1>
          </div>
          {context.membership.role === "gestor" && (
            <Link
              href="/tasks/new"
              className="min-h-11 rounded-md bg-slate-950 px-4 py-3 text-sm font-semibold text-white"
            >
              Nova tarefa
            </Link>
          )}
        </header>
        <section className="mx-auto max-w-4xl space-y-3">
          {error && (
            <p className="rounded-md bg-red-50 p-4 text-red-800">
              Não foi possível carregar as tarefas.
            </p>
          )}
          {!error && tasks?.length === 0 && (
            <div className="rounded-md border border-dashed border-slate-300 bg-white p-8 text-center">
              <h2 className="font-semibold">Sem tarefas</h2>
              <p className="mt-1 text-sm text-slate-600">
                As tarefas atribuídas aparecem aqui.
              </p>
            </div>
          )}
          {tasks?.map((task) => {
            const order = Array.isArray(task.work_orders)
              ? task.work_orders[0]
              : task.work_orders;
            const overdue =
              task.due_at &&
              new Date(task.due_at) < new Date() &&
              !["aprovada", "rejeitada"].includes(task.status);
            return (
              <Link
                key={task.id}
                href={`/tasks/${task.id}`}
                className="block rounded-md border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-bold">{task.title}</h2>
                    <p className="mt-1 text-sm text-slate-600">
                      {order?.title ?? "Ordem de trabalho"}
                    </p>
                  </div>
                  <span className="rounded bg-slate-100 px-2 py-1 text-xs font-semibold">
                    {statusLabels[task.status] ?? task.status}
                  </span>
                </div>
                <div className="mt-4 flex flex-wrap gap-2 text-xs">
                  <span className="rounded border border-slate-200 px-2 py-1">
                    Prioridade: {task.priority}
                  </span>
                  {task.due_at && (
                    <span
                      className={`rounded border px-2 py-1 ${overdue ? "border-red-300 bg-red-50 text-red-800" : "border-slate-200"}`}
                    >
                      {overdue ? "Atrasada: " : "Prazo: "}
                      {new Intl.DateTimeFormat("pt-PT", {
                        dateStyle: "short",
                        timeStyle: "short",
                      }).format(new Date(task.due_at))}
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
        </section>
      </main>
    </>
  );
}
