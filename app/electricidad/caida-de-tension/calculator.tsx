"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel, type Recommendation } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { calculateVoltageDrop, voltageDropInputSchema, type VoltageDropInput } from "@/lib/calc/caida-tension";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import {
  INSULATION_MAX_TEMPERATURE,
  NOMINAL_VOLTAGE,
  VOLTAGE_DROP_LIMITS,
  type ConductorMaterial,
  type InstallationStretch,
  type Insulation,
  type LineType,
} from "@/lib/normativa/rebt";

type LoadKind = "power" | "current";
type PowerUnit = "W" | "kW";

const lineOptions = [
  { value: "singlePhase", label: "Monofásica", detail: `${NOMINAL_VOLTAGE.singlePhase} V` },
  { value: "threePhase", label: "Trifásica", detail: `${NOMINAL_VOLTAGE.threePhase} V` },
] as const;

const loadOptions = [
  { value: "power", label: "Por potencia" },
  { value: "current", label: "Por intensidad" },
] as const;

const materialOptions = [
  { value: "copper", label: "Cobre" },
  { value: "aluminium", label: "Aluminio" },
] as const;

const insulationOptions = [
  { value: "PVC", label: "PVC", detail: `${INSULATION_MAX_TEMPERATURE.PVC} °C` },
  { value: "XLPE", label: "XLPE / EPR", detail: `${INSULATION_MAX_TEMPERATURE.XLPE} °C` },
] as const;

// Tramos agrupados para el desplegable, con su límite a la vista.
const stretchGroups = (["Instalación interior", "Derivación individual", "Línea general de alimentación"] as const).map(
  (group) => ({
    label: group,
    options: (Object.entries(VOLTAGE_DROP_LIMITS) as Array<[InstallationStretch, (typeof VOLTAGE_DROP_LIMITS)[InstallationStretch]]>)
      .filter(([, limit]) => limit.group === group)
      // El límite va delante para que se vea aunque el texto no quepa entero en el móvil
      .map(([value, limit]) => ({ value, label: `${formatCompact(limit.percent)} % · ${limit.name}` })),
  }),
);

const sectionSuggestions = ["1,5", "2,5", "4", "6", "10", "16", "25"];
const powerFactorSuggestions = ["1", "0,9", "0,85", "0,8"];

const MUST_BE_POSITIVE = "Tiene que ser mayor que cero.";

