import { notFound } from "next/navigation";
import { AppNav } from "@/components/app-nav";
import WorkOrderForm from "@/features/work-orders/components/WorkOrderForm";
import { getRequestContext } from "@/services/request-context";

export const dynamic = "force-dynamic";
export default async function EditWorkOrderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const context = await getRequestContext();
  if (!context || context.membership.role !== "gestor") return null;
  const { id } = await params;
  const { data } = await context.supabase
    .from("work_orders")
    .select("title, description, address, location_text, client_name")
    .eq("id", id)
    .eq("company_id", context.membership.company_id)
    .maybeSingle();
  if (!data) notFound();
  return (
    <>
      <AppNav />
      <main className="min-h-screen p-4 pb-24 md:ml-56 md:p-8">
        <div className="mx-auto max-w-xl">
          <h1 className="mb-6 text-2xl font-bold">Editar ordem de trabalho</h1>
          <div className="rounded-md border bg-white p-5">
            <WorkOrderForm
              id={id}
              initialValues={{
                title: data.title,
                description: data.description ?? undefined,
                address: data.address,
                locationText: data.location_text ?? undefined,
                clientName: data.client_name ?? undefined,
              }}
            />
          </div>
        </div>
      </main>
    </>
  );
}
