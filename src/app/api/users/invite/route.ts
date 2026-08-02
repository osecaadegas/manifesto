import { createAdminClient } from "@/lib/supabase/admin";
import { inviteUserSchema } from "@/lib/validation/users";
import { getRequestContext } from "@/services/request-context";

export async function POST(request: Request) {
  try {
    const context = await getRequestContext();
    if (!context)
      return Response.json({ error: "Sessão inválida." }, { status: 401 });
    if (context.membership.role !== "gestor")
      return Response.json({ error: "Sem autorização." }, { status: 403 });
    const parsed = inviteUserSchema.safeParse(await request.json());
    if (!parsed.success)
      return Response.json(
        { error: parsed.error.issues[0]?.message },
        { status: 400 },
      );

    const admin = createAdminClient();
    const redirectTo = new URL("/register/worker", request.url).toString();
    const { data, error: inviteError } =
      await admin.auth.admin.inviteUserByEmail(parsed.data.email, {
        redirectTo,
        data: { name: parsed.data.name },
      });
    if (inviteError || !data.user)
      throw inviteError ?? new Error("Convite inválido.");
    const { error: profileError } = await admin
      .from("profiles")
      .upsert({
        id: data.user.id,
        name: parsed.data.name,
        email: parsed.data.email,
      });
    if (profileError) throw profileError;
    const { error: memberError } = await admin
      .from("company_members")
      .insert({
        company_id: context.membership.company_id,
        profile_id: data.user.id,
        role: parsed.data.role,
      });
    if (memberError) throw memberError;
    return Response.json({ id: data.user.id }, { status: 201 });
  } catch (error: unknown) {
    console.error(
      "Falha ao convidar utilizador",
      error instanceof Error ? error.message : "erro desconhecido",
    );
    return Response.json(
      { error: "Não foi possível enviar o convite." },
      { status: 400 },
    );
  }
}
