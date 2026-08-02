import { createTaskSchema } from "@/lib/validation/tasks";
import { getRequestContext } from "@/services/request-context";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const context = await getRequestContext();
    if (!context)
      return Response.json({ error: "Sessão inválida." }, { status: 401 });
    if (context.membership.role !== "gestor")
      return Response.json({ error: "Sem autorização." }, { status: 403 });
    const parsed = createTaskSchema.safeParse(await request.json());
    if (!parsed.success)
      return Response.json(
        { error: parsed.error.issues[0]?.message },
        { status: 400 },
      );
    const { id } = await params;
    const { data: task, error } = await context.supabase
      .from("tasks")
      .update({
        work_order_id: parsed.data.workOrderId,
        title: parsed.data.title,
        description: parsed.data.description,
        priority: parsed.data.priority,
        due_at: parsed.data.dueAt,
      })
      .eq("id", id)
      .eq("company_id", context.membership.company_id)
      .select()
      .single();
    if (error) throw error;
    if (parsed.data.responsibleMemberId) {
      const { data: current } = await context.supabase
        .from("task_assignments")
        .select("member_id")
        .eq("task_id", id)
        .eq("active", true)
        .maybeSingle();
      if (current?.member_id !== parsed.data.responsibleMemberId) {
        const { error: assignmentError } = await context.supabase
          .from("task_assignments")
          .insert({
            company_id: context.membership.company_id,
            task_id: id,
            member_id: parsed.data.responsibleMemberId,
            assigned_by: context.membership.id,
          });
        if (assignmentError) throw assignmentError;
      }
    }
    return Response.json(task);
  } catch (error: unknown) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Não foi possível guardar a tarefa.",
      },
      { status: 400 },
    );
  }
}
