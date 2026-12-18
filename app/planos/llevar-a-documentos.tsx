"use client";

// Tarjeta que lleva lo medido en el plano al papeleo: la memoria técnica y el
// certificado de instalación (/documentos) y el presupuesto (/presupuesto).
// Guarda el resumen de la unidad elegida en el navegador y abre la otra
// página, que lo lee al cargar. Con «Hacer el papeleo» se abre /documentos,
// que enseña también el presupuesto del mismo plano.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Calculator, FileText } from "lucide-react";
import { SelectField } from "@/components/calculadora/select-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { BuildingAnalysis } from "@/lib/planos/edificio";
import { exportableUnits, extractUnit, PLAN_EXTRACT_STORAGE_KEY, PLAN_IMPORT_PENDING_KEY } from "@/lib/planos/extracto";
import { UNIT_TYPE_NAMES } from "@/lib/planos/unidades";

export function PlanHandOff({ building }: { building: BuildingAnalysis }) {
  const router = useRouter();
  const units = exportableUnits(building);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (units.length === 0) return null;
  const unitKey = chosen !== null && units.some((unit) => unit.key === chosen) ? chosen : units[0].key;

  const go = (target: "/documentos?desde=plano" | "/presupuesto") => {
    setError(null);
    const extract = extractUnit(building, unitKey);
    if (!extract) return;
    try {
      window.localStorage.setItem(PLAN_EXTRACT_STORAGE_KEY, JSON.stringify(extract));
      if (target.startsWith("/documentos")) window.sessionStorage.setItem(PLAN_IMPORT_PENDING_KEY, "documentos");
    } catch {
      setError("El navegador no deja guardar datos (¿modo privado?), así que no se pueden pasar a la otra página.");
      return;
    }
    router.push(target);
  };

  return (
    <Card className="scroll-mt-24 p-4 sm:p-6" id="llevar-a-documentos">
      <h2 className="label-instrument mb-2 text-muted-foreground">Memoria, boletín y presupuesto</h2>
      <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">
        Con lo medido en este plano salen la memoria técnica de diseño (MTD), el boletín (certificado de instalación) y el presupuesto: circuitos, longitudes, secciones, superficie, grado, metros y
        mecanismos, sin teclearlos. Solo te quedará poner el titular, la dirección y lo que midas en las pruebas.
      </p>
      {units.length > 1 ? (
        <SelectField
          className="mt-4 max-w-md"
          label="Unidad"
          options={units.map((unit) => ({ value: unit.key, label: `${unit.name} · ${UNIT_TYPE_NAMES[unit.type].toLowerCase()}${unit.copies > 1 ? ` (×${unit.copies})` : ""}` }))}
          value={unitKey}
          onChange={setChosen}
          hint="El papeleo es de un suministro: elige la vivienda, el local o la oficina."
        />
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="accent" onClick={() => go("/documentos?desde=plano")}>
          <FileText aria-hidden />
          Hacer el papeleo
        </Button>
        <Button variant="outline" onClick={() => go("/presupuesto")}>
          <Calculator aria-hidden />
          Solo el presupuesto
        </Button>
      </div>
      {error ? <p className="mt-3 text-sm text-warn-text">{error}</p> : null}
    </Card>
  );
}
