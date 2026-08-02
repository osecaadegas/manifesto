"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { createTaskSchema } from "@/lib/validation/tasks";
import { z } from "zod";

type FormInput = z.input<typeof createTaskSchema>;
type FormOutput = z.output<typeof createTaskSchema>;
type Option = { id: string; label: string };

export function TaskForm({
  workOrders,
  members,
  id,
  initialValues,
}: {
  workOrders: Option[];
  members: Option[];
  id?: string;
  initialValues?: Partial<FormInput>;
}) {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(createTaskSchema),
    defaultValues: {
      priority: "media",
      responsibleMemberId: null,
      ...initialValues,
    },
  });

  async function submit(values: FormOutput) {
    setServerError(null);
    const response = await fetch(id ? `/api/tasks/${id}` : "/api/tasks", {
      method: id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    const result = await response.json();
    if (!response.ok)
      return setServerError(result.error ?? "Não foi possível criar a tarefa.");
    router.push(`/tasks/${result.id ?? id}`);
    router.refresh();
  }

  const fieldClass =
    "mt-1 min-h-12 w-full rounded-md border border-slate-300 bg-white px-3 py-2";
  return (
    <form onSubmit={handleSubmit(submit)} className="space-y-5">
      <label className="block text-sm font-semibold">
        Ordem de trabalho
        <select {...register("workOrderId")} className={fieldClass}>
          <option value="">Selecionar</option>
          {workOrders.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        {errors.workOrderId && (
          <span className="text-sm text-red-700">Selecione uma ordem.</span>
        )}
      </label>
      <label className="block text-sm font-semibold">
        Título
        <input {...register("title")} className={fieldClass} />
        {errors.title && (
          <span className="text-sm text-red-700">{errors.title.message}</span>
        )}
      </label>
      <label className="block text-sm font-semibold">
        Descrição
        <textarea
          {...register("description")}
          rows={4}
          className={fieldClass}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-semibold">
          Prioridade
          <select {...register("priority")} className={fieldClass}>
            <option value="baixa">Baixa</option>
            <option value="media">Média</option>
            <option value="alta">Alta</option>
            <option value="urgente">Urgente</option>
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Prazo
          <input
            type="datetime-local"
            {...register("dueAt", {
              setValueAs: (value) =>
                value ? new Date(value).toISOString() : null,
            })}
            className={fieldClass}
          />
        </label>
      </div>
      <label className="block text-sm font-semibold">
        Responsável
        <select
          {...register("responsibleMemberId", {
            setValueAs: (value) => value || null,
          })}
          className={fieldClass}
        >
          <option value="">Atribuir mais tarde</option>
          {members.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      {serverError && (
        <p
          role="alert"
          className="rounded-md bg-red-50 p-3 text-sm text-red-800"
        >
          {serverError}
        </p>
      )}
      <button
        disabled={isSubmitting}
        className="min-h-12 w-full rounded-md bg-slate-950 px-5 font-semibold text-white disabled:opacity-60"
      >
        {isSubmitting
          ? "A guardar..."
          : id
            ? "Guardar alterações"
            : "Criar tarefa"}
      </button>
    </form>
  );
}
