import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { getRequestContext } from "@/services/request-context";

export const dynamic = "force-dynamic";

export default async function WorkOrdersPage() {
  const context = await getRequestContext();
  if (!context) return null;
  const { data: orders } = await context.supabase
    .from("work_orders")
    .select("id, title, address, client_name, state, created_at")
    .eq("company_id", context.membership.company_id)
    .order("created_at", { ascending: false });
  return (
    <>
      <AppNav />
      <main className="min-h-screen p-4 pb-24 md:ml-56 md:p-8">
        <div className="mx-auto max-w-4xl">
          <div className="mb-6 flex items-center justify-between gap-3">
            <h1 className="text-2xl font-bold">Ordens de trabalho</h1>
            {context.membership.role === "gestor" && (
              <Link
                href="/work-orders/new"
                className="min-h-11 rounded-md bg-slate-900 px-4 py-3 text-white"
              >
                Nova ordem
              </Link>
            )}
          </div>
          <div className="space-y-3">
            {orders?.map((order) => (
              <Link
                key={order.id}
                href={`/work-orders/${order.id}`}
                className="block rounded-md border bg-white p-4"
              >
                <div className="flex justify-between gap-3">
                  <strong>{order.title}</strong>
                  <span className="text-xs font-semibold uppercase">
                    {order.state}
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-600">{order.address}</p>
                {order.client_name && (
                  <p className="text-sm text-slate-500">
                    Cliente: {order.client_name}
                  </p>
                )}
              </Link>
            ))}
            {orders?.length === 0 && (
              <p className="rounded-md border border-dashed p-8 text-center text-slate-600">
                Ainda não existem ordens de trabalho.
              </p>
            )}
          </div>
        </div>
      </main>
    </>
  );
}
