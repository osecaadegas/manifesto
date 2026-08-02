import { z } from "zod";

const optionalText = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength)
    .optional()
    .transform((value) => value || null);

export const createWorkOrderSchema = z.object({
  title: z.string().trim().min(2, "Indique um título.").max(160),
  description: optionalText(4000),
  address: z.string().trim().min(2, "Indique a morada.").max(240),
  locationText: optionalText(240),
  clientName: optionalText(160),
});

export type CreateWorkOrderInput = z.input<typeof createWorkOrderSchema>;
