import Link from "next/link";
import { notFound } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { getRequestContext } from "@/services/request-context";

export const dynamic = "force-dynamic";

export default async function WorkOrderDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const context = await getRequestContext();
  if (!context) return null;
  const { id } = await params;
  const [{ data: order }, { data: tasks }] = await Promise.all([
    context.supabase
      .from("work_orders")
      .select("*")
      .eq("id", id)
      .eq("company_id", context.membership.company_id)
      .maybeSingle(),
    context.supabase
      .from("tasks")
      .select("id, title, status, priority, due_at")
      .eq("work_order_id", id)
      .order("created_at"),
  ]);
  if (!order) notFound();
  return (
    <>
      <AppNav />
      <main className="min-h-screen p-4 pb-24 md:ml-56 md:p-8">
        <article className="mx-auto max-w-3xl">
          <header>
            <p className="text-sm font-semibold text-slate-500">
              Ordem de trabalho
            </p>
            <h1 className="text-2xl font-bold">{order.title}</h1>
          </header>
          <section className="my-6 rounded-md border bg-white p-5">
            <p className="whitespace-pre-wrap">
              {order.description || "Sem descrição."}
            </p>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="font-bold">Morada</dt>
                <dd>{order.address}</dd>
              </div>
              <div>
                <dt className="font-bold">Cliente final</dt>
                <dd>{order.client_name || "Não indicado"}</dd>
              </div>
            </dl>
          </section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-bold">Tarefas</h2>
            {context.membership.role === "gestor" && (
              <Link
                href="/tasks/new"
                className="rounded-md bg-slate-950 px-3 py-2 text-sm text-white"
              >
                Adicionar tarefa
              </Link>
            )}
          </div>
          <div className="space-y-2">
            {tasks?.map((task) => (
              <Link
                key={task.id}
                href={`/tasks/${task.id}`}
                className="flex justify-between gap-3 rounded-md border bg-white p-4"
              >
                <strong>{task.title}</strong>
                <span className="text-xs">
                  {String(task.status).replaceAll("_", " ")}
                </span>
              </Link>
            ))}
          </div>
        </article>
      </main>
    </>
  );
}
