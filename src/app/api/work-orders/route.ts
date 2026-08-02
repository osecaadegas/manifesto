import { createClient } from "@/lib/supabase/server";
import { createWorkOrderSchema } from "@/lib/validation/work-orders";

export async function POST(req: Request) {
  try {
    const parsed = createWorkOrderSchema.safeParse(await req.json());
    if (!parsed.success) {
      return Response.json(
        {
          error: "Verifique os dados introduzidos.",
          fields: parsed.error.flatten().fieldErrors,
        },
        { status: 400 },
      );
    }

    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return Response.json({ error: "Sessão inválida." }, { status: 401 });
    }

    const { data: membership, error: membershipError } = await supabase
      .from("company_members")
      .select("id, company_id")
      .eq("profile_id", user.id)
      .eq("role", "gestor")
      .eq("active", true)
      .limit(1)
      .maybeSingle();

    if (membershipError) throw membershipError;
    if (!membership) {
      return Response.json(
        { error: "Apenas um gestor pode criar ordens de trabalho." },
        { status: 403 },
      );
    }

    const { data: workOrder, error } = await supabase
      .from("work_orders")
      .insert({
        company_id: membership.company_id,
        created_by: membership.id,
        title: parsed.data.title,
        description: parsed.data.description,
        address: parsed.data.address,
        location_text: parsed.data.locationText,
        client_name: parsed.data.clientName,
      })
      .select()
      .single();

    if (error) throw error;
    return Response.json(workOrder, { status: 201 });
  } catch (error: unknown) {
    console.error(
      "Falha ao criar ordem de trabalho",
      error instanceof Error ? error.message : "erro desconhecido",
    );
    return Response.json(
      { error: "Não foi possível criar a ordem de trabalho." },
      { status: 500 },
    );
  }
}
