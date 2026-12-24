"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Lock, UserRound } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { FREE_MONTHLY_DOCUMENTS, FREE_PROJECT_LIMIT, PACK_PROJECT_LIMIT, PRO_MONTHLY_DOCUMENT_LIMIT } from "@/config/planes";
import { limitsActive, loadEntitlement, OPEN_ENTITLEMENT, type Entitlement, type LimitResult } from "@/lib/cuentas/limites";
import { SESSION_CHANGE_EVENT } from "@/lib/cuentas/sesion-local";
import { cn } from "@/lib/utils";

/**
 * Plan de quien está dentro. Con los pagos apagados es «todo abierto» desde el
 * primer pintado; con los pagos encendidos es null mientras se pregunta.
 */
export function useEntitlement(): Entitlement | null {
  const [entitlement, setEntitlement] = useState<Entitlement | null>(limitsActive() ? null : OPEN_ENTITLEMENT);
  useEffect(() => {
    if (!limitsActive()) return;
    let cancelled = false;
    const update = () => {
      void loadEntitlement().then((next) => {
        // Si no se ha podido preguntar, se queda lo que ya se sabía
        if (!cancelled) setEntitlement((current) => (next.unknown && current ? current : next));
      });
    };
    update();
    window.addEventListener(SESSION_CHANGE_EVENT, update);
    window.addEventListener("online", update);
    return () => {
      cancelled = true;
      window.removeEventListener(SESSION_CHANGE_EVENT, update);
      window.removeEventListener("online", update);
    };
  }, []);
  return entitlement;
}

type Blocked = Extract<LimitResult, { ok: false }>["reason"];

type LimitKind = "document" | "plan" | "project";

const COPY: Record<LimitKind, Record<Blocked, { title: string; text: string }>> = {
  project: {
    guest: {
      title: "Crea tu cuenta para guardar proyectos",
      text: `Estás como invitado. Con una cuenta gratis guardas ${FREE_PROJECT_LIMIT} proyectos en tu cuenta y los abres desde cualquier dispositivo. Para retomar un borrador local, vuelve desde este navegador.`,
    },
    limit: {
      title: "Ya tienes todos los proyectos de tu plan",
      text: `El plan Gratis guarda ${FREE_PROJECT_LIMIT} proyectos (${PACK_PROJECT_LIMIT} si has comprado documentos sueltos) y Pro los guarda sin límite. Borra uno que ya no necesites en «Mis proyectos» o mira los planes.`,
    },
    "fair-use": { title: "Límite alcanzado", text: "Escríbenos a dudas@instalacalc.es." },
    error: { title: "No se ha podido guardar el proyecto", text: "Comprueba la conexión y vuelve a intentarlo." },
  },
  document: {
    guest: {
      title: "Crea tu cuenta para descargar",
      text: `Estás como invitado. Con una cuenta gratis descargas ${FREE_MONTHLY_DOCUMENTS} boletines o memorias al mes; la vista previa la puedes usar sin cuenta.`,
    },
    limit: {
      title: "Ya has usado tus documentos de este mes",
      text: `El plan Gratis incluye ${FREE_MONTHLY_DOCUMENTS} expedientes nuevos al mes (volver a descargar uno ya hecho no cuenta). Para seguir, compra documentos sueltos o pásate a Pro.`,
    },
    "fair-use": {
      title: "Has llegado al uso razonable de este mes",
      text: `Pro incluye hasta ${PRO_MONTHLY_DOCUMENT_LIMIT} obras nuevas al mes. Escríbenos a dudas@instalacalc.es y lo ampliamos.`,
    },
    error: { title: "No se ha podido comprobar tu plan", text: "Comprueba la conexión y vuelve a intentarlo." },
  },
  plan: {
    guest: {
      title: "Crea tu cuenta para abrir tu plano",
      text: "Con una cuenta gratis puedes ver un plano tuyo en 3D. Al volver tendrás que elegir el archivo otra vez. Los ejemplos se ven sin cuenta.",
    },
    limit: {
      title: "Tu plan incluye un plano",
      text: "Ya has abierto un plano propio (ese lo puedes volver a abrir siempre). Para abrir más, con metros de cable y edificios por plantas, pásate a Pro con planos.",
    },
    "fair-use": { title: "Límite alcanzado", text: "Escríbenos a dudas@instalacalc.es." },
    error: { title: "No se ha podido comprobar tu plan", text: "Comprueba la conexión y vuelve a intentarlo." },
  },
};

/** Aviso cuando el plan no deja hacer algo, con el siguiente paso. */
export function LimitNotice({ reason, kind, text, className }: { reason: Blocked; kind: LimitKind; /** En lugar de la explicación de siempre. */ text?: string; className?: string }) {
  const copy = COPY[kind][reason];
  const path = usePathname();
  const next = kind === "plan" ? "planos" : path === "/proyectos" ? "proyectos" : "documentos";
  return (
    <div role="alert" className={cn("rounded-control border border-border bg-muted p-3 text-sm leading-snug text-foreground", className)}>
      <p className="flex gap-2 font-semibold">
        {reason === "guest" ? <UserRound aria-hidden className="mt-0.5 size-4 shrink-0" /> : <Lock aria-hidden className="mt-0.5 size-4 shrink-0" />}
        {copy.title}
      </p>
      <p className="mt-1">{text ?? copy.text}</p>
      {reason === "guest" ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Link href={`/cuenta?vista=registro&siguiente=${next}`} className={cn(buttonVariants({ variant: "primary", block: true, size: "compact" }))}>
            Crear cuenta
          </Link>
          <Link href={`/cuenta?siguiente=${next}`} className={cn(buttonVariants({ variant: "outline", block: true, size: "compact" }))}>
            Entrar
          </Link>
        </div>
      ) : reason === "limit" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/precios" className={cn(buttonVariants({ variant: "primary", size: "compact" }))}>
            Ver planes
          </Link>
          {kind === "project" ? (
            <Link href="/proyectos" className={cn(buttonVariants({ variant: "outline", size: "compact" }))}>
              Mis proyectos
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Tarjeta en lugar de una parte que solo tiene Pro con planos. */
export function UpgradeCard({ title, text, className }: { title: string; text: string; className?: string }) {
  return (
    <div className={cn("rounded-card border border-dashed border-border bg-card p-4 sm:p-6", className)}>
      <p className="flex items-center gap-2 text-[0.9375rem] font-semibold text-foreground">
        <Lock aria-hidden className="size-4 shrink-0" />
        {title}
      </p>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{text}</p>
      <Link href="/precios" className={cn(buttonVariants({ variant: "outline", size: "compact" }), "mt-3")}>
        Ver Pro con planos
      </Link>
    </div>
  );
}
