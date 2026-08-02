"use client";
import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";

const schema = z.object({
  email: z.string().email("Email inválido"),
  password: z.string().min(6, "Mínimo 6 caracteres"),
});

type Form = z.infer<typeof schema>;

export default function LoginForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Form>({
    resolver: zodResolver(schema)
  });

  const onSubmit = async (data: Form) => {
    setError(null);
    const supabase = createBrowserSupabaseClient();
    const { error: err } = await supabase.auth.signInWithPassword(data);
    if (err) {
      setError(err.message);
      return;
    }
    router.push("/");
    router.refresh();
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <div>
        <label className="text-sm">Email</label>
        <input {...register("email")} className="w-full border rounded-lg p-3 mt-1" />
        {errors.email && <p className="text-red-600 text-xs mt-1">{errors.email.message}</p>}
      </div>
      <div>
        <label className="text-sm">Palavra-passe</label>
        <input type="password" {...register("password")} className="w-full border rounded-lg p-3 mt-1" />
        {errors.password && <p className="text-red-600 text-xs mt-1">{errors.password.message}</p>}
      </div>
      {error && <p className="text-red-600 text-sm">{error}</p>}
      <button disabled={isSubmitting} className="w-full bg-slate-900 text-white rounded-lg p-3 font-medium">
        {isSubmitting ? "A entrar..." : "Entrar"}
      </button>
      <Link href="/reset-password" className="block text-center text-sm text-slate-600">Recuperar palavra-passe</Link>
    </form>
  );
}
