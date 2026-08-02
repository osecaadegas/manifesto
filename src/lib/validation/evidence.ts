import { z } from "zod";

const optionalNumber = z.preprocess(
  (value) =>
    value === null || value === undefined || value === ""
      ? null
      : Number(value),
  z.number().finite().nullable(),
);

export const evidenceMetadataSchema = z
  .object({
    deviceCapturedAt: z.iso.datetime({ offset: true }).optional().nullable(),
    locationStatus: z.enum(["autorizada", "recusada", "indisponivel"]),
    latitude: optionalNumber.refine(
      (value) => value === null || (value >= -90 && value <= 90),
      "Latitude inválida.",
    ),
    longitude: optionalNumber.refine(
      (value) => value === null || (value >= -180 && value <= 180),
      "Longitude inválida.",
    ),
    locationAccuracy: optionalNumber.refine(
      (value) => value === null || value >= 0,
      "Precisão inválida.",
    ),
  })
  .refine(
    (value) =>
      value.locationStatus !== "autorizada" ||
      (value.latitude !== null && value.longitude !== null),
    {
      message: "A localização autorizada requer coordenadas.",
      path: ["locationStatus"],
    },
  );

export const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;
export const EVIDENCE_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;
