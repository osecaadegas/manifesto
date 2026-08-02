import { createHash, randomUUID } from "node:crypto";
import {
  EVIDENCE_MIME_TYPES,
  evidenceMetadataSchema,
  MAX_EVIDENCE_BYTES,
} from "@/lib/validation/evidence";
import { getRequestContext } from "@/services/request-context";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  let uploadedPath: string | null = null;
  try {
    const context = await getRequestContext();
    if (!context)
      return Response.json({ error: "Sessão inválida." }, { status: 401 });
    const { id } = await params;
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File))
      return Response.json(
        { error: "Selecione uma fotografia." },
        { status: 400 },
      );
    if (
      !EVIDENCE_MIME_TYPES.includes(
        file.type as (typeof EVIDENCE_MIME_TYPES)[number],
      )
    ) {
      return Response.json(
        { error: "Utilize uma imagem JPEG, PNG ou WebP." },
        { status: 400 },
      );
    }
    if (file.size <= 0 || file.size > MAX_EVIDENCE_BYTES) {
      return Response.json(
        { error: "A fotografia deve ter no máximo 10 MB." },
        { status: 400 },
      );
    }

    const sha256 = createHash("sha256")
      .update(Buffer.from(await file.arrayBuffer()))
      .digest("hex");

    const metadata = evidenceMetadataSchema.safeParse({
      deviceCapturedAt: formData.get("deviceCapturedAt") || null,
      locationStatus: formData.get("locationStatus"),
      latitude: formData.get("latitude"),
      longitude: formData.get("longitude"),
      locationAccuracy: formData.get("locationAccuracy"),
    });
    if (!metadata.success)
      return Response.json(
        { error: metadata.error.issues[0]?.message },
        { status: 400 },
      );

    const { data: task, error: taskError } = await context.supabase
      .from("tasks")
      .select("id, company_id, work_order_id, status")
      .eq("id", id)
      .eq("company_id", context.membership.company_id)
      .single();
    if (taskError) throw taskError;

    const extension =
      file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];
    uploadedPath = `${task.company_id}/${task.id}/${randomUUID()}.${extension}`;
    const { error: uploadError } = await context.supabase.storage
      .from("evidencias")
      .upload(uploadedPath, file, { contentType: file.type, upsert: false });
    if (uploadError) throw uploadError;

    const { data: evidence, error: evidenceError } = await context.supabase
      .from("evidences")
      .insert({
        company_id: task.company_id,
        task_id: task.id,
        work_order_id: task.work_order_id,
        member_id: context.membership.id,
        storage_path: uploadedPath,
        original_name: file.name,
        mime_type: file.type,
        size_bytes: file.size,
        sha256,
        device_captured_at: metadata.data.deviceCapturedAt,
        latitude: metadata.data.latitude,
        longitude: metadata.data.longitude,
        location_accuracy: metadata.data.locationAccuracy,
        location_status: metadata.data.locationStatus,
        task_status_at_submission: task.status,
      })
      .select()
      .single();
    if (evidenceError) throw evidenceError;
    return Response.json(evidence, { status: 201 });
  } catch (error: unknown) {
    const context = uploadedPath
      ? await getRequestContext().catch(() => null)
      : null;
    if (uploadedPath && context)
      await context.supabase.storage.from("evidencias").remove([uploadedPath]);
    console.error(
      "Falha ao submeter prova",
      error instanceof Error ? error.message : "erro desconhecido",
    );
    return Response.json(
      { error: "Não foi possível submeter a fotografia." },
      { status: 400 },
    );
  }
}
