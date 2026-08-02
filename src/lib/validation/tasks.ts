import { z } from "zod";

export const taskStatusSchema = z.enum([
  "planeada",
  "atribuida",
  "em_execucao",
  "bloqueada",
  "concluida_aguar_val",
  "aprovada",
  "rejeitada",
]);

export const createTaskSchema = z.object({
  workOrderId: z.string().uuid(),
  title: z.string().trim().min(2, "Indique um título.").max(160),
  description: z
    .string()
    .trim()
    .max(4000)
    .optional()
    .transform((value) => value || null),
  responsibleMemberId: z.string().uuid().optional().nullable(),
  priority: z.enum(["baixa", "media", "alta", "urgente"]),
  dueAt: z.iso.datetime({ offset: true }).optional().nullable(),
});

export const workerStatusSchema = z.object({
  status: z.enum(["em_execucao", "concluida_aguar_val"]),
  observations: z.string().trim().max(4000).optional(),
});

export const blockTaskSchema = z
  .object({
    reason: z.enum([
      "falta_de_material",
      "falta_de_acesso",
      "dependencia_de_outro_trabalho",
      "equipamento_indisponivel",
      "aguardar_decisao",
      "outro",
    ]),
    details: z.string().trim().max(1000).optional().nullable(),
  })
  .refine((value) => value.reason !== "outro" || Boolean(value.details), {
    message: "Descreva o motivo do bloqueio.",
    path: ["details"],
  });
