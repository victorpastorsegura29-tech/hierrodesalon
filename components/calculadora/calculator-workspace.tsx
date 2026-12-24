"use client";

import { createContext, useRef, useState, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { DETAIL_ATTRIBUTE, FORM_ATTRIBUTE, WORKSPACE_ATTRIBUTE } from "./report-collect";
import { ToastProvider } from "./toast";

export const InputOrigin = createContext<string | null>(null);

interface CalculatorWorkspaceProps {
  /** Datos del cálculo, sin etiquetas ni formato del resultado. */
  inputs: unknown;
  origin?: "Ejemplo" | "Guardado" | "Datos recibidos";
  clearExample?: () => void;
  /** Dibujo de la instalación con los datos de ahora, encima de los campos. */
  figure?: ReactNode;
  /**
   * «line»: en el móvil los datos van sin tarjeta, con cifras grandes, y el
   * dibujo se queda a la vista bajo la cabecera mientras se escriben.
   */
  mobileLayout?: "card" | "line";
  /** Campos de datos de la calculadora. */
  form: ReactNode;
  /** Normalmente un <ResultPanel />. */
  result: ReactNode;
  /** Aviso que va encima de los datos (por ejemplo, "datos de prueba"). */
  notice?: ReactNode;
  /** Detalle del resultado que no cabe en el panel: tablas de circuitos, de tomas... */
  detail?: ReactNode;
  /** Título de la tarjeta de detalle. */
  detailTitle?: string;
}

/**
 * Bloque de cálculo común a todas las calculadoras.
 * Escritorio: datos a la izquierda y resultado fijo a la derecha.
 * Móvil: datos arriba y barra de resultado pegada abajo.
 */
export function CalculatorWorkspace({ figure, form, result, notice, detail, detailTitle = "Detalle", inputs, origin = "Ejemplo", clearExample, mobileLayout = "card" }: CalculatorWorkspaceProps) {
  const line = mobileLayout === "line";
  const fields = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(inputs);
  const [initial] = useState(key);
  const [started, setStarted] = useState(false);
  const source = !started && initial === key ? origin : null;

  function useMyData() {
    if (clearExample) {
      clearExample();
      setStarted(true);
    }
    const first = fields.current?.querySelector<HTMLInputElement>('input[type="text"]:enabled, input[type="number"]:enabled')
      ?? fields.current?.querySelector<HTMLElement>("select:enabled, button:enabled");
    first?.focus({ preventScroll: true });
    first?.scrollIntoView({ block: "center" });
  }
  return (
    <ToastProvider>
      <div {...{ [WORKSPACE_ATTRIBUTE]: "" }} className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] lg:gap-8">
        <div className="grid min-w-0 gap-6">
          {notice}
          {line && figure ? (
            // En pantallas bajas no se queda pegado: dejaría muy poco sitio a los datos
            <div className="z-20 max-sm:-mx-4 max-sm:border-b max-sm:border-border max-sm:bg-background max-sm:px-4 max-sm:py-3 max-sm:[@media(min-height:43rem)]:sticky max-sm:top-14">{figure}</div>
          ) : figure}
          <Card className={cn("p-4 sm:p-6", line && "max-sm:border-0 max-sm:bg-transparent max-sm:p-0")}>
            <div className="mb-4 flex min-h-11 flex-wrap items-center justify-between gap-x-2">
              <h2 className="panel-title">{source === "Ejemplo" ? "Datos de ejemplo" : "Datos"}</h2>
              {source === "Ejemplo" && (
                <button type="button" onClick={useMyData} className="min-h-11 text-sm font-semibold text-primary-text underline underline-offset-4">
                  Usar mis datos
                </button>
              )}
            </div>
            {/* Los márgenes de desplazamiento dejan el campo enfocado entre el dibujo y la barra del resultado */}
            <div ref={fields} {...{ [FORM_ATTRIBUTE]: "" }}
              className={cn("grid gap-5", line && "max-sm:**:[input,select,button]:scroll-mt-72 max-sm:**:[input,select,button]:scroll-mb-28")}>
              {form}
            </div>
          </Card>
          {detail ? (
            <Card {...{ [DETAIL_ATTRIBUTE]: detailTitle }} className="overflow-hidden p-4 sm:p-6">
              <h2 className="panel-title mb-4">{detailTitle}</h2>
              {detail}
            </Card>
          ) : null}
        </div>
        <InputOrigin.Provider value={source}>{result}</InputOrigin.Provider>
      </div>
    </ToastProvider>
  );
}
