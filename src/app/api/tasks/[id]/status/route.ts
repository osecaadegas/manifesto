import { workerStatusSchema } from "@/lib/validation/tasks";
import { getRequestContext } from "@/services/request-context";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const context = await getRequestContext();
    if (!context)
      return Response.json({ error: "Sessão inválida." }, { status: 401 });

    const parsed = workerStatusSchema.safeParse(await request.json());
    if (!parsed.success) {
      return Response.json(
        {
          error: "Alteração inválida.",
          fields: parsed.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    const { id } = await params;
    const changes: { status: string; observations?: string } = {
      status: parsed.data.status,
    };
    if (parsed.data.observations !== undefined)
      changes.observations = parsed.data.observations;

    const { data, error } = await context.supabase
      .from("tasks")
      .update(changes)
      .eq("id", id)
      .eq("company_id", context.membership.company_id)
      .select()
      .single();
    if (error) throw error;
    return Response.json(data);
  } catch (error: unknown) {
    console.error(
      "Falha ao alterar estado",
      error instanceof Error ? error.message : "erro desconhecido",
    );
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Não foi possível alterar o estado.",
      },
      { status: 400 },
    );
  }
}
