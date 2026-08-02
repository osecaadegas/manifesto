import { z } from "zod";
import { getRequestContext } from "@/services/request-context";

const invitationIdSchema = z.uuid();

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const context = await getRequestContext();
    if (!context)
      return Response.json({ error: "Sessão inválida." }, { status: 401 });
    if (context.membership.role !== "gestor")
      return Response.json({ error: "Sem autorização." }, { status: 403 });

    const parsedId = invitationIdSchema.safeParse((await params).id);
    if (!parsedId.success)
      return Response.json({ error: "Convite inválido." }, { status: 400 });

    const { error } = await context.supabase.rpc("cancel_invitation", {
      target_invitation: parsedId.data,
    });
    if (error) throw error;
    return new Response(null, { status: 204 });
  } catch (error: unknown) {
    console.error(
      "Falha ao cancelar convite",
      error instanceof Error ? error.message : "erro desconhecido",
    );
    return Response.json(
      { error: "Não foi possível cancelar o convite." },
      { status: 400 },
    );
  }
}