/** Calculadora E1 · Caída de tensión. El resultado se recalcula al escribir. */
export function VoltageDropCalculator() {
  // Valores por defecto: los más habituales, para que haya resultado al abrir.
  const [lineType, setLineType] = useState<LineType>("singlePhase");
  const [loadKind, setLoadKind] = useState<LoadKind>("power");
  const [power, setPower] = useState("3000");
  const [powerUnit, setPowerUnit] = useState<PowerUnit>("W");
  const [current, setCurrent] = useState("16");
  const [powerFactor, setPowerFactor] = useState("0,9");
  const [length, setLength] = useState("25");
  const [section, setSection] = useState("2,5");
  const [material, setMaterial] = useState<ConductorMaterial>("copper");
  const [insulation, setInsulation] = useState<Insulation>("PVC");
  const [stretch, setStretch] = useState<InstallationStretch>("dwelling");

  const powerValue = parseDecimal(power);
  const currentA = parseDecimal(current);
  const cos = parseDecimal(powerFactor);
  const lengthM = parseDecimal(length);
  const sectionMm2 = parseDecimal(section);

  // Al cambiar de W a kW (o al revés) se conserva la potencia, no la cifra.
  const changePowerUnit = (unit: string) => {
    if (unit !== "W" && unit !== "kW") return;
    if (unit === powerUnit) return;
    if (powerValue !== null) setPower(formatCompact(unit === "kW" ? powerValue / 1000 : powerValue * 1000, 6).replace(/\./g, ""));
    setPowerUnit(unit);
  };

  const raw = {
    lineType,
    load:
      loadKind === "power"
        ? { kind: "power", powerW: powerValue === null ? null : powerValue * (powerUnit === "kW" ? 1000 : 1) }
        : { kind: "current", currentA, powerFactor: cos },
    lengthM,
    sectionMm2,
    material,
    insulation,
    stretch,
  };
  const parsed = voltageDropInputSchema.safeParse(raw);
  const input: VoltageDropInput | null = parsed.success ? parsed.data : null;
  const result = input ? calculateVoltageDrop(input) : null;

  let recommendation: Recommendation | undefined;
  if (result?.minimumSection) {
    const suggested = formatCompact(result.minimumSection.sectionMm2);
    recommendation = {
      text: `Con ${suggested} mm² la caída sería del ${formatNumber(result.minimumSection.dropPercent, 2)} % y cumpliría.`,
      actionLabel: `Usar ${suggested} mm²`,
      onAction: () => setSection(suggested),
    };
  } else if (result?.status === "limite") {
    recommendation = {
      text: "Cumple, pero casi sin margen: está por encima del 95 % del límite.",
    };
  }

  const notPositive = (value: number | null) => (value !== null && value <= 0 ? MUST_BE_POSITIVE : undefined);

  return (
    <CalculatorWorkspace
      form={
        <>
          <SegmentedField label="Tipo de línea" options={lineOptions} value={lineType} onChange={setLineType} />

          <SegmentedField label="Dato de la carga" options={loadOptions} value={loadKind} onChange={setLoadKind} />

          {loadKind === "power" ? (
            <NumberField
              label="Potencia"
              unit={powerUnit}
              unitOptions={["W", "kW"]}
              onUnitChange={changePowerUnit}
              value={power}
              onChange={setPower}
              help="Potencia activa que alimenta la línea. Puedes escribirla en vatios o en kilovatios."
              warning={notPositive(powerValue)}
            />
          ) : (
            <>
              <NumberField
                label="Intensidad"
                unit="A"
                value={current}
                onChange={setCurrent}
                help="Corriente que circula por la línea, en amperios."
                warning={notPositive(currentA)}
              />
              <NumberField
                label="Factor de potencia (cos φ)"
                unit=""
                value={powerFactor}
                onChange={setPowerFactor}
                help="Entre 0 y 1. Lo habitual es 1 en alumbrado y 0,9 en fuerza."
                warning={cos !== null && (cos <= 0 || cos > 1) ? "El cos φ tiene que estar entre 0 y 1." : undefined}
                suggestions={powerFactorSuggestions}
                suggestionsLabel="Valores habituales de cos φ"
              />
            </>
          )}

          <NumberField
            label="Longitud"
            unit="m"
            value={length}
            onChange={setLength}
            help="Longitud de la línea de un extremo a otro (solo ida). La fórmula ya cuenta el conductor de vuelta."
            warning={notPositive(lengthM)}
          />

          <NumberField
            label="Sección"
            unit="mm²"
            value={section}
            onChange={setSection}
            help="Sección del conductor de fase. Toca una sección habitual o escribe otra."
            warning={notPositive(sectionMm2)}
            suggestions={sectionSuggestions}
            suggestionsLabel="Secciones habituales en mm²"
          />

          <SegmentedField label="Material del conductor" options={materialOptions} value={material} onChange={setMaterial} />

          <SegmentedField label="Aislamiento" options={insulationOptions} value={insulation} onChange={setInsulation} />

          <SelectField
            label="Tramo de la instalación"
            groups={stretchGroups}
            value={stretch}
            onChange={setStretch}
            hint="El tramo decide el límite de caída de tensión que se aplica."
          />
        </>
      }
      result={
        <ResultPanel
          result={result}
          recommendation={recommendation}
          secondary={
            result
              ? [
                  { label: "Caída en voltios", value: `${formatNumber(result.dropV, 1)} V` },
                  { label: "Tensión al final de la línea", value: `${formatNumber(result.endVoltageV, 1)} V` },
                  {
                    label: `Conductividad a ${result.temperatureC} °C`,
                    value: `${formatCompact(result.conductivity)} m/(Ω·mm²)`,
                  },
                ]
              : []
          }
          emptyMessage="Revisa los datos: hay algún campo vacío o con un valor que no es válido."
        />
      }
    />
  );
}
