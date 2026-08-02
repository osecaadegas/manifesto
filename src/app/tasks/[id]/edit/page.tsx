import { notFound } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import { TaskForm } from "@/features/tasks/components/TaskForm";
import { getRequestContext } from "@/services/request-context";

export const dynamic = "force-dynamic";
export default async function EditTaskPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const context = await getRequestContext();
  if (!context || context.membership.role !== "gestor") return null;
  const { id } = await params;
  const [
    { data: task },
    { data: orders },
    { data: members },
    { data: assignment },
  ] = await Promise.all([
    context.supabase
      .from("tasks")
      .select("work_order_id, title, description, priority, due_at")
      .eq("id", id)
      .eq("company_id", context.membership.company_id)
      .maybeSingle(),
    context.supabase
      .from("work_orders")
      .select("id, title")
      .eq("company_id", context.membership.company_id),
    context.supabase
      .from("company_members")
      .select("id, role, profiles(name)")
      .eq("company_id", context.membership.company_id)
      .eq("active", true)
      .in("role", ["funcionario", "prestador"]),
    context.supabase
      .from("task_assignments")
      .select("member_id")
      .eq("task_id", id)
      .eq("active", true)
      .maybeSingle(),
  ]);
  if (!task) notFound();
  return (
    <>
      <AppNav />
      <main className="min-h-screen p-4 pb-24 md:ml-56 md:p-8">
        <div className="mx-auto max-w-xl">
          <h1 className="mb-6 text-2xl font-bold">Editar tarefa</h1>
          <div className="rounded-md border bg-white p-5">
            <TaskForm
              id={id}
              workOrders={(orders ?? []).map((item) => ({
                id: item.id,
                label: item.title,
              }))}
              members={(members ?? []).map((item) => {
                const profile = Array.isArray(item.profiles)
                  ? item.profiles[0]
                  : item.profiles;
                return {
                  id: item.id,
                  label: `${profile?.name ?? "Utilizador"} · ${item.role}`,
                };
              })}
              initialValues={{
                workOrderId: task.work_order_id,
                title: task.title,
                description: task.description ?? undefined,
                priority: task.priority,
                dueAt: task.due_at,
                responsibleMemberId: assignment?.member_id ?? null,
              }}
            />
          </div>
        </div>
      </main>
    </>
  );
}
