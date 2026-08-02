import ResetForm from "@/features/auth/components/ResetForm";

export default function ResetPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow p-6">
        <h1 className="text-xl font-bold mb-4">Recuperar palavra-passe</h1>
        <ResetForm />
      </div>
    </div>
  );
}
