import { createWorkOrderSchema } from "@/lib/validation/work-orders";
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
    const parsed = createWorkOrderSchema.safeParse(await request.json());
    if (!parsed.success)
      return Response.json(
        { error: parsed.error.issues[0]?.message },
        { status: 400 },
      );
    const { id } = await params;
    const { data, error } = await context.supabase
      .from("work_orders")
      .update({
        title: parsed.data.title,
        description: parsed.data.description,
        address: parsed.data.address,
        location_text: parsed.data.locationText,
        client_name: parsed.data.clientName,
      })
      .eq("id", id)
      .eq("company_id", context.membership.company_id)
      .select()
      .single();
    if (error) throw error;
    return Response.json(data);
  } catch (error: unknown) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Não foi possível guardar a ordem.",
      },
      { status: 400 },
    );
  }
}
