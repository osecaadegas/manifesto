import { validationSchema } from "@/lib/validation/validations";
import { getRequestContext } from "@/services/request-context";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const context = await getRequestContext();
    if (!context)
      return Response.json({ error: "Sessão inválida." }, { status: 401 });
    if (context.membership.role !== "gestor") {
      return Response.json(
        { error: "Apenas um gestor pode validar tarefas." },
        { status: 403 },
      );
    }
    const parsed = validationSchema.safeParse(await request.json());
    if (!parsed.success) {
      return Response.json(
        { error: parsed.error.issues[0]?.message ?? "Validação inválida." },
        { status: 400 },
      );
    }
    const { id } = await params;
    const { data, error } = await context.supabase
      .from("validations")
      .insert({
        company_id: context.membership.company_id,
        task_id: id,
        manager_member_id: context.membership.id,
        decision: parsed.data.decision,
        note: parsed.data.note ?? null,
      })
      .select()
      .single();
    if (error) throw error;
    return Response.json(data, { status: 201 });
  } catch (error: unknown) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Não foi possível validar a tarefa.",
      },
      { status: 400 },
    );
  }
}
