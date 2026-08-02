"use client";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { useState } from "react";

const schema = z.object({ email: z.string().email() });
type Form = z.infer<typeof schema>;

export default function ResetForm() {
  const [msg, setMsg] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors } } = useForm<Form>({ resolver: zodResolver(schema) });
  const onSubmit = async (data: Form) => {
    const supabase = createBrowserSupabaseClient();
    const { error } = await supabase.auth.resetPasswordForEmail(data.email);
    setMsg(error ? error.message : "Verifique o seu email");
  };
  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <input {...register("email")} placeholder="Email" className="w-full border rounded-lg p-3" />
      {errors.email && <p className="text-red-600 text-xs">{errors.email.message}</p>}
      <button className="w-full bg-slate-900 text-white rounded-lg p-3">Enviar</button>
      {msg && <p className="text-sm">{msg}</p>}
    </form>
  );
}
