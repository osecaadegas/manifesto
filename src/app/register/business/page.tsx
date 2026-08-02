import { BriefcaseBusiness } from "lucide-react";
import { BusinessRegistrationForm } from "@/features/auth/components/BusinessRegistrationForm";

export default function BusinessRegistrationPage() {
  return (
    <main className="min-h-screen bg-slate-100 px-4 py-10 sm:py-16">
      <section className="mx-auto w-full max-w-xl rounded-md border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <span className="grid size-11 place-items-center rounded-md bg-blue-700 text-white">
          <BriefcaseBusiness aria-hidden="true" />
        </span>
        <h1 className="mt-5 text-3xl font-bold">Registar empresa</h1>
        <p className="mb-7 mt-2 text-sm text-slate-600">
          Crie a empresa e a primeira conta de gestor.
        </p>
        <BusinessRegistrationForm />
      </section>
    </main>
  );
}
