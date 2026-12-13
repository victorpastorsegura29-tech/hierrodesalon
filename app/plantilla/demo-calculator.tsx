"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { formatNumber, parseDecimal } from "@/lib/formato";
import { NOMINAL_VOLTAGE } from "@/lib/normativa/rebt";
import { calculateDemoPower, type LineType } from "./demo-calc";

const lineOptions = [
  { value: "singlePhase", label: "Monofásica", detail: `${NOMINAL_VOLTAGE.singlePhase} V` },
  { value: "threePhase", label: "Trifásica", detail: `${NOMINAL_VOLTAGE.threePhase} V` },
] as const;

/** Calculadora de muestra: enseña cómo se monta una calculadora con la plantilla. */
export function DemoCalculator() {
  // Valores por defecto habituales, para que haya resultado nada más abrir.
  const [lineType, setLineType] = useState<LineType>("singlePhase");
  const [current, setCurrent] = useState("16");
  const [powerFactor, setPowerFactor] = useState("0,9");
  const [available, setAvailable] = useState("5,75");

  const currentA = parseDecimal(current);
  const cos = parseDecimal(powerFactor);
  const availableKw = parseDecimal(available);

  // El resultado se recalcula al escribir, sin botón "Calcular".
  const result =
    currentA !== null && cos !== null && availableKw !== null
      ? calculateDemoPower({ lineType, currentA, powerFactor: cos, availablePowerKw: availableKw })
      : null;

  const cosOutOfRange = cos !== null && (cos <= 0 || cos > 1);

  return (
    <CalculatorWorkspace
      form={
        <>
          <SegmentedField label="Tipo de línea" options={lineOptions} value={lineType} onChange={setLineType} />
          <NumberField
            label="Intensidad"
            unit="A"
            value={current}
            onChange={setCurrent}
            help="Corriente que consume el receptor o el circuito, en amperios."
            warning={currentA !== null && currentA <= 0 ? "La intensidad tiene que ser mayor que cero." : undefined}
          />
          <NumberField
            label="Factor de potencia (cos φ)"
            unit=""
            value={powerFactor}
            onChange={setPowerFactor}
            help="Entre 0 y 1. Lo habitual es 1 en alumbrado y 0,9 en fuerza."
            warning={cosOutOfRange ? "El cos φ tiene que estar entre 0 y 1." : undefined}
          />
          <NumberField
            label="Potencia disponible"
            unit="kW"
            value={available}
            onChange={setAvailable}
            help="Potencia máxima con la que se compara el resultado (por ejemplo, la contratada)."
            warning={availableKw !== null && availableKw <= 0 ? "La potencia tiene que ser mayor que cero." : undefined}
          />
        </>
      }
      result={
        <ResultPanel
          result={result}
          secondary={
            result
              ? [
                  { label: "Potencia en vatios", value: `${formatNumber(result.value * 1000, 0)} W` },
                  { label: "Tensión de cálculo", value: `${NOMINAL_VOLTAGE[lineType]} V` },
                ]
              : []
          }
          emptyMessage="Revisa los datos: hay algún campo vacío o fuera de rango."
        />
      }
    />
  );
}
