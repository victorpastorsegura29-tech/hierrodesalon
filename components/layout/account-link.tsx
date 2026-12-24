"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserRound } from "lucide-react";
import { features } from "@/config/sitio";
import { hasStoredSession, SESSION_CHANGE_EVENT, SESSION_STORAGE_KEY } from "@/lib/cuentas/sesion-local";
import { cn } from "@/lib/utils";

/**
 * Acceso a la cuenta en la cabecera: «Invitado · Entrar» si no hay sesión y
 * «Tu cuenta» si la hay. Mira solo el localStorage, sin cargar Supabase.
 */
export function AccountLink({ className }: { className?: string }) {
  const pathname = usePathname();
  // null mientras no se sabe (en el servidor y el primer pintado): así no
  // parpadea «Invitado» a quien ya ha entrado.
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    const update = () => setSignedIn(hasStoredSession());
    update();
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === SESSION_STORAGE_KEY) update();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(SESSION_CHANGE_EVENT, update);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(SESSION_CHANGE_EVENT, update);
    };
  }, [pathname]);

  if (!features.accounts) return null;

  const active = pathname === "/cuenta" || pathname.startsWith("/cuenta/");

  // Cuánto texto cabe depende del ancho: en los móviles más estrechos y en
  // escritorio pequeño (con todo el menú al lado) solo el icono; en el resto,
  // «Entrar» o «Invitado · Entrar». El nombre accesible es siempre completo.
  return (
    <Link
      href="/cuenta"
      aria-current={active ? "page" : undefined}
      aria-label={signedIn ? "Tu cuenta" : "Estás como invitado. Entrar o crear una cuenta"}
      title={signedIn ? "Tu cuenta" : "Estás como invitado. Entrar o crear una cuenta"}
      className={cn("group flex min-h-12 shrink-0 items-center px-0.5 max-[359px]:px-0", className)}
    >
      <span
        className={cn(
          "flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-control border text-sm font-medium whitespace-nowrap transition-colors group-active:scale-[0.97]",
          "min-[385px]:px-3 lg:px-0 xl:px-3",
          active || signedIn
            ? "border-foreground bg-foreground text-background"
            : "border-border bg-card text-foreground group-hover:border-foreground",
          signedIn === null && "invisible",
        )}
      >
        <UserRound aria-hidden className="size-4 shrink-0" />
        <span className="hidden min-[385px]:inline lg:hidden xl:inline">
          {signedIn ? (
            <>
              <span className="hidden sm:inline">Tu cuenta</span>
              <span className="sm:hidden">Cuenta</span>
            </>
          ) : (
            <>
              <span className="hidden opacity-70 sm:inline lg:hidden xl:inline">Invitado · </span>
              Entrar
            </>
          )}
        </span>
      </span>
    </Link>
  );
}
