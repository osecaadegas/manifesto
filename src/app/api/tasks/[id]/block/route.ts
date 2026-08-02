import { blockTaskSchema } from "@/lib/validation/tasks";
import { getRequestContext } from "@/services/request-context";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const context = await getRequestContext();
    if (!context)
      return Response.json({ error: "Sessão inválida." }, { status: 401 });
    const parsed = blockTaskSchema.safeParse(await request.json());
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message ?? "Bloqueio inválido." },
        { status: 400 },
      );
    }
    const { id } = await params;
    const { data, error } = await context.supabase.rpc("block_task", {
      target_task: id,
      selected_reason: parsed.data.reason,
      details: parsed.data.details ?? null,
    });
    if (error) throw error;
    return Response.json(data);
  } catch (error: unknown) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Não foi possível bloquear a tarefa.",
      },
      { status: 400 },
    );
  }
}
