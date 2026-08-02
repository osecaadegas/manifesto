"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

const emailSchema = z.object({ email: z.email("Indique um email válido.") });
const passwordSchema = z
  .object({
    password: z.string().min(8, "Mínimo 8 caracteres."),
    confirmation: z.string(),
  })
  .refine((data) => data.password === data.confirmation, {
    message: "As palavras-passe não coincidem.",
    path: ["confirmation"],
  });

type EmailForm = z.infer<typeof emailSchema>;
type PasswordForm = z.infer<typeof passwordSchema>;

export function WorkerRegistrationForm() {
  const [canActivate, setCanActivate] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const emailForm = useForm<EmailForm>({ resolver: zodResolver(emailSchema) });
  const passwordForm = useForm<PasswordForm>({ resolver: zodResolver(passwordSchema) });

  useEffect(() => {
    const supabase = createBrowserSupabaseClient();
    void supabase.auth.getSession().then(({ data }) => setCanActivate(Boolean(data.session)));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setCanActivate(Boolean(session));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const requestAccessLink = async (data: EmailForm) => {
    setMessage(null);
    const supabase = createBrowserSupabaseClient();
    const { error } = await supabase.auth.resetPasswordForEmail(data.email, {
      redirectTo: `${window.location.origin}/register/worker`,
    });
    setMessage(error ? error.message : "Se o convite estiver ativo, receberá uma ligação por email.");
  };

  const activate = async (data: PasswordForm) => {
    setMessage(null);
    const invitationToken = new URLSearchParams(window.location.search).get("invitation");
    const supabase = createBrowserSupabaseClient();
    const { error } = await supabase.auth.updateUser({ password: data.password });
    if (error) {
      setMessage(error.message);
      return;
    }
    if (!invitationToken) {
      setMessage("A ligação de convite está incompleta. Peça um novo convite à empresa.");
      return;
    }
    const response = await fetch("/api/invitations/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: invitationToken }),
    });
    if (!response.ok) {
      const result = (await response.json()) as { error?: string };
      setMessage(result.error ?? "Não foi possível ativar o convite.");
      return;
    }
    window.location.assign("/");
  };

  if (canActivate) {
    return (
      <form onSubmit={passwordForm.handleSubmit(activate)} className="space-y-4">
        <p className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950">
          Convite reconhecido. Defina a sua palavra-passe para ativar o acesso.
        </p>
        <label className="block text-sm font-semibold">
          <span>Palavra-passe</span>
          <input
            {...passwordForm.register("password")}
            type="password"
            autoComplete="new-password"
            className="mt-1 min-h-12 w-full rounded-md border px-3"
          />
          {passwordForm.formState.errors.password && <span className="mt-1 block text-xs font-normal text-red-700">{passwordForm.formState.errors.password.message}</span>}
        </label>
        <label className="block text-sm font-semibold">
          <span>Confirmar palavra-passe</span>
          <input
            {...passwordForm.register("confirmation")}
            type="password"
            autoComplete="new-password"
            className="mt-1 min-h-12 w-full rounded-md border px-3"
          />
          {passwordForm.formState.errors.confirmation && <span className="mt-1 block text-xs font-normal text-red-700">{passwordForm.formState.errors.confirmation.message}</span>}
        </label>
        {message && <p className="text-sm text-red-700">{message}</p>}
        <button disabled={passwordForm.formState.isSubmitting} className="min-h-12 w-full rounded-md bg-emerald-700 px-4 font-semibold text-white disabled:opacity-60">
          {passwordForm.formState.isSubmitting ? "A ativar..." : "Ativar conta"}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={emailForm.handleSubmit(requestAccessLink)} className="space-y-4">
      <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
        A empresa tem de o convidar primeiro. Use abaixo o mesmo email que recebeu o convite.
      </p>
      <label className="block text-sm font-semibold">
        <span>Email do convite</span>
        <input
          {...emailForm.register("email")}
          type="email"
          autoComplete="email"
          className="mt-1 min-h-12 w-full rounded-md border px-3"
        />
        {emailForm.formState.errors.email && <span className="mt-1 block text-xs font-normal text-red-700">{emailForm.formState.errors.email.message}</span>}
      </label>
      {message && <p className="text-sm text-slate-700">{message}</p>}
      <button disabled={emailForm.formState.isSubmitting} className="min-h-12 w-full rounded-md bg-emerald-700 px-4 font-semibold text-white disabled:opacity-60">
        {emailForm.formState.isSubmitting ? "A enviar..." : "Receber ligação de acesso"}
      </button>
      <Link href="/login" className="block text-center text-sm text-slate-600 underline-offset-4 hover:underline">
        Voltar ao início
      </Link>
    </form>
  );
}
