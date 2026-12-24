"use client";

// Costes y margen del presupuesto, solo para el instalador. Sale plegado: el
// cliente suele mirar la misma pantalla cuando firma. Las cuentas están en
// lib/presupuesto/margen.ts.

import { ChevronDown, EyeOff } from "lucide-react";
import { NumberInput } from "@/app/documentos/campos";
import { formatNumber } from "@/lib/formato";
import type { Margin } from "@/lib/presupuesto/margen";
import { unitLabel, type BudgetCosts } from "@/lib/presupuesto/presupuesto";
import { cn } from "@/lib/utils";

const euros = (value: number) => `${formatNumber(value, 2)} €`;
const percent = (value: number) => `${formatNumber(value, 1)} %`;

interface BudgetCostsCardProps {
  margin: Margin;
  costs: BudgetCosts;
  /** Cambia lo que cuesta una unidad de la partida; null vuelve al del catálogo. */
  onLineCost: (lineId: string, value: number | null) => void;
  onChange: (changes: Partial<Pick<BudgetCosts, "hours" | "hourCost" | "other">>) => void;
}

export function BudgetCostsCard({ margin, costs, onLineCost, onChange }: BudgetCostsCardProps) {
  const loses = margin.profit < 0;
  return (
    <details className="group rounded-card border border-border bg-card text-foreground" data-costs>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-3 sm:px-6 [&::-webkit-details-marker]:hidden">
        <EyeOff aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Costes y margen</span>
          <span className="block text-sm leading-snug text-muted-foreground">Solo para ti: no sale en el PDF, en la hoja de cálculo ni en lo que envías.</span>
        </span>
        <ChevronDown aria-hidden className="size-5 shrink-0 transition-transform duration-150 group-open:rotate-180" />
      </summary>

      <div className="border-t border-border px-4 pt-4 pb-5 sm:px-6">
        {margin.lines.length > 0 ? (
          <>
            <h3 className="text-lg leading-tight font-bold">Material y otras partidas</h3>
            <p className="mt-0.5 text-sm leading-snug text-muted-foreground">Lo que te cuesta cada unidad, sin IVA. Si el artículo tiene precio de compra en tu catálogo, ya sale puesto.</p>
            <ul className="mt-3 divide-y divide-border border-y border-border">
              {margin.lines.map(({ line, unitCost, from, profit }) => (
                <li key={line.id} data-cost-line={line.id} className="grid grid-cols-[minmax(0,1fr)_8.5rem] items-center gap-x-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_8.5rem_8rem]">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium break-words">{line.description || "Sin descripción"}</span>
                    <span className="block text-xs text-muted-foreground">
                      Cobras {euros(line.amount)}
                      {line.quantity === 1 ? "" : ` (${formatNumber(line.quantity, Number.isInteger(line.quantity) ? 0 : 2)} ${unitLabel(line.unit)} a ${euros(line.price)})`}
                    </span>
                  </span>
                  <NumberInput
                    hideLabel
                    label={`Lo que te cuesta cada unidad de ${line.description || "la partida"}`}
                    unit={`€/${unitLabel(line.unit)}`}
                    placeholder="Coste"
                    value={unitCost}
                    onChange={(value) => onLineCost(line.id, value === null ? null : Math.max(0, value))}
                  />
                  <span className="col-span-2 mt-1 text-right font-mono text-sm sm:col-span-1 sm:mt-0">
                    {profit === null ? <span className="font-sans text-muted-foreground">Sin coste</span> : <span className={cn(profit < 0 && "text-bad-text")}>{`${profit < 0 ? "" : "+"}${euros(profit)}`}</span>}
                    {from === "catalogo" ? <span className="block font-sans text-xs text-muted-foreground">De tu catálogo</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        <h3 className={cn("text-lg leading-tight font-bold", margin.lines.length > 0 && "mt-5")}>Mano de obra y gastos</h3>
        <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3 sm:grid-cols-3">
          <NumberInput label="Horas de trabajo" unit="h" value={costs.hours} onChange={(value) => onChange({ hours: value === null ? null : Math.max(0, value) })} hint="Sumadas las de todos." />
          <NumberInput
            label="Te cuesta cada hora"
            unit="€/h"
            value={costs.hourCost}
            onChange={(value) => onChange({ hourCost: value === null ? null : Math.max(0, value) })}
            hint="Sueldo, cuota y seguros. Se recuerda."
          />
          <NumberInput
            className="col-span-2 sm:col-span-1"
            label="Otros gastos"
            unit="€"
            value={costs.other}
            onChange={(value) => onChange({ other: value === null ? null : Math.max(0, value) })}
            hint="Desplazamiento, tasas, alquileres."
          />
        </div>

        {margin.hasCosts ? (
          <div className="mt-5 rounded-control bg-muted p-4" data-margin>
            <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[0.9375rem]">
              <dt className="text-muted-foreground">Cobras, sin IVA</dt>
              <dd className="text-right font-mono">{euros(margin.sale)}</dd>
              <dt className="text-muted-foreground">Material y otras partidas</dt>
              <dd className="text-right font-mono">−{euros(margin.materialCost)}</dd>
              <dt className="text-muted-foreground">Mano de obra</dt>
              <dd className="text-right font-mono">−{euros(margin.labourCost ?? 0)}</dd>
              <dt className="text-muted-foreground">Otros gastos</dt>
              <dd className="text-right font-mono">−{euros(margin.other)}</dd>
              <dt className="border-t border-border pt-1.5 font-semibold">{loses ? "Pierdes" : "Te queda"}</dt>
              <dd className={cn("border-t border-border pt-1.5 text-right font-mono text-lg font-semibold", loses && "text-bad-text")}>{euros(Math.abs(margin.profit))}</dd>
            </dl>
            {margin.marginOnSale !== null ? (
              <p className="mt-2 text-sm leading-snug">
                {loses ? "Lo que cobras no cubre lo que te cuesta." : `El ${percent(margin.marginOnSale)} de lo que cobras${margin.marginOnCost !== null ? `, o un ${percent(margin.marginOnCost)} sobre lo que te cuesta` : ""}.`}
              </p>
            ) : null}
            {margin.withoutCost.count > 0 || margin.labourMissing ? (
              <p className="mt-2 text-sm leading-snug font-medium text-warn-text">
                {[
                  margin.withoutCost.count > 0 ? `${margin.withoutCost.count === 1 ? "Falta el coste de 1 partida" : `Faltan los costes de ${margin.withoutCost.count} partidas`} (cobras ${euros(margin.withoutCost.sale)} por ${margin.withoutCost.count === 1 ? "ella" : "ellas"}).` : "",
                  margin.labourMissing ? `Falta la mano de obra: horas y lo que te cuesta cada una (cobras ${euros(margin.labourSale)}).` : "",
                  "Lo que te queda de verdad será menos.",
                ]
                  .filter(Boolean)
                  .join(" ")}
              </p>
            ) : null}
            <p className="mt-2 text-xs leading-snug text-muted-foreground">Antes de impuestos y de tus gastos generales (local, vehículo, asesor) que no hayas puesto aquí.</p>
          </div>
        ) : (
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">Escribe algún coste y verás lo que te queda y el margen.</p>
        )}
      </div>
    </details>
  );
}
