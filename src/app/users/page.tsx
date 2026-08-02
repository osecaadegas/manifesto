import { AppNav } from "@/components/app-nav";
import { CancelInvitationButton } from "@/features/users/CancelInvitationButton";
import { InviteUserForm } from "@/features/users/InviteUserForm";
import { getRequestContext } from "@/services/request-context";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const context = await getRequestContext();
  if (!context) return null;
  if (context.membership.role !== "gestor")
    return (
      <>
        <AppNav />
        <main className="p-6 md:ml-56">
          <h1 className="text-2xl font-bold">Utilizadores</h1>
          <p className="mt-2 text-slate-600">
            Esta área está disponível apenas para gestores.
          </p>
        </main>
      </>
    );
  const { data: members } = await context.supabase
    .from("company_members")
    .select("id, role, active, profiles(name, email)")
    .eq("company_id", context.membership.company_id)
    .order("created_at");
  const { data: invitations } = await context.supabase
    .from("invitations")
    .select("id, email, invited_name, role, expires_at")
    .eq("company_id", context.membership.company_id)
    .eq("status", "pendente")
    .order("created_at", { ascending: false });
  return (
    <>
      <AppNav />
      <main className="min-h-screen p-4 pb-24 md:ml-56 md:p-8">
        <div className="mx-auto grid max-w-4xl gap-6 lg:grid-cols-[1fr_22rem]">
          <section>
            <h1 className="mb-5 text-2xl font-bold">Utilizadores</h1>
            {invitations && invitations.length > 0 && (
              <div className="mb-6">
                <h2 className="mb-2 text-sm font-bold uppercase text-slate-600">
                  Convites pendentes
                </h2>
                <div className="space-y-2">
                  {invitations.map((invitation) => (
                    <div
                      key={invitation.id}
                      className="flex items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 p-4"
                    >
                      <div className="min-w-0">
                        <strong className="block truncate">{invitation.invited_name}</strong>
                        <p className="truncate text-sm text-slate-700">{invitation.email}</p>
                        <p className="mt-1 text-xs text-slate-600">
                          {invitation.role} · expira em {new Date(invitation.expires_at).toLocaleDateString("pt-PT")}
                        </p>
                      </div>
                      <CancelInvitationButton invitationId={invitation.id} />
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="space-y-2">
              {members?.map((member) => {
                const profile = Array.isArray(member.profiles)
                  ? member.profiles[0]
                  : member.profiles;
                return (
                  <div
                    key={member.id}
                    className="rounded-md border bg-white p-4"
                  >
                    <div className="flex justify-between gap-3">
                      <strong>{profile?.name}</strong>
                      <span className="text-xs font-semibold uppercase">
                        {member.role}
                      </span>
                    </div>
                    <p className="text-sm text-slate-600">{profile?.email}</p>
                    <p className="mt-1 text-xs">
                      {member.active ? "Ativo" : "Inativo"}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
          <InviteUserForm />
        </div>
      </main>
    </>
  );
}
