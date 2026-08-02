import { AppNav } from "@/components/app-nav";
import { getRequestContext } from "@/services/request-context";

export const dynamic = "force-dynamic";
export default async function ProfilePage() {
  const context = await getRequestContext();
  if (!context) return null;
  const { data } = await context.supabase
    .from("profiles")
    .select("name, email, created_at")
    .eq("id", context.user.id)
    .single();
  return (
    <>
      <AppNav />
      <main className="min-h-screen p-4 pb-24 md:ml-56 md:p-8">
        <section className="mx-auto max-w-xl">
          <h1 className="mb-6 text-2xl font-bold">Perfil</h1>
          <dl className="space-y-4 rounded-md border bg-white p-5">
            <div>
              <dt className="text-sm font-semibold">Nome</dt>
              <dd>{data?.name}</dd>
            </div>
            <div>
              <dt className="text-sm font-semibold">Email</dt>
              <dd>{data?.email}</dd>
            </div>
            <div>
              <dt className="text-sm font-semibold">Perfil operacional</dt>
              <dd>{context.membership.role}</dd>
            </div>
          </dl>
        </section>
      </main>
    </>
  );
}
