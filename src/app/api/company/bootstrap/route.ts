import { bootstrapCompanySchema } from "@/lib/validation/users";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  try {
    const parsed = bootstrapCompanySchema.safeParse(await request.json());
    if (!parsed.success)
      return Response.json(
        { error: parsed.error.issues[0]?.message },
        { status: 400 },
      );
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user)
      return Response.json({ error: "Sessão inválida." }, { status: 401 });
    const { data, error } = await supabase.rpc("bootstrap_company", {
      company_name: parsed.data.companyName,
      display_name: parsed.data.displayName,
    });
    if (error) throw error;
    return Response.json({ companyId: data }, { status: 201 });
  } catch (error: unknown) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Não foi possível criar a empresa.",
      },
      { status: 400 },
    );
  }
}
