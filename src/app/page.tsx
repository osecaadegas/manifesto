import Dashboard from "@/features/dashboard/components/Dashboard";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  return (
    <main className="min-h-screen bg-slate-50">
      <Dashboard />
    </main>
  );
}
