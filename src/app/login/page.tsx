import Link from "next/link";
import { BriefcaseBusiness, HardHat } from "lucide-react";
import LoginForm from "@/features/auth/components/LoginForm";

export default function LoginPage() {
  return (
    <main className="min-h-screen bg-slate-100 px-4 py-10 sm:py-16">
      <div className="mx-auto grid w-full max-w-4xl gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-md border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <p className="text-sm font-semibold text-blue-700">Motor de Evidência</p>
          <h1 className="mt-2 text-3xl font-bold">Criar uma conta</h1>
          <p className="mt-2 text-sm text-slate-600">
            Escolha o tipo de acesso para continuar o registo.
          </p>
          <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <Link
              href="/register/business"
              className="flex min-h-24 items-center gap-4 rounded-md border border-slate-300 p-4 transition hover:border-blue-600 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-md bg-blue-700 text-white">
                <BriefcaseBusiness aria-hidden="true" />
              </span>
              <span>
                <strong className="block">Sou uma empresa</strong>
                <span className="mt-1 block text-sm text-slate-600">
                  Criar empresa e conta de gestor
                </span>
              </span>
            </Link>
            <Link
              href="/register/worker"
              className="flex min-h-24 items-center gap-4 rounded-md border border-slate-300 p-4 transition hover:border-emerald-600 hover:bg-emerald-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-md bg-emerald-700 text-white">
                <HardHat aria-hidden="true" />
              </span>
              <span>
                <strong className="block">Sou trabalhador</strong>
                <span className="mt-1 block text-sm text-slate-600">
                  Ativar um convite da empresa
                </span>
              </span>
            </Link>
          </div>
        </section>
        <section className="rounded-md border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <h2 className="text-2xl font-bold">Já tem conta?</h2>
          <p className="mb-6 mt-1 text-sm text-slate-600">Entre para continuar.</p>
          <LoginForm />
        </section>
      </div>
    </main>
  );
}
