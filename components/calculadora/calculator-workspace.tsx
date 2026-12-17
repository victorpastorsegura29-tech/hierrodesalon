import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { DETAIL_ATTRIBUTE, FORM_ATTRIBUTE, WORKSPACE_ATTRIBUTE } from "./report-collect";
import { ToastProvider } from "./toast";

interface CalculatorWorkspaceProps {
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
export function CalculatorWorkspace({ form, result, notice, detail, detailTitle = "Detalle" }: CalculatorWorkspaceProps) {
  return (
    <ToastProvider>
      <div {...{ [WORKSPACE_ATTRIBUTE]: "" }} className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] lg:gap-8">
        <div className="grid min-w-0 gap-6">
          {notice}
          <Card className="p-4 sm:p-6">
            <h2 className="label-instrument mb-4 text-muted-foreground">Datos</h2>
            <div {...{ [FORM_ATTRIBUTE]: "" }} className="grid gap-5">
              {form}
            </div>
          </Card>
          {detail ? (
            <Card {...{ [DETAIL_ATTRIBUTE]: detailTitle }} className="overflow-hidden p-4 sm:p-6">
              <h2 className="label-instrument mb-4 text-muted-foreground">{detailTitle}</h2>
              {detail}
            </Card>
          ) : null}
        </div>
        {result}
      </div>
    </ToastProvider>
  );
}
