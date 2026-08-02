import { AppNav } from "@/components/app-nav";
import { TaskForm } from "@/features/tasks/components/TaskForm";
import { getRequestContext } from "@/services/request-context";

export const dynamic = "force-dynamic";

export default async function NewTaskPage() {
  const context = await getRequestContext();
  if (!context || context.membership.role !== "gestor")
    return <p className="p-6">Sem autorização.</p>;
  const [{ data: orders }, { data: members }] = await Promise.all([
    context.supabase
      .from("work_orders")
      .select("id, title")
      .eq("company_id", context.membership.company_id)
      .order("created_at", { ascending: false }),
    context.supabase
      .from("company_members")
      .select("id, role, profiles(name)")
      .eq("company_id", context.membership.company_id)
      .eq("active", true)
      .in("role", ["funcionario", "prestador"]),
  ]);
  return (
    <>
      <AppNav />
      <main className="min-h-screen px-4 pb-24 pt-6 md:ml-56 md:px-8">
        <div className="mx-auto max-w-xl">
          <p className="text-sm font-semibold text-slate-500">Planeamento</p>
          <h1 className="mb-6 text-2xl font-bold">Nova tarefa</h1>
          <div className="rounded-md border border-slate-200 bg-white p-5">
            <TaskForm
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
                  label: `${profile?.name ?? "Utilizador"} · ${item.role === "prestador" ? "Prestador" : "Funcionário"}`,
                };
              })}
            />
          </div>
        </div>
      </main>
    </>
  );
}
