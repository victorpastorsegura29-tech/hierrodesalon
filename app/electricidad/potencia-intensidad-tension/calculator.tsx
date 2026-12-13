"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel, type SecondaryValue } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { POWER_UNITS, usePowerField } from "@/components/calculadora/use-power-field";
import { calculatePower, powerInputSchema, type PowerUnknown } from "@/lib/calc/potencia";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { NOMINAL_VOLTAGE, type LineType } from "@/lib/normativa/rebt";

const unknownOptions = [
  { value: "power", label: "Potencia", detail: "W" },
  { value: "current", label: "Intensidad", detail: "A" },
  { value: "voltage", label: "Tensión", detail: "V" },
] as const;

const lineOptions = [
  { value: "singlePhase", label: "Monofásica" },
  { value: "threePhase", label: "Trifásica" },
] as const;

const powerFactorSuggestions = ["1", "0,9", "0,85", "0,8"];
const voltageSuggestions = [String(NOMINAL_VOLTAGE.singlePhase), String(NOMINAL_VOLTAGE.threePhase)];

const MUST_BE_POSITIVE = "Tiene que ser mayor que cero.";

/** Calculadora E3 · Potencia, intensidad y tensión. El resultado se recalcula al escribir. */
export function PowerCalculator() {
  const [solveFor, setSolveFor] = useState<PowerUnknown>("current");
  const [lineType, setLineType] = useState<LineType>("singlePhase");
  const [voltage, setVoltage] = useState(String(NOMINAL_VOLTAGE.singlePhase));
  const [current, setCurrent] = useState("16");
  const power = usePowerField("3000");
  const [powerFactor, setPowerFactor] = useState("0,9");

  const voltageV = parseDecimal(voltage);
  const currentA = parseDecimal(current);
  const cos = parseDecimal(powerFactor);

  // Al cambiar el tipo de línea, la tensión pasa a la nominal de la nueva
  // línea solo si el usuario no había escrito otra distinta.
  const changeLineType = (next: LineType) => {
    if (voltage.trim() === String(NOMINAL_VOLTAGE[lineType])) setVoltage(String(NOMINAL_VOLTAGE[next]));
    setLineType(next);
  };

  const parsed = powerInputSchema.safeParse({
    solveFor,
    lineType,
    voltageV,
    currentA,
    powerW: power.watts,
    powerFactor: cos,
  });
  const result = parsed.success ? calculatePower(parsed.data) : null;

  const secondary: SecondaryValue[] = [];
  if (result) {
    if (result.solveFor === "power") {
      secondary.push({ label: "En kilovatios", value: `${formatCompact(result.powerW / 1000, 3)} kW` });
    } else {
      secondary.push({ label: "Potencia activa (P)", value: `${formatCompact(result.powerW, 1)} W` });
    }
    if (result.solveFor !== "current") {
      secondary.push({ label: "Intensidad (I)", value: `${formatCompact(result.currentA, 2)} A` });
    }
    if (result.solveFor !== "voltage") {
      secondary.push({ label: "Tensión (U)", value: `${formatCompact(result.voltageV, 1)} V` });
    }
    secondary.push(
      { label: "Potencia aparente (S)", value: `${formatNumber(result.apparentVA, 1)} VA` },
      { label: "Potencia reactiva (Q)", value: `${formatNumber(result.reactiveVar, 1)} var` },
    );
  }

  const notPositive = (value: number | null) => (value !== null && value <= 0 ? MUST_BE_POSITIVE : undefined);

  return (
    <CalculatorWorkspace
      form={
        <>
          <SegmentedField label="Qué quieres calcular" options={unknownOptions} value={solveFor} onChange={setSolveFor} />

          <SegmentedField label="Tipo de línea" options={lineOptions} value={lineType} onChange={changeLineType} />

          {solveFor !== "power" ? (
            <NumberField
              label="Potencia"
              unit={power.unit}
              unitOptions={POWER_UNITS}
              onUnitChange={power.changeUnit}
              value={power.text}
              onChange={power.setText}
              help="Potencia activa del receptor. Puedes escribirla en vatios o en kilovatios."
              warning={notPositive(power.value)}
            />
          ) : null}

          {solveFor !== "current" ? (
            <NumberField
              label="Intensidad"
              unit="A"
              value={current}
              onChange={setCurrent}
              help="Corriente que circula por cada conductor de fase, en amperios."
              warning={notPositive(currentA)}
            />
          ) : null}

          {solveFor !== "voltage" ? (
            <NumberField
              label="Tensión"
              unit="V"
              value={voltage}
              onChange={setVoltage}
              help="En monofásica, la tensión entre fase y neutro. En trifásica, la tensión entre fases."
              warning={notPositive(voltageV)}
              suggestions={voltageSuggestions}
              suggestionsLabel="Tensiones nominales en voltios"
            />
          ) : null}

          <NumberField
            label="Factor de potencia (cos φ)"
            unit=""
            value={powerFactor}
            onChange={setPowerFactor}
            help="Entre 0 y 1. Es 1 en cargas resistivas (calefacción, termo) y suele estar entre 0,8 y 0,9 en motores."
            warning={cos !== null && (cos <= 0 || cos > 1) ? "El cos φ tiene que estar entre 0 y 1." : undefined}
            suggestions={powerFactorSuggestions}
            suggestionsLabel="Valores habituales de cos φ"
          />
        </>
      }
      result={
        <ResultPanel
          result={result}
          secondary={secondary}
          emptyMessage="Revisa los datos: hay algún campo vacío o con un valor que no es válido."
        />
      }
    />
  );
}
