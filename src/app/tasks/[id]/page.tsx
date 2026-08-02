import Image from "next/image";
import { notFound } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { TaskActions } from "@/features/tasks/components/TaskActions";
import { getRequestContext } from "@/services/request-context";

export const dynamic = "force-dynamic";

export default async function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const context = await getRequestContext();
  if (!context) return null;
  const { id } = await params;
  const { data: task } = await context.supabase
    .from("tasks")
    .select("*, work_orders(title, address, client_name)")
    .eq("id", id)
    .eq("company_id", context.membership.company_id)
    .maybeSingle();
  if (!task) notFound();
  const [{ data: evidence }, { data: validations }, { data: audit }] =
    await Promise.all([
      context.supabase
        .from("evidences")
        .select(
          "id, storage_path, original_name, server_captured_at, location_status",
        )
        .eq("task_id", id)
        .order("server_captured_at", { ascending: false }),
      context.supabase
        .from("validations")
        .select("id, decision, note, created_at")
        .eq("task_id", id)
        .order("created_at", { ascending: false }),
      context.supabase
        .from("audit_logs")
        .select("id, action, server_created_at, previous_state, next_state")
        .eq("entity_type", "task")
        .eq("entity_id", id)
        .order("server_created_at", { ascending: false })
        .limit(20),
    ]);
  const signedEvidence = await Promise.all(
    (evidence ?? []).map(async (item) => {
      const { data } = await context.supabase.storage
        .from("evidencias")
        .createSignedUrl(item.storage_path, 300);
      return { ...item, url: data?.signedUrl ?? null };
    }),
  );
  const order = Array.isArray(task.work_orders)
    ? task.work_orders[0]
    : task.work_orders;
  return (
    <>
      <AppNav />
      <main className="min-h-screen px-4 pb-24 pt-6 md:ml-56 md:px-8">
        <article className="mx-auto max-w-3xl space-y-5">
          <header>
            <p className="text-sm font-semibold text-slate-500">
              {order?.title}
            </p>
            <h1 className="text-2xl font-bold">{task.title}</h1>
            <span className="mt-3 inline-block rounded bg-slate-900 px-3 py-1 text-sm font-semibold text-white">
              {String(task.status).replaceAll("_", " ")}
            </span>
          </header>
          <section className="rounded-md border border-slate-200 bg-white p-5">
            <h2 className="font-bold">Detalhes</h2>
            <p className="mt-2 whitespace-pre-wrap text-slate-700">
              {task.description || "Sem descrição."}
            </p>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="font-semibold">Morada</dt>
                <dd>{order?.address}</dd>
              </div>
              <div>
                <dt className="font-semibold">Prazo</dt>
                <dd>
                  {task.due_at
                    ? new Intl.DateTimeFormat("pt-PT", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(task.due_at))
                    : "Sem prazo"}
                </dd>
              </div>
            </dl>
            {task.rejection_reason && (
              <div className="mt-4 rounded-md bg-red-50 p-4">
                <h3 className="font-bold text-red-900">Tarefa rejeitada</h3>
                <p className="text-red-800">{task.rejection_reason}</p>
              </div>
            )}
            <TaskActions
              taskId={task.id}
              status={task.status}
              role={context.membership.role}
            />
          </section>
          <section>
            <h2 className="mb-3 text-lg font-bold">Provas fotográficas</h2>
            {signedEvidence.length === 0 ? (
              <p className="rounded-md border border-dashed border-slate-300 p-5 text-sm text-slate-600">
                Ainda não existem fotografias.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {signedEvidence.map(
                  (item) =>
                    item.url && (
                      <figure
                        key={item.id}
                        className="overflow-hidden rounded-md border bg-white"
                      >
                        <Image
                          src={item.url}
                          alt={`Prova: ${item.original_name}`}
                          width={480}
                          height={360}
                          unoptimized
                          className="aspect-square w-full object-cover"
                        />
                        <figcaption className="p-2 text-xs">
                          {new Intl.DateTimeFormat("pt-PT", {
                            dateStyle: "short",
                            timeStyle: "short",
                          }).format(new Date(item.server_captured_at))}
                          <br />
                          Localização: {item.location_status}
                        </figcaption>
                      </figure>
                    ),
                )}
              </div>
            )}
          </section>
          <section>
            <h2 className="mb-3 text-lg font-bold">Decisões e histórico</h2>
            {validations?.map((item) => (
              <div
                key={item.id}
                className="mb-2 rounded-md border bg-white p-4"
              >
                <strong>
                  {item.decision === "aprovada" ? "Aprovada" : "Rejeitada"}
                </strong>
                {item.note && <p className="mt-1 text-sm">{item.note}</p>}
              </div>
            ))}
            <ol className="mt-4 space-y-2 border-l-2 border-slate-200 pl-4">
              {audit?.map((item) => (
                <li key={item.id} className="text-sm">
                  <strong>{String(item.action).replaceAll("_", " ")}</strong>
                  <br />
                  <span className="text-slate-500">
                    {new Intl.DateTimeFormat("pt-PT", {
                      dateStyle: "short",
                      timeStyle: "short",
                    }).format(new Date(item.server_created_at))}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </article>
      </main>
    </>
  );
}
