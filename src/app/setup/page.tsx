import { SetupForm } from "@/features/companies/SetupForm";

export default function SetupPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <section className="w-full max-w-md rounded-md border bg-white p-6">
        <h1 className="text-2xl font-bold">Configurar empresa</h1>
        <p className="mb-6 mt-2 text-sm text-slate-600">
          Crie a empresa inicial. A sua conta ficará com perfil de gestor.
        </p>
        <SetupForm />
      </section>
    </main>
  );
}
