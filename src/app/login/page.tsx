import Link from "next/link";
import LoginForm from "@/features/auth/components/LoginForm";

export default function LoginPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-white rounded-2xl shadow p-6">
        <h1 className="text-2xl font-bold mb-1">Motor de Evidência</h1>
        <p className="text-sm text-slate-600 mb-6">Entrar na sua conta</p>
        <LoginForm />
        <p className="text-xs text-slate-500 mt-4">
          Não tem conta? Contacte o gestor.
        </p>
      </div>
    </div>
  );
}
