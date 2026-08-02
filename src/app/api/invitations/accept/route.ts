import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { acceptInvitationSchema } from "@/lib/validation/users";

export async function POST(request: Request) {
  try {
    const parsed = acceptInvitationSchema.safeParse(await request.json());
    if (!parsed.success)
      return Response.json({ error: "Convite inválido." }, { status: 400 });

    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user)
      return Response.json({ error: "Sessão inválida." }, { status: 401 });

    const tokenHash = createHash("sha256")
      .update(parsed.data.token)
      .digest("hex");
    const { data: memberId, error } = await supabase.rpc("accept_invitation", {
      target_token_hash: tokenHash,
    });
    if (error || !memberId)
      throw error ?? new Error("Convite expirado.");

    return Response.json({ accepted: true });
  } catch (error: unknown) {
    console.error(
      "Falha ao aceitar convite",
      error instanceof Error ? error.message : "erro desconhecido",
    );
    return Response.json(
      { error: "O convite é inválido, expirou ou já foi utilizado." },
      { status: 400 },
    );
  }
}