"use client";

import { useEffect, useState } from "react";

export function PwaShell() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
    const update = () => setOffline(!navigator.onLine);
    update(); window.addEventListener("online", update); window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  return offline ? <div role="status" className="fixed inset-x-0 top-0 z-50 bg-amber-300 px-4 py-2 text-center text-sm font-semibold text-slate-950">Sem ligação. Algumas ações não estão disponíveis.</div> : null;
}