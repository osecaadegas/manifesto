import { AppNav } from "@/components/app-nav";
import { getRequestContext } from "@/services/request-context";

export const dynamic = "force-dynamic";
export default async function SettingsPage() {
  const context = await getRequestContext();
  if (!context) return null;
  const { data } = await context.supabase
    .from("companies")
    .select("name, created_at")
    .eq("id", context.membership.company_id)
    .single();
  return (
    <>
      <AppNav />
      <main className="min-h-screen p-4 pb-24 md:ml-56 md:p-8">
        <section className="mx-auto max-w-xl">
          <h1 className="mb-6 text-2xl font-bold">Configurações da empresa</h1>
          <div className="rounded-md border bg-white p-5">
            <h2 className="font-bold">{data?.name}</h2>
            <p className="mt-2 text-sm text-slate-600">
              Empresa criada em{" "}
              {data?.created_at
                ? new Intl.DateTimeFormat("pt-PT", {
                    dateStyle: "long",
                  }).format(new Date(data.created_at))
                : "-"}
              .
            </p>
            <p className="mt-4 text-sm">
              As configurações comerciais e multiempresa ficam fora da Fase 1.
            </p>
          </div>
        </section>
      </main>
    </>
  );
}
