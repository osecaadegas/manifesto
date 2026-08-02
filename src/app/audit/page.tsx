import { AppNav } from "@/components/app-nav";
import { getRequestContext } from "@/services/request-context";

export const dynamic = "force-dynamic";
export default async function AuditPage() {
  const context = await getRequestContext();
  if (!context) return null;
  const { data } = await context.supabase
    .from("audit_logs")
    .select(
      "id, entity_type, entity_id, action, server_created_at, previous_state, next_state",
    )
    .eq("company_id", context.membership.company_id)
    .order("server_created_at", { ascending: false })
    .limit(100);
  return (
    <>
      <AppNav />
      <main className="min-h-screen p-4 pb-24 md:ml-56 md:p-8">
        <div className="mx-auto max-w-4xl">
          <h1 className="mb-6 text-2xl font-bold">Histórico operacional</h1>
          <ol className="space-y-2">
            {data?.map((item) => (
              <li key={item.id} className="rounded-md border bg-white p-4">
                <strong>{String(item.action).replaceAll("_", " ")}</strong>
                <p className="text-sm text-slate-600">
                  {item.entity_type} ·{" "}
                  {new Intl.DateTimeFormat("pt-PT", {
                    dateStyle: "medium",
                    timeStyle: "medium",
                  }).format(new Date(item.server_created_at))}
                </p>
                {item.previous_state !== item.next_state && (
                  <p className="mt-1 text-xs">
                    {item.previous_state ?? "-"} → {item.next_state ?? "-"}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </div>
      </main>
    </>
  );
}
