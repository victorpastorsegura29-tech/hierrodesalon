"use client";

// Tarjeta que lleva lo medido en el plano al papeleo: la memoria técnica y el
// certificado de instalación (/documentos) y el presupuesto (/presupuesto).
// Guarda el resumen de la unidad elegida en el navegador y abre la otra
// página, que lo lee al cargar. Con «Hacer el papeleo» se abre /documentos,
// que enseña también el presupuesto del mismo plano. Con «Montar el cuadro» se
// abre /cuadro con los circuitos del plano para cablear el cuadro.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Calculator, FileText, LayoutGrid } from "lucide-react";
import { SelectField } from "@/components/calculadora/select-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { PlanDrawing } from "@/lib/planos/dibujo/modelo";
import type { BuildingAnalysis } from "@/lib/planos/edificio";
import { exportableUnits, extractUnit, planPanelProblem, PLAN_EXTRACT_STORAGE_KEY, PLAN_IMPORT_PENDING_KEY } from "@/lib/planos/extracto";
import { PLAN_SKETCHES_STORAGE_KEY, writeUnitSketches } from "@/lib/planos/lamina/boceto";
import { UNIT_TYPE_NAMES } from "@/lib/planos/unidades";

/** Deja el dibujo de la unidad para el croquis de la memoria. Si no se puede, el papeleo sale igual, sin dibujo. */
async function keepSketches(building: BuildingAnalysis, unitKey: string, drawing: PlanDrawing | null, createdAt: string): Promise<void> {
  try {
    const { sketchesOfUnit } = await import("@/lib/planos/lamina/de-medicion");
    window.localStorage.setItem(PLAN_SKETCHES_STORAGE_KEY, writeUnitSketches(createdAt, sketchesOfUnit(building, unitKey, drawing)));
  } catch {
    // Sin sitio o sin cobertura: /documentos no encuentra dibujo de este plano y deja el croquis como siempre.
  }
}

export function PlanHandOff({ building, drawing }: { building: BuildingAnalysis; drawing: PlanDrawing | null }) {
  const router = useRouter();
  const units = exportableUnits(building);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (units.length === 0) return null;
  const unitKey = chosen !== null && units.some((unit) => unit.key === chosen) ? chosen : units[0].key;

  const go = async (target: "/documentos?desde=plano" | "/presupuesto" | "/cuadro?desde=plano") => {
    setError(null);
    const extract = extractUnit(building, unitKey);
    if (!extract) return;
    const blocked = target.startsWith("/cuadro") ? planPanelProblem(extract) : null;
    if (blocked) {
      setError(blocked);
      return;
    }
    try {
      window.localStorage.setItem(PLAN_EXTRACT_STORAGE_KEY, JSON.stringify(extract));
      // Aviso para la página de destino: al navegar dentro de la web aún no ve «?desde=plano» al pintarse
      if (target !== "/presupuesto") window.sessionStorage.setItem(PLAN_IMPORT_PENDING_KEY, target.startsWith("/documentos") ? "documentos" : "cuadro");
    } catch {
      setError("El navegador no deja guardar datos (¿modo privado?), así que no se pueden pasar a la otra página.");
      return;
    }
    await keepSketches(building, unitKey, drawing, extract.createdAt);
    router.push(target);
  };

  return (
    <Card className="scroll-mt-24 p-4 sm:p-6" id="llevar-a-documentos">
      <h2 className="panel-title mb-2">Memoria, boletín, presupuesto y cuadro</h2>
      <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">
        Con lo medido en este plano salen la memoria técnica de diseño (MTD) con su croquis del trazado, el boletín (certificado de instalación) y el presupuesto: circuitos, longitudes, secciones,
        superficie, grado, metros y mecanismos, sin teclearlos. Solo te quedará poner el titular, la dirección y lo que midas en las pruebas. Con «Montar el cuadro» salen el IGA, los diferenciales y los
        magnetotérmicos de esos circuitos para cablearlos.
      </p>
      {units.length > 1 ? (
        <SelectField
          className="mt-4 max-w-md"
          label="Unidad"
          options={units.map((unit) => ({ value: unit.key, label: `${unit.name} · ${UNIT_TYPE_NAMES[unit.type].toLowerCase()}${unit.copies > 1 ? ` (×${unit.copies})` : ""}` }))}
          value={unitKey}
          onChange={(key) => {
            setChosen(key);
            setError(null);
          }}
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
        <Button variant="outline" onClick={() => go("/cuadro?desde=plano")}>
          <LayoutGrid aria-hidden />
          Montar el cuadro
        </Button>
      </div>
      {error ? <p className="mt-3 text-sm text-warn-text">{error}</p> : null}
    </Card>
  );
}
