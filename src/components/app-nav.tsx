import Link from "next/link";
import { ClipboardList, Home, Users, Wrench } from "lucide-react";

const items = [
  { href: "/", label: "Início", icon: Home },
  { href: "/tasks", label: "Tarefas", icon: ClipboardList },
  { href: "/work-orders", label: "Ordens", icon: Wrench },
  { href: "/users", label: "Equipa", icon: Users },
];

export function AppNav() {
  return (
    <nav
      aria-label="Navegação principal"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white md:inset-y-0 md:right-auto md:w-56 md:border-r md:border-t-0"
    >
      <div className="hidden px-5 py-7 text-lg font-bold md:block">
        Motor de Evidência
      </div>
      <div className="grid h-16 grid-cols-4 md:block md:h-auto md:px-3">
        {items.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="flex min-w-0 flex-col items-center justify-center gap-1 text-xs font-medium text-slate-700 md:mb-1 md:flex-row md:justify-start md:rounded-md md:px-3 md:py-3 md:text-sm"
          >
            <Icon aria-hidden="true" size={20} />
            <span>{label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
