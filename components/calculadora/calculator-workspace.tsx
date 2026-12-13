import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { ToastProvider } from "./toast";

interface CalculatorWorkspaceProps {
  /** Campos de datos de la calculadora. */
  form: ReactNode;
  /** Normalmente un <ResultPanel />. */
  result: ReactNode;
}

/**
 * Bloque de cálculo común a todas las calculadoras.
 * Escritorio: datos a la izquierda y resultado fijo a la derecha.
 * Móvil: datos arriba y barra de resultado pegada abajo.
 */
export function CalculatorWorkspace({ form, result }: CalculatorWorkspaceProps) {
  return (
    <ToastProvider>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] lg:gap-8">
        <Card className="p-4 sm:p-6">
          <h2 className="label-instrument mb-4 text-muted-foreground">Datos</h2>
          <div className="grid gap-5">{form}</div>
        </Card>
        {result}
      </div>
    </ToastProvider>
  );
}
