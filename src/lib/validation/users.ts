import { z } from "zod";

export const inviteUserSchema = z.object({
  name: z.string().trim().min(2, "Indique o nome.").max(120),
  email: z.email("Indique um email válido."),
  role: z.enum(["funcionario", "prestador"]),
});

export const bootstrapCompanySchema = z.object({
  companyName: z.string().trim().min(2, "Indique o nome da empresa.").max(120),
  displayName: z.string().trim().min(2, "Indique o seu nome.").max(120),
});
