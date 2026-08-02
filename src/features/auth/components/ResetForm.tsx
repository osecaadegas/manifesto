"use client";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { useEffect, useState } from "react";

const emailSchema = z.object({ email: z.string().email("Email inválido") });
const passwordSchema = z
  .object({
    password: z.string().min(8, "Mínimo 8 caracteres"),
    confirmation: z.string(),
  })
  .refine((data) => data.password === data.confirmation, {
    message: "As palavras-passe não coincidem",
    path: ["confirmation"],
  });

type EmailForm = z.infer<typeof emailSchema>;
type PasswordForm = z.infer<typeof passwordSchema>;

export default function ResetForm() {
  const [msg, setMsg] = useState<string | null>(null);
  const [canSetPassword, setCanSetPassword] = useState(false);
  const emailForm = useForm<EmailForm>({ resolver: zodResolver(emailSchema) });
  const passwordForm = useForm<PasswordForm>({
    resolver: zodResolver(passwordSchema),
  });

  useEffect(() => {
    const supabase = createBrowserSupabaseClient();
    void supabase.auth.getSession().then(({ data }) => {
      setCanSetPassword(Boolean(data.session));
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setCanSetPassword(Boolean(session));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const requestReset = async (data: EmailForm) => {
    const supabase = createBrowserSupabaseClient();
    const { error } = await supabase.auth.resetPasswordForEmail(data.email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setMsg(error ? error.message : "Verifique o seu email");
  };

  const setPassword = async (data: PasswordForm) => {
    const supabase = createBrowserSupabaseClient();
    const { error } = await supabase.auth.updateUser({ password: data.password });
    if (error) {
      setMsg(error.message);
      return;
    }
    window.location.assign("/setup");
  };

  if (canSetPassword) {
    return (
      <form onSubmit={passwordForm.handleSubmit(setPassword)} className="space-y-4">
        <input
          type="password"
          {...passwordForm.register("password")}
          placeholder="Nova palavra-passe"
          className="w-full border rounded-lg p-3"
        />
        {passwordForm.formState.errors.password && (
          <p className="text-red-600 text-xs">
            {passwordForm.formState.errors.password.message}
          </p>
        )}
        <input
          type="password"
          {...passwordForm.register("confirmation")}
          placeholder="Confirmar palavra-passe"
          className="w-full border rounded-lg p-3"
        />
        {passwordForm.formState.errors.confirmation && (
          <p className="text-red-600 text-xs">
            {passwordForm.formState.errors.confirmation.message}
          </p>
        )}
        <button
          disabled={passwordForm.formState.isSubmitting}
          className="w-full bg-slate-900 text-white rounded-lg p-3"
        >
          {passwordForm.formState.isSubmitting ? "A guardar..." : "Definir palavra-passe"}
        </button>
        {msg && <p className="text-sm">{msg}</p>}
      </form>
    );
  }

  return (
    <form onSubmit={emailForm.handleSubmit(requestReset)} className="space-y-4">
      <input
        {...emailForm.register("email")}
        placeholder="Email"
        className="w-full border rounded-lg p-3"
      />
      {emailForm.formState.errors.email && (
        <p className="text-red-600 text-xs">
          {emailForm.formState.errors.email.message}
        </p>
      )}
      <button
        disabled={emailForm.formState.isSubmitting}
        className="w-full bg-slate-900 text-white rounded-lg p-3"
      >
        {emailForm.formState.isSubmitting ? "A enviar..." : "Enviar"}
      </button>
      {msg && <p className="text-sm">{msg}</p>}
    </form>
  );
}
