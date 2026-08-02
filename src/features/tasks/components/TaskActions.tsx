"use client";

import { Camera, Check, MapPin, Pause, Play, RotateCcw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

type Role = "gestor" | "funcionario" | "prestador";

export function TaskActions({
  taskId,
  status,
  role,
}: {
  taskId: string;
  status: string;
  role: Role;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blockOpen, setBlockOpen] = useState(false);
  const [validationOpen, setValidationOpen] = useState<
    "aprovada" | "rejeitada" | null
  >(null);

  async function call(path: string, method = "POST", body?: object) {
    setBusy(true);
    setError(null);
    const response = await fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json();
    setBusy(false);
    if (!response.ok) {
      setError(result.error ?? "Não foi possível concluir a ação.");
      return false;
    }
    router.refresh();
    return true;
  }

  async function upload(file: File, requestLocation: boolean) {
    setBusy(true);
    setError(null);
    let location: {
      status: string;
      latitude?: number;
      longitude?: number;
      accuracy?: number;
    } = { status: requestLocation ? "indisponivel" : "recusada" };
    if (requestLocation && navigator.geolocation) {
      location = await new Promise((resolve) =>
        navigator.geolocation.getCurrentPosition(
          (position) =>
            resolve({
              status: "autorizada",
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
              accuracy: position.coords.accuracy,
            }),
          () => resolve({ status: "indisponivel" }),
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
        ),
      );
    }
    const data = new FormData();
    data.set("file", file);
    data.set("deviceCapturedAt", new Date().toISOString());
    data.set("locationStatus", location.status);
    if (location.latitude !== undefined)
      data.set("latitude", String(location.latitude));
    if (location.longitude !== undefined)
      data.set("longitude", String(location.longitude));
    if (location.accuracy !== undefined)
      data.set("locationAccuracy", String(location.accuracy));
    const response = await fetch(`/api/tasks/${taskId}/evidence`, {
      method: "POST",
      body: data,
    });
    const result = await response.json();
    setBusy(false);
    if (!response.ok)
      return setError(result.error ?? "Não foi possível enviar a fotografia.");
    router.refresh();
  }

  return (
    <section className="space-y-3 border-t border-slate-200 pt-5">
      <h2 className="font-bold">Ações</h2>
      {error && (
        <p
          role="alert"
          className="rounded-md bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {role !== "gestor" && status === "atribuida" && (
        <Action
          icon={Play}
          disabled={busy}
          onClick={() =>
            call(`/api/tasks/${taskId}/status`, "PATCH", {
              status: "em_execucao",
            })
          }
        >
          Iniciar tarefa
        </Action>
      )}
      {role !== "gestor" && ["atribuida", "em_execucao"].includes(status) && (
        <Action icon={Pause} disabled={busy} onClick={() => setBlockOpen(true)}>
          Registar bloqueio
        </Action>
      )}
      {role !== "gestor" && status === "bloqueada" && (
        <Action
          icon={RotateCcw}
          disabled={busy}
          onClick={() => call(`/api/tasks/${taskId}/resume`)}
        >
          Retomar tarefa
        </Action>
      )}
      {role !== "gestor" && ["em_execucao", "rejeitada"].includes(status) && (
        <>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file)
                upload(
                  file,
                  window.confirm(
                    "Autoriza recolher a localização apenas para esta prova?",
                  ),
                );
            }}
          />
          <Action
            icon={Camera}
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            Tirar ou carregar fotografia
          </Action>
          <Action
            icon={Check}
            disabled={busy}
            onClick={() =>
              call(`/api/tasks/${taskId}/status`, "PATCH", {
                status:
                  status === "rejeitada"
                    ? "em_execucao"
                    : "concluida_aguar_val",
              })
            }
          >
            {status === "rejeitada"
              ? "Corrigir e retomar"
              : "Concluir e enviar"}
          </Action>
        </>
      )}
      {role === "gestor" && status === "concluida_aguar_val" && (
        <div className="grid grid-cols-2 gap-3">
          <Action
            icon={Check}
            disabled={busy}
            onClick={() => setValidationOpen("aprovada")}
          >
            Aprovar
          </Action>
          <Action
            icon={X}
            disabled={busy}
            onClick={() => setValidationOpen("rejeitada")}
          >
            Rejeitar
          </Action>
        </div>
      )}
      {blockOpen && (
        <InlineForm
          title="Motivo do bloqueio"
          required
          onCancel={() => setBlockOpen(false)}
          onSubmit={async (value) => {
            if (
              await call(`/api/tasks/${taskId}/block`, "POST", {
                reason: "outro",
                details: value,
              })
            )
              setBlockOpen(false);
          }}
        />
      )}
      {validationOpen && (
        <InlineForm
          title={
            validationOpen === "rejeitada"
              ? "Fundamentação da rejeição"
              : "Observação da aprovação"
          }
          required={validationOpen === "rejeitada"}
          onCancel={() => setValidationOpen(null)}
          onSubmit={async (value) => {
            if (
              await call(`/api/tasks/${taskId}/validation`, "POST", {
                decision: validationOpen,
                note: value || null,
              })
            )
              setValidationOpen(null);
          }}
        />
      )}
      {busy && (
        <p aria-live="polite" className="text-sm text-slate-600">
          A processar...
        </p>
      )}
    </section>
  );
}

function Action({
  icon: Icon,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: typeof MapPin }) {
  return (
    <button
      {...props}
      className="flex min-h-12 w-full items-center justify-center gap-2 rounded-md bg-slate-950 px-4 font-semibold text-white disabled:opacity-60"
    >
      <Icon size={20} aria-hidden="true" />
      {children}
    </button>
  );
}
function InlineForm({
  title,
  required,
  onCancel,
  onSubmit,
}: {
  title: string;
  required: boolean;
  onCancel: () => void;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState("");
  return (
    <div className="rounded-md border border-slate-300 bg-slate-50 p-4">
      <label className="block text-sm font-semibold">
        {title}
        <textarea
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="mt-2 min-h-24 w-full rounded-md border border-slate-300 p-3"
        />
      </label>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 rounded-md border border-slate-300 bg-white"
        >
          Cancelar
        </button>
        <button
          type="button"
          disabled={required && !value.trim()}
          onClick={() => onSubmit(value.trim())}
          className="min-h-11 rounded-md bg-slate-950 text-white disabled:opacity-40"
        >
          Confirmar
        </button>
      </div>
    </div>
  );
}
