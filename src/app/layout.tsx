import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { PwaShell } from "@/components/PwaShell";
import "./globals.css";

export const metadata: Metadata = {
  title: "Motor de Evidência Operacional",
  description:
    "Gestão mobile-first de ordens de trabalho com provas fotográficas",
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: "#0f172a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-PT">
      <head>
        <link rel="icon" href="/icons/icon.svg" />
      </head>
      <body className="bg-slate-50 text-slate-900 antialiased">
        <PwaShell />
        {children}
      </body>
    </html>
  );
}
