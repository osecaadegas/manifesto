import { createClient } from "@/lib/supabase/server";
import { z } from "zod";

const membershipSchema = z.object({
  id: z.string().uuid(),
  company_id: z.string().uuid(),
  role: z.enum(["gestor", "funcionario", "prestador"]),
});

export async function getRequestContext() {
  const supabase = await createClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user) return null;

  const { data, error } = await supabase
    .from("company_members")
    .select("id, company_id, role")
    .eq("profile_id", user.id)
    .eq("active", true)
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  const parsed = membershipSchema.safeParse(data);
  if (!parsed.success) return null;

  return { supabase, user, membership: parsed.data };
}
