"use client";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  createWorkOrderSchema,
  type CreateWorkOrderInput,
} from "@/lib/validation/work-orders";
import { z } from "zod";

type FormOutput = z.output<typeof createWorkOrderSchema>;

export default function WorkOrderForm({
  id,
  initialValues,
}: {
  id?: string;
  initialValues?: Partial<CreateWorkOrderInput>;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateWorkOrderInput, unknown, FormOutput>({
    resolver: zodResolver(createWorkOrderSchema),
    defaultValues: initialValues,
  });

  const onSubmit = async (data: FormOutput) => {
    setError(null);
    const res = await fetch(
      id ? `/api/work-orders/${id}` : "/api/work-orders",
      {
        method: id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      },
    );
    if (!res.ok) {
      const result = await res.json().catch(() => null);
      setError(result?.error ?? "Não foi possível guardar a ordem.");
      return;
    }
    router.push("/work-orders");
  };
  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <div>
        <label className="text-sm">Título</label>
        <input
          {...register("title")}
          className="w-full border rounded-lg p-3"
          required
        />
        {errors.title && (
          <p className="text-red-600 text-xs">{errors.title.message}</p>
        )}
      </div>
      <div>
        <label className="text-sm">Descrição</label>
        <textarea
          {...register("description")}
          className="w-full border rounded-lg p-3"
        />
      </div>
      <div>
        <label className="text-sm">Morada</label>
        <input
          {...register("address")}
          className="w-full border rounded-lg p-3"
          required
        />
        {errors.address && (
          <p className="text-red-600 text-xs">{errors.address.message}</p>
        )}
      </div>
      <div>
        <label className="text-sm">Localização textual</label>
        <input
          {...register("locationText")}
          className="w-full border rounded-lg p-3"
        />
      </div>
      <div>
        <label className="text-sm">Cliente final</label>
        <input
          {...register("clientName")}
          className="w-full border rounded-lg p-3"
        />
      </div>
      {error && <p className="text-red-600 text-sm">{error}</p>}
      <button
        disabled={isSubmitting}
        className="w-full bg-slate-900 text-white rounded-lg p-3"
      >
        {isSubmitting ? "A guardar..." : id ? "Guardar alterações" : "Criar"}
      </button>
    </form>
  );
}
