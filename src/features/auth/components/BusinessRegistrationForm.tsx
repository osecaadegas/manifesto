"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { Session } from "@supabase/supabase-js";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

const schema = z
  .object({
    displayName: z.string().trim().min(2, "Indique o seu nome.").max(120),
    companyName: z.string().trim().min(2, "Indique o nome da empresa.").max(120),
    email: z.email("Indique um email válido."),
    password: z.string().min(8, "Mínimo 8 caracteres."),
    confirmation: z.string(),
  })
  .refine((data) => data.password === data.confirmation, {
    message: "As palavras-passe não coincidem.",
    path: ["confirmation"],
  });

type Form = z.infer<typeof schema>;
type Stage = "form" | "email" | "finalizing";

export function BusinessRegistrationForm() {
  const [stage, setStage] = useState<Stage>("form");
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Form>({ resolver: zodResolver(schema) });

  async function finalizeRegistration(session: Session | null) {
    if (!session || session.user.user_metadata.registration_type !== "business") return;
    const displayName = session.user.user_metadata.display_name;
    const companyName = session.user.user_metadata.company_name;
    if (typeof displayName !== "string" || typeof companyName !== "string") {
      setError("Os dados do registo estão incompletos.");
      setStage("form");
      return;
    }

    setStage("finalizing");
    const response = await fetch("/api/company/bootstrap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName, companyName }),
    });
    const result = (await response.json()) as { error?: string };
    if (!response.ok) {
      if (result.error?.includes("já pertence")) {
        window.location.assign("/");
        return;
      }
      setError(result.error ?? "Não foi possível criar a empresa.");
      setStage("form");
      return;
    }
    window.location.assign("/");
  }

  useEffect(() => {
    const supabase = createBrowserSupabaseClient();
    void supabase.auth.getSession().then(({ data }) => {
      void finalizeRegistration(data.session);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => void finalizeRegistration(session), 0);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const onSubmit = async (data: Form) => {
    setError(null);
    const supabase = createBrowserSupabaseClient();
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email: data.email,
      password: data.password,
      options: {
        emailRedirectTo: `${window.location.origin}/register/business`,
        data: {
          registration_type: "business",
          display_name: data.displayName,
          company_name: data.companyName,
        },
      },
    });
    if (authError) {
      setError(authError.message);
      return;
    }
    if (authData.session) {
      await finalizeRegistration(authData.session);
      return;
    }
    setStage("email");
  };

  if (stage === "email") {
    return (
      <div className="rounded-md border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
        <strong className="block text-base">Confirme o seu email</strong>
        <p className="mt-2">
          Enviámos uma ligação de confirmação. Abra-a para concluir a criação da empresa.
        </p>
      </div>
    );
  }

  if (stage === "finalizing") {
    return <p className="text-sm text-slate-600">A criar a empresa...</p>;
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <Field label="O seu nome" error={errors.displayName?.message}>
        <input {...register("displayName")} autoComplete="name" className="mt-1 min-h-12 w-full rounded-md border px-3" />
      </Field>
      <Field label="Nome da empresa" error={errors.companyName?.message}>
        <input {...register("companyName")} autoComplete="organization" className="mt-1 min-h-12 w-full rounded-md border px-3" />
      </Field>
      <Field label="Email profissional" error={errors.email?.message}>
        <input {...register("email")} type="email" autoComplete="email" className="mt-1 min-h-12 w-full rounded-md border px-3" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Palavra-passe" error={errors.password?.message}>
          <input {...register("password")} type="password" autoComplete="new-password" className="mt-1 min-h-12 w-full rounded-md border px-3" />
        </Field>
        <Field label="Confirmar" error={errors.confirmation?.message}>
          <input {...register("confirmation")} type="password" autoComplete="new-password" className="mt-1 min-h-12 w-full rounded-md border px-3" />
        </Field>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button disabled={isSubmitting} className="min-h-12 w-full rounded-md bg-blue-700 px-4 font-semibold text-white disabled:opacity-60">
        {isSubmitting ? "A registar..." : "Criar conta da empresa"}
      </button>
      <Link href="/login" className="block text-center text-sm text-slate-600 underline-offset-4 hover:underline">
        Voltar ao início
      </Link>
    </form>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm font-semibold">
      {label}
      {children}
      {error && <span className="mt-1 block text-xs font-normal text-red-700">{error}</span>}
    </label>
  );
}
