"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function CancelInvitationButton({ invitationId }: { invitationId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function cancelInvitation() {
    if (!window.confirm("Cancelar este convite?")) return;
    setBusy(true);
    const response = await fetch(`/api/invitations/${invitationId}`, {
      method: "DELETE",
    });
    setBusy(false);
    if (!response.ok) {
      window.alert("Não foi possível cancelar o convite.");
      return;
    }
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={cancelInvitation}
      disabled={busy}
      aria-label="Cancelar convite"
      title="Cancelar convite"
      className="grid size-11 shrink-0 place-items-center rounded-md border border-red-200 text-red-700 disabled:opacity-60"
    >
      <X aria-hidden="true" />
    </button>
  );
}