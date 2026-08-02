import { createHash, randomBytes } from "node:crypto";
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

    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const { data: invitationId, error: invitationError } =
      await context.supabase.rpc("create_invitation", {
        target_email: parsed.data.email,
        target_name: parsed.data.name,
        target_role: parsed.data.role,
        target_token_hash: tokenHash,
      });
    if (invitationError || !invitationId)
      throw invitationError ?? new Error("Convite inválido.");

    const admin = createAdminClient();
    const redirectUrl = new URL("/register/worker", request.url);
    redirectUrl.searchParams.set("invitation", token);
    const { data, error: inviteError } =
      await admin.auth.admin.inviteUserByEmail(parsed.data.email, {
        redirectTo: redirectUrl.toString(),
        data: { name: parsed.data.name },
      });
    if (inviteError || !data.user) {
      await context.supabase.rpc("cancel_invitation", {
        target_invitation: invitationId,
      });
      throw inviteError ?? new Error("Convite inválido.");
    }
    return Response.json({ id: invitationId }, { status: 201 });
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
