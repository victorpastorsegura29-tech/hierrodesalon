"use client";

// «¿Ves algo raro? Avísanos»: abre el correo ya escrito con la página y los
// datos de la herramienta. La dirección se monta al pulsar (no va en el HTML:
// Cloudflare cambia los correos que ve en el HTML por un enlace que sin
// JavaScript da error).

import { MessageSquareWarning } from "lucide-react";
import { owner } from "@/config/sitio";
import { problemMailto } from "@/lib/contacto/aviso";
import { cn } from "@/lib/utils";

interface ReportProblemLinkProps {
  /** Datos de la herramienta que ayudan a reproducirlo, una línea cada uno. */
  details?: () => ReadonlyArray<string>;
  /** Dirección que vuelve a abrir lo mismo (si la de la barra no lleva los datos). */
  url?: () => string;
  className?: string;
}

export function ReportProblemLink({ details, url, className }: ReportProblemLinkProps) {
  const address = owner.contactEmail;
  if (!address) return null;

  const open = () => {
    window.location.href = problemMailto(address, {
      title: document.title,
      url: url?.() ?? window.location.href,
      extra: details?.(),
      userAgent: navigator.userAgent,
    });
  };

  return (
    <button
      type="button"
      onClick={open}
      className={cn("inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline", className)}
    >
      <MessageSquareWarning aria-hidden className="size-4 shrink-0" />
      ¿Ves algo raro? Avísanos
    </button>
  );
}
