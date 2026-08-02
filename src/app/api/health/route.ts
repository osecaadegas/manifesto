import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { error } = await createAdminClient()
      .from("companies")
      .select("id")
      .limit(1);
    if (error) throw error;
    return Response.json({ ok: true, database: "disponível" });
  } catch {
    return Response.json(
      { ok: false, database: "indisponível" },
      { status: 503 },
    );
  }
}
