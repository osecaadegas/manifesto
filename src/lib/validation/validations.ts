import { z } from "zod";

export const validationSchema = z
  .object({
    decision: z.enum(["aprovada", "rejeitada"]),
    note: z.string().trim().max(2000).optional().nullable(),
  })
  .refine((value) => value.decision !== "rejeitada" || Boolean(value.note), {
    message: "A rejeição exige uma fundamentação.",
    path: ["note"],
  });
