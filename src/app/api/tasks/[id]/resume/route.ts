import { getRequestContext } from "@/services/request-context";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const context = await getRequestContext();
    if (!context)
      return Response.json({ error: "Sessão inválida." }, { status: 401 });
    const { id } = await params;
    const { data, error } = await context.supabase.rpc("resume_task", {
      target_task: id,
    });
    if (error) throw error;
    return Response.json(data);
  } catch (error: unknown) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Não foi possível retomar a tarefa.",
      },
      { status: 400 },
    );
  }
}
