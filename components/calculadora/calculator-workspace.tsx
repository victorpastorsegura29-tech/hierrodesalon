"use client";

import { createContext, useRef, useState, type ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { DETAIL_ATTRIBUTE, FORM_ATTRIBUTE, WORKSPACE_ATTRIBUTE } from "./report-collect";
import { ToastProvider } from "./toast";

export const InputOrigin = createContext<string | null>(null);
/** Dónde queda el resultado en el móvil: barra pegada abajo o pantalla pegada arriba. */
export const MobileDock = createContext<"top" | "bottom">("bottom");

interface CalculatorWorkspaceProps {
  /** Datos del cálculo, sin etiquetas ni formato del resultado. */
  inputs: unknown;
  origin?: "Ejemplo" | "Guardado" | "Datos recibidos";
  clearExample?: () => void;
  /** Dibujo de la instalación con los datos de ahora, encima de los campos. */
  figure?: ReactNode;
  /**
   * «top»: en el móvil el dibujo y el resultado forman una sola pantalla oscura
   * encima de los datos, y la cifra se queda pegada bajo la cabecera.
   */
  mobileDock?: "top" | "bottom";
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
 * Móvil: datos arriba y barra de resultado pegada abajo, o al revés con `mobileDock="top"`.
 */
export function CalculatorWorkspace({ figure, form, result, notice, detail, detailTitle = "Detalle", inputs, origin = "Ejemplo", clearExample, mobileDock = "bottom" }: CalculatorWorkspaceProps) {
  const dockTop = mobileDock === "top";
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
      <div {...{ [WORKSPACE_ATTRIBUTE]: "" }} className={cn("grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] lg:gap-8", dockTop && "max-lg:gap-y-0")}>
        {/* Con la pantalla arriba, en el móvil las piezas se colocan una a una: dibujo, resultado (order-1) y datos (order-2) */}
        <div className={cn("grid min-w-0 gap-6", dockTop && "max-lg:contents")}>
          {dockTop && notice ? <div className="max-lg:mb-4">{notice}</div> : notice}
          {dockTop && figure ? (
            <div data-theme="dark" className="-mx-4 bg-display px-4 pt-5 pb-4 sm:-mx-6 sm:px-6 lg:hidden">{figure}</div>
          ) : null}
          {dockTop ? <div className="max-lg:hidden">{figure}</div> : figure}
          <Card className={cn("p-4 sm:p-6", dockTop && "max-lg:order-2 max-lg:mt-5")}>
            <div className="mb-4 flex min-h-11 flex-wrap items-center justify-between gap-x-2">
              <h2 className="panel-title">{source === "Ejemplo" ? "Datos de ejemplo" : "Datos"}</h2>
              {source === "Ejemplo" && (
                <button type="button" onClick={useMyData} className="min-h-11 text-sm font-semibold text-primary-text underline underline-offset-4">
                  Usar mis datos
                </button>
              )}
            </div>
            <div ref={fields} {...{ [FORM_ATTRIBUTE]: "" }} className={cn("grid gap-5", dockTop && "max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:gap-y-4 max-sm:*:col-span-2",
              // Que al enfocar un campo no quede debajo de la pantalla del resultado
              dockTop && "max-lg:**:[input,select,button]:scroll-mt-56")}>
              {form}
            </div>
          </Card>
          {detail ? (
            <Card {...{ [DETAIL_ATTRIBUTE]: detailTitle }} className={cn("overflow-hidden p-4 sm:p-6", dockTop && "max-lg:order-3 max-lg:mt-6")}>
              <h2 className="panel-title mb-4">{detailTitle}</h2>
              {detail}
            </Card>
          ) : null}
        </div>
        <MobileDock.Provider value={mobileDock}>
          <InputOrigin.Provider value={source}>{result}</InputOrigin.Provider>
        </MobileDock.Provider>
      </div>
    </ToastProvider>
  );
}
