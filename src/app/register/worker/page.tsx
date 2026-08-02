import { HardHat } from "lucide-react";
import { WorkerRegistrationForm } from "@/features/auth/components/WorkerRegistrationForm";

export default function WorkerRegistrationPage() {
  return (
    <main className="min-h-screen bg-slate-100 px-4 py-10 sm:py-16">
      <section className="mx-auto w-full max-w-md rounded-md border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <span className="grid size-11 place-items-center rounded-md bg-emerald-700 text-white">
          <HardHat aria-hidden="true" />
        </span>
        <h1 className="mt-5 text-3xl font-bold">Registo de trabalhador</h1>
        <p className="mb-7 mt-2 text-sm text-slate-600">
          Ative o convite enviado pela sua empresa.
        </p>
        <WorkerRegistrationForm />
      </section>
    </main>
  );
}
