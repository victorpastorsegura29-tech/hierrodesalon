"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inertBehind } from "@/components/ui/inert-behind";

interface SheetProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Botones fijos al pie (guardar, borrar...). */
  footer?: ReactNode;
  /** Hay algo escrito sin guardar: antes de cerrarla se pregunta. */
  unsaved?: boolean;
}

/**
 * Hoja para formularios y fichas: sube desde abajo en el móvil (al alcance del
 * pulgar) y es una ventana centrada en el escritorio. Se cierra con Escape, con
 * la X o tocando fuera; con algo sin guardar, pregunta antes.
 */
export function Sheet({ title, onClose, children, footer, unsaved = false }: SheetProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [asking, setAsking] = useState(false);
  /** Dónde se estaba escribiendo al preguntar si se cierra, para volver ahí. */
  const writing = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    const release = inertBehind(rootRef.current);
    // El campo por el que se empieza a escribir, si lo hay
    (panelRef.current?.querySelector<HTMLElement>("[data-autofocus]") ?? panelRef.current)?.focus();
    return () => {
      release();
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  const tryClose = useCallback(() => {
    if (!unsaved) return onClose();
    if (panelRef.current?.contains(document.activeElement)) writing.current = document.activeElement as HTMLElement;
    setAsking(true);
  }, [unsaved, onClose]);
  const keepWriting = useCallback(() => {
    setAsking(false);
    (writing.current ?? panelRef.current)?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Escape cierra solo esta ventana, no el panel desde el que se abrió
      event.stopPropagation();
      if (asking) keepWriting();
      else tryClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [asking, keepWriting, tryClose]);

  const footerClass = "border-t border-border px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5";
  return (
    <div ref={rootRef} className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <div aria-hidden className="absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]" onClick={tryClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="relative flex max-h-[92dvh] w-full flex-col rounded-t-2xl border border-border bg-background shadow-raised outline-none sm:max-w-xl sm:rounded-card"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <h2 className="panel-title">{title}</h2>
          <button
            type="button"
            onClick={tryClose}
            aria-label="Cerrar"
            className="-mr-2 inline-flex size-11 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">{children}</div>
        {asking ? (
          <div role="alertdialog" aria-label="Cambios sin guardar" className={footerClass}>
            <p className="text-[0.9375rem] font-medium text-foreground">No has guardado lo que has escrito.</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button autoFocus onClick={keepWriting}>
                Seguir escribiendo
              </Button>
              <Button variant="outline" onClick={onClose}>
                Salir sin guardar
              </Button>
            </div>
          </div>
        ) : footer ? (
          <div className={`flex flex-wrap gap-2 ${footerClass}`}>{footer}</div>
        ) : null}
      </div>
    </div>
  );
}
