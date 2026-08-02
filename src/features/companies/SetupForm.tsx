"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function SetupForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const data = new FormData(event.currentTarget);
    const response = await fetch("/api/company/bootstrap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        companyName: data.get("companyName"),
        displayName: data.get("displayName"),
      }),
    });
    const result = await response.json();
    setBusy(false);
    if (!response.ok) return setError(result.error);
    router.push("/");
    router.refresh();
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block text-sm font-semibold">
        O seu nome
        <input
          name="displayName"
          required
          minLength={2}
          className="mt-1 min-h-12 w-full rounded-md border px-3"
        />
      </label>
      <label className="block text-sm font-semibold">
        Nome da empresa
        <input
          name="companyName"
          required
          minLength={2}
          className="mt-1 min-h-12 w-full rounded-md border px-3"
        />
      </label>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button
        disabled={busy}
        className="min-h-12 w-full rounded-md bg-slate-950 font-semibold text-white"
      >
        {busy ? "A criar..." : "Criar empresa"}
      </button>
    </form>
  );
}
