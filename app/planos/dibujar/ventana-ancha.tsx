"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useVisibleArea } from "./ventana";

interface WideWindowProps {
  title: string;
  onClose: () => void;
  /** Que también se cierre al tocar fuera. No, si dentro hay algo a medias que se perdería. */
  closeOutside?: boolean;
  children: ReactNode;
}

/** Ventana ancha: a toda la pantalla en el móvil y centrada en el ordenador. Se cierra con Escape, con la X o tocando fuera. */
export function WideWindow({ title, onClose, closeOutside = true, children }: WideWindowProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // En el móvil, lo que deja libre el teclado: así se sigue viendo lo que se mide mientras se escribe.
  const area = useVisibleArea();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    // Lo de detrás no se toca ni se alcanza con el tabulador: ni la página ni el editor en el que se abre.
    const behind: HTMLElement[] = [];
    for (let element: Element | null = rootRef.current; element && element !== document.body; element = element.parentElement) {
      for (const other of element.parentElement?.children ?? []) {
        if (other !== element && other instanceof HTMLElement && !other.inert && !other.matches("script, style, next-route-announcer")) behind.push(other);
      }
    }
    for (const element of behind) element.inert = true;
    panelRef.current?.focus();
    return () => {
      for (const element of behind) element.inert = false;
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div ref={rootRef} className="fixed inset-x-0 z-50 flex items-end justify-center lg:items-center lg:p-6" style={{ top: area.top, height: area.height || "100dvh" }}>
      <div aria-hidden className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]" onClick={closeOutside ? onClose : undefined} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="relative flex h-full w-full flex-col bg-background text-foreground shadow-raised outline-none lg:h-[min(54rem,100%)] lg:max-w-7xl lg:overflow-hidden lg:rounded-card lg:border lg:border-border">
        <div className="flex items-center justify-between gap-3 border-b border-border py-1.5 pr-1.5 pl-4 lg:pl-5">
          <h2 className="text-lg font-bold tracking-tight">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="inline-flex size-11 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground">
            <X aria-hidden className="size-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
