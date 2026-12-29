"use client";

// El plano ya medido, en papel o para CAD: con el trazado de cada circuito en
// su color. Vale para los dibujados aquí y para cualquier DXF o PDF.

import { useState } from "react";
import { DraftingCompass, FileText } from "lucide-react";
import { SelectField } from "@/components/calculadora/select-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { PlanDrawing } from "@/lib/planos/dibujo/modelo";
import type { BuildingAnalysis } from "@/lib/planos/edificio";
import { exportableUnits } from "@/lib/planos/extracto";
import { measuredDxfFile } from "@/lib/planos/lamina/a-dxf";
import { dimensionsOf } from "@/lib/planos/lamina/cotas";
import { sketchesOfUnit } from "@/lib/planos/lamina/de-medicion";
import { floorTitleText } from "@/lib/planos/plantas";
import { downloadText } from "./descargar";
import { planFileName } from "./dibujar/archivos";
import { PlanSheetDialog, type PrintablePlan } from "./dibujar/lamina";

const ALL = "todas";

export function PlanSheetsCard({ building, drawing, id, name }: { building: BuildingAnalysis; drawing: PlanDrawing | null; id: string; name: string }) {
  const units = exportableUnits(building);
  const [chosen, setChosen] = useState<string | null>(null);
  const [printing, setPrinting] = useState<PrintablePlan | null>(null);
  if (units.length === 0) return null;
  const unitKey = chosen !== null && (chosen === ALL || units.some((unit) => unit.key === chosen)) ? chosen : units[0].key;

  const print = () => {
    const sketches = (unitKey === ALL ? units : units.filter((unit) => unit.key === unitKey)).flatMap((unit) => sketchesOfUnit(building, unit.key, drawing));
    if (sketches.length === 0) return;
    const unit = units.find((item) => item.key === unitKey);
    setPrinting({
      id,
      name: units.length > 1 && unit ? `${name} ${unit.name}` : name,
      sources: sketches.map((sketch) => (drawing ? { sketch, dimensions: (ptPerMeter) => dimensionsOf(drawing, ptPerMeter) } : { sketch })),
      // Las cotas solo se conocen en los planos dibujados aquí.
      kinds: drawing ? ["distribucion", "instalacion"] : ["instalacion"],
    });
  };

  return (
    <Card className="scroll-mt-24 p-4 sm:p-6" id="plano-en-papel">
      <h2 className="label-instrument mb-2 text-muted-foreground">Plano en PDF y DXF</h2>
      <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">
        El plano con el trazado de cada circuito en su color, para la obra o para el cliente: en PDF, a escala y con leyenda y cajetín, o en DXF, con cada circuito en su capa.
      </p>
      {units.length > 1 ? (
        <SelectField
          className="mt-4 max-w-md"
          label="Plano de"
          options={[...units.map((unit) => ({ value: unit.key, label: unit.name })), { value: ALL, label: `Todas (${units.length})` }]}
          value={unitKey}
          onChange={setChosen}
        />
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="outline" onClick={print}>
          <FileText aria-hidden />
          Plano en PDF
        </Button>
        <Button
          variant="outline"
          onClick={() =>
            downloadText(
              planFileName(name, "dxf", "circuitos"),
              measuredDxfFile(
                building.floors.map((floor) => ({
                  analysis: floor.analysis,
                  name: building.floors.length > 1 || floor.repeat > 1 ? floorTitleText(floor.name, floor.rank, floor.repeat) : undefined,
                })),
                drawing,
              ),
              "application/dxf",
            )
          }
        >
          <DraftingCompass aria-hidden />
          DXF con los circuitos
        </Button>
      </div>
      {printing ? <PlanSheetDialog plan={printing} onClose={() => setPrinting(null)} /> : null}
    </Card>
  );
}
