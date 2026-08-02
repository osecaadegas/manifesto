import { getRequestContext } from "@/services/request-context";

const quote = (value: unknown) =>
  `"${String(value ?? "").replaceAll('"', '""')}"`;

export async function GET() {
  const context = await getRequestContext();
  if (!context)
    return Response.json({ error: "Sessão inválida." }, { status: 401 });
  if (context.membership.role !== "gestor")
    return Response.json({ error: "Sem autorização." }, { status: 403 });
  const { data, error } = await context.supabase
    .from("tasks")
    .select(
      "title, status, priority, due_at, completed_at, validated_at, rejection_reason, work_orders(title), task_assignments(member_id, active)",
    )
    .eq("company_id", context.membership.company_id)
    .order("created_at");
  if (error)
    return Response.json(
      { error: "Não foi possível exportar." },
      { status: 500 },
    );
  const header = [
    "Ordem",
    "Tarefa",
    "Estado",
    "Prioridade",
    "Responsável",
    "Prazo",
    "Conclusão",
    "Validação",
    "Rejeição",
  ];
  const rows = (data ?? []).map((task) => {
    const order = Array.isArray(task.work_orders)
      ? task.work_orders[0]
      : task.work_orders;
    const assignments = Array.isArray(task.task_assignments)
      ? task.task_assignments
      : [];
    const activeAssignment = assignments.find((item) => item.active);
    return [
      order?.title,
      task.title,
      task.status,
      task.priority,
      activeAssignment?.member_id,
      task.due_at,
      task.completed_at,
      task.validated_at,
      task.rejection_reason,
    ]
      .map(quote)
      .join(",");
  });
  return new Response(
    `\uFEFF${header.map(quote).join(",")}\r\n${rows.join("\r\n")}`,
    {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": "attachment; filename=exportacao-tarefas.csv",
      },
    },
  );
}
