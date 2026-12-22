"use client";

// Condiciones del presupuesto (forma de pago, plazo, garantía): se escriben
// una vez, se guardan como propias y salen solas en cada presupuesto nuevo.

import { AreaInput } from "@/app/documentos/campos";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EXAMPLE_CONDITIONS, MAX_CONDITIONS } from "@/lib/presupuesto/presupuesto";

interface BudgetConditionsProps {
  value: string;
  /** Las que salen solas en los presupuestos nuevos; null si nunca se han guardado. */
  usual: string | null;
  onChange: (value: string) => void;
  onKeep: (value: string) => void;
}

export function BudgetConditions({ value, usual, onChange, onKeep }: BudgetConditionsProps) {
  const text = value.trim();
  const mine = usual?.trim() ?? "";
  const same = text === mine;
  return (
    <Card className="p-4 sm:p-6">
      <h2 className="label-instrument text-muted-foreground">Condiciones</h2>
      <AreaInput
        className="mt-3"
        label="Forma de pago, plazo, garantía…"
        rows={text === "" ? 3 : 6}
        value={value}
        onChange={(next) => onChange(next.slice(0, MAX_CONDITIONS))}
        placeholder="Una condición por línea"
        hint={
          text === ""
            ? "Sin condiciones, el PDF pone la validez y que no incluye ayudas de albañilería ni lo que no figure en el presupuesto."
            : "Salen en el PDF debajo del total, junto con la validez de la oferta."
        }
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {text === "" && mine !== "" ? (
          <>
            <Button variant="outline" size="compact" onClick={() => onChange(usual ?? "")}>
              Poner mis condiciones
            </Button>
            <Button variant="ghost" size="compact" onClick={() => onKeep("")}>
              Olvidar mis condiciones
            </Button>
          </>
        ) : null}
        {text === "" && mine === "" ? (
          <Button variant="outline" size="compact" onClick={() => onChange(EXAMPLE_CONDITIONS)}>
            Poner un ejemplo
          </Button>
        ) : null}
        {text !== "" && !same ? (
          <Button variant="outline" size="compact" onClick={() => onKeep(text)}>
            Usar siempre estas condiciones
          </Button>
        ) : null}
        {text !== "" && same ? <p className="text-sm text-muted-foreground">Son las tuyas: salen solas en cada presupuesto nuevo.</p> : null}
        {text !== "" && text === EXAMPLE_CONDITIONS && !same ? <p className="text-sm text-warn-text">Es un ejemplo: cámbialo a tu forma de trabajar antes de enviarlo.</p> : null}
      </div>
    </Card>
  );
}
