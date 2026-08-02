"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function InviteUserForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    const form = event.currentTarget;
    const values = new FormData(form);
    const response = await fetch("/api/users/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: values.get("name"),
        email: values.get("email"),
        role: values.get("role"),
      }),
    });
    const result = await response.json();
    setBusy(false);
    if (!response.ok)
      return setMessage(result.error ?? "Não foi possível enviar o convite.");
    form.reset();
    setMessage("Convite enviado.");
    router.refresh();
  }
  const inputClass =
    "mt-1 min-h-11 w-full rounded-md border border-slate-300 px-3";
  return (
    <form
      onSubmit={submit}
      className="space-y-3 rounded-md border bg-white p-5"
    >
      <h2 className="font-bold">Convidar utilizador</h2>
      <label className="block text-sm font-semibold">
        Nome
        <input name="name" required minLength={2} className={inputClass} />
      </label>
      <label className="block text-sm font-semibold">
        Email
        <input name="email" type="email" required className={inputClass} />
      </label>
      <label className="block text-sm font-semibold">
        Perfil
        <select name="role" className={inputClass}>
          <option value="funcionario">Funcionário</option>
          <option value="prestador">Prestador externo</option>
        </select>
      </label>
      {message && (
        <p aria-live="polite" className="text-sm">
          {message}
        </p>
      )}
      <button
        disabled={busy}
        className="min-h-11 w-full rounded-md bg-slate-950 font-semibold text-white"
      >
        {busy ? "A enviar..." : "Enviar convite"}
      </button>
    </form>
  );
}
