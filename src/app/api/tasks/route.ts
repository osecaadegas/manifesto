import { taskStatusSchema, createTaskSchema } from "@/lib/validation/tasks";
import { getRequestContext } from "@/services/request-context";

export async function GET(request: Request) {
  try {
    const context = await getRequestContext();
    if (!context)
      return Response.json({ error: "Sessão inválida." }, { status: 401 });

    const requestedStatus = new URL(request.url).searchParams.get("status");
    const status = requestedStatus
      ? taskStatusSchema.safeParse(requestedStatus)
      : null;
    if (status && !status.success) {
      return Response.json({ error: "Estado inválido." }, { status: 400 });
    }

    let query = context.supabase
      .from("tasks")
      .select(
        "*, work_orders(title, address), task_assignments(member_id, active)",
      )
      .eq("company_id", context.membership.company_id)
      .order("due_at", { ascending: true, nullsFirst: false });

    if (status?.success) query = query.eq("status", status.data);
    const { data, error } = await query;
    if (error) throw error;
    return Response.json({ data });
  } catch (error: unknown) {
    console.error(
      "Falha ao listar tarefas",
      error instanceof Error ? error.message : "erro desconhecido",
    );
    return Response.json(
      { error: "Não foi possível carregar as tarefas." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const context = await getRequestContext();
    if (!context)
      return Response.json({ error: "Sessão inválida." }, { status: 401 });
    if (context.membership.role !== "gestor") {
      return Response.json(
        { error: "Apenas um gestor pode criar tarefas." },
        { status: 403 },
      );
    }

    const parsed = createTaskSchema.safeParse(await request.json());
    if (!parsed.success) {
      return Response.json(
        {
          error: "Verifique os dados introduzidos.",
          fields: parsed.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    const { data: workOrder } = await context.supabase
      .from("work_orders")
      .select("id")
      .eq("id", parsed.data.workOrderId)
      .eq("company_id", context.membership.company_id)
      .maybeSingle();
    if (!workOrder)
      return Response.json(
        { error: "Ordem de trabalho inválida." },
        { status: 400 },
      );

    const { data: task, error: taskError } = await context.supabase
      .from("tasks")
      .insert({
        company_id: context.membership.company_id,
        work_order_id: parsed.data.workOrderId,
        title: parsed.data.title,
        description: parsed.data.description,
        priority: parsed.data.priority,
        due_at: parsed.data.dueAt,
        created_by: context.membership.id,
      })
      .select()
      .single();
    if (taskError) throw taskError;

    if (parsed.data.responsibleMemberId) {
      const { error: assignmentError } = await context.supabase
        .from("task_assignments")
        .insert({
          company_id: context.membership.company_id,
          task_id: task.id,
          member_id: parsed.data.responsibleMemberId,
          assigned_by: context.membership.id,
        });
      if (assignmentError) {
        await context.supabase.from("tasks").delete().eq("id", task.id);
        throw assignmentError;
      }
    }

    return Response.json(task, { status: 201 });
  } catch (error: unknown) {
    console.error(
      "Falha ao criar tarefa",
      error instanceof Error ? error.message : "erro desconhecido",
    );
    return Response.json(
      { error: "Não foi possível criar a tarefa." },
      { status: 500 },
    );
  }
}
