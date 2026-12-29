"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Info } from "lucide-react";

type ToastKind = "ok" | "info";

interface ToastState {
  id: number;
  message: string;
  kind: ToastKind;
  /** El aviso está saliendo (baja y funde en 160 ms). */
  leaving?: boolean;
}

interface ToastApi {
  show: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/** Avisos breves al copiar o guardar. Desaparecen solos a los pocos segundos. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const show = useCallback((message: string, kind: ToastKind = "ok") => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setToast({ id: Date.now(), message, kind });
    timerRef.current = setTimeout(() => {
      setToast((current) => (current ? { ...current, leaving: true } : current));
      timerRef.current = setTimeout(() => setToast(null), 160);
      // Los avisos largos se quedan más rato: hay que poder leerlos
    }, Math.max(2800, message.length * 70));
  }, []);

  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-28 z-50 flex justify-center px-4 lg:bottom-8"
      >
        {toast ? (
          // Pantalla oscura en los dos temas, para que el icono flúor se vea siempre
          <div
            key={toast.id}
            data-theme="dark"
            className={`${toast.leaving ? "toast-out" : "toast-in"} pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-control border border-display-line bg-display px-4 py-3 text-sm font-medium text-on-display shadow-raised`}
          >
            {toast.kind === "ok" ? (
              <Check aria-hidden className="size-4 shrink-0 text-ok" />
            ) : (
              <Info aria-hidden className="size-4 shrink-0 text-accent" />
            )}
            {toast.message}
          </div>
        ) : null}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast debe usarse dentro de <ToastProvider>");
  return context;
}
