"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { FromQuery } from "@/components/calculadora/from-query";
import { PrefillNotice } from "@/components/calculadora/prefill-notice";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel, type Recommendation } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { POWER_UNITS, usePowerField } from "@/components/calculadora/use-power-field";
import {
  calculateMaxLength,
  calculateMaxPower,
  calculateVoltageDrop,
  maxLengthInputSchema,
  maxPowerInputSchema,
  voltageDropInputSchema,
  type MaxLengthResult,
  type MaxPowerResult,
  type VoltageDropResult,
} from "@/lib/calc/caida-tension";
import type { SecondaryValue } from "@/components/calculadora/result-panel";
import { lineFromQuery, lineToQuery, toFieldText, type LinePrefill } from "@/lib/enlaces/encadenar";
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
/** Qué se quiere saber: la caída, o al revés, hasta dónde llega la línea. */
export type DropQuestion = "drop" | "length" | "power";

const questionOptions = [
  { value: "drop", label: "Caída" },
  { value: "length", label: "Metros máx." },
  { value: "power", label: "Potencia máx." },
] as const;

/** Pregunta que llega por la dirección: ?q=longitud o ?q=potencia. */
function questionFromParams(params: URLSearchParams): DropQuestion {
  const q = params.get("q");
  return q === "longitud" ? "length" : q === "potencia" ? "power" : "drop";
}

const lineOptions = [
  {
    value: "singlePhase",
    label: "Monofásica",
    detail: `${NOMINAL_VOLTAGE.singlePhase} V`,
  },
  {
    value: "threePhase",
    label: "Trifásica",
    detail: `${NOMINAL_VOLTAGE.threePhase} V`,
  },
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
  {
    value: "PVC",
    label: "PVC",
    detail: `${INSULATION_MAX_TEMPERATURE.PVC} °C`,
  },
  {
    value: "XLPE",
    label: "XLPE / EPR",
    detail: `${INSULATION_MAX_TEMPERATURE.XLPE} °C`,
  },
] as const;

// Tramos agrupados para el desplegable, con su límite a la vista.
const stretchGroups = (["Instalación interior", "Derivación individual", "Línea general de alimentación"] as const).map(
  (group) => ({
    label: group,
    options: (
      Object.entries(VOLTAGE_DROP_LIMITS) as Array<
        [InstallationStretch, (typeof VOLTAGE_DROP_LIMITS)[InstallationStretch]]
      >
    )
      .filter(([, limit]) => limit.group === group)
      // El límite va delante para que se vea aunque el texto no quepa entero en el móvil
      .map(([value, limit]) => ({
        value,
        label: `${formatCompact(limit.percent)} % · ${limit.name}`,
      })),
  }),
);

const sectionSuggestions = ["1,5", "2,5", "4", "6", "10", "16", "25"];
const powerFactorSuggestions = ["1", "0,9", "0,85", "0,8"];

const MUST_BE_POSITIVE = "Tiene que ser mayor que cero.";

/**
 * Calculadora E1 con los datos que traiga la dirección (desde los circuitos
 * de la vivienda o la previsión de cargas).
 */
export function VoltageDropTool() {
  return (
    <FromQuery fallback={<VoltageDropCalculator />}>
      {(params) => <VoltageDropCalculator prefill={lineFromQuery(params)} question={questionFromParams(params)} />}
    </FromQuery>
  );
}

/** Calculadora E1 · Caída de tensión. El resultado se recalcula al escribir. */
export function VoltageDropCalculator({
  prefill = null,
  question: initialQuestion = "drop",
}: {
  prefill?: LinePrefill | null;
  question?: DropQuestion;
}) {
  const [question, setQuestion] = useState<DropQuestion>(initialQuestion);
  // Valores por defecto: los más habituales, para que haya resultado al abrir.
  // Si vienen de otra calculadora, la longitud queda vacía: solo la sabe quien está en la obra.
  const [lineType, setLineType] = useState<LineType>(prefill?.lineType ?? "singlePhase");
  const [loadKind, setLoadKind] = useState<LoadKind>("power");
  const power = usePowerField(prefill?.powerW !== undefined ? toFieldText(prefill.powerW) : "3000");
  const [current, setCurrent] = useState("16");
  const [powerFactor, setPowerFactor] = useState("0,9");
  const [length, setLength] = useState(
    prefill?.lengthM !== undefined ? toFieldText(prefill.lengthM) : prefill ? "" : "25",
  );
  const [section, setSection] = useState(prefill?.sectionMm2 !== undefined ? toFieldText(prefill.sectionMm2) : "2,5");
  const [material, setMaterial] = useState<ConductorMaterial>("copper");
  const [insulation, setInsulation] = useState<Insulation>("PVC");
  const [stretch, setStretch] = useState<InstallationStretch>(prefill?.stretch ?? "dwelling");

  const currentA = parseDecimal(current);
  const cos = parseDecimal(powerFactor);
  const lengthM = parseDecimal(length);
  const sectionMm2 = parseDecimal(section);

  const raw = {
    lineType,
    load:
      loadKind === "power" ? { kind: "power", powerW: power.watts } : { kind: "current", currentA, powerFactor: cos },
    lengthM,
    sectionMm2,
    material,
    insulation,
    stretch,
  };
  // Cada pregunta valida solo los datos que usa.
  let result: VoltageDropResult | MaxLengthResult | MaxPowerResult | null = null;
  let dropResult: VoltageDropResult | null = null;
  let secondary: SecondaryValue[] = [];
  if (question === "drop") {
    const parsed = voltageDropInputSchema.safeParse(raw);
    dropResult = parsed.success ? calculateVoltageDrop(parsed.data) : null;
    result = dropResult;
    if (dropResult) {
      secondary = [
        {
          label: "Caída en voltios",
          value: `${formatNumber(dropResult.dropV, 1)} V`,
        },
        {
          label: "Tensión al final de la línea",
          value: `${formatNumber(dropResult.endVoltageV, 1)} V`,
        },
        {
          label: `Conductividad a ${dropResult.temperatureC} °C`,
          value: `${formatCompact(dropResult.conductivity)} m/(Ω·mm²)`,
        },
      ];
    }
  } else if (question === "length") {
    const parsed = maxLengthInputSchema.safeParse(raw);
    const lengthResult = parsed.success ? calculateMaxLength(parsed.data) : null;
    result = lengthResult;
    if (lengthResult) {
      secondary = [
        {
          label: `Caída máxima (${formatCompact(lengthResult.limitPercent)} %)`,
          value: `${formatNumber(lengthResult.maxDropV, 2)} V`,
        },
        {
          label: `Conductividad a ${lengthResult.temperatureC} °C`,
          value: `${formatCompact(lengthResult.conductivity)} m/(Ω·mm²)`,
        },
      ];
    }
  } else {
    const parsed = maxPowerInputSchema.safeParse({ ...raw, powerFactor: cos });
    const powerResult = parsed.success ? calculateMaxPower(parsed.data) : null;
    result = powerResult;
    if (powerResult) {
      secondary = [
        {
          label: "En kilovatios",
          value: `${formatNumber(powerResult.maxPowerW / 1000, 2)} kW`,
        },
        {
          label: `Intensidad (cos φ ${formatCompact(cos ?? 1)})`,
          value: `${formatNumber(powerResult.maxCurrentA, 1)} A`,
        },
        {
          label: `Caída máxima (${formatCompact(powerResult.limitPercent)} %)`,
          value: `${formatNumber(powerResult.maxDropV, 2)} V`,
        },
      ];
    }
  }

  // Para volver a abrir el cálculo desde «Guardados» con los mismos datos
  const reopenQuery = [
    lineToQuery({
      lineType,
      powerW: loadKind === "power" && question !== "power" ? (power.watts ?? undefined) : undefined,
      lengthM: question !== "length" ? (lengthM ?? undefined) : undefined,
      sectionMm2: sectionMm2 ?? undefined,
      stretch,
      origin: "Cálculo guardado",
    }),
    question === "length" ? "q=longitud" : question === "power" ? "q=potencia" : "",
  ]
    .filter(Boolean)
    .join("&");

  let recommendation: Recommendation | undefined;
  if (dropResult?.minimumSection) {
    const suggested = formatCompact(dropResult.minimumSection.sectionMm2);
    recommendation = {
      text: `Con ${suggested} mm² la caída sería del ${formatNumber(dropResult.minimumSection.dropPercent, 2)} % y cumpliría.`,
      actionLabel: `Usar ${suggested} mm²`,
      onAction: () => setSection(suggested),
    };
  } else if (dropResult?.status === "limite") {
    recommendation = {
      text: "Cumple, pero casi sin margen: está por encima del 95 % del límite.",
    };
  }

  const notPositive = (value: number | null) => (value !== null && value <= 0 ? MUST_BE_POSITIVE : undefined);

  return (
    <CalculatorWorkspace
      notice={
        prefill ? (
          <PrefillNotice prefill={prefill} missingLength={question !== "length" && length.trim() === ""} />
        ) : undefined
      }
      form={
        <>
          <SegmentedField
            label="¿Qué quieres saber?"
            options={questionOptions}
            value={question}
            onChange={setQuestion}
          />

          <SegmentedField label="Tipo de línea" options={lineOptions} value={lineType} onChange={setLineType} />

          {question === "power" ? (
            <NumberField
              label="Factor de potencia (cos φ)"
              unit=""
              value={powerFactor}
              onChange={setPowerFactor}
              help="Solo para dar también la intensidad máxima. Lo habitual es 1 en alumbrado y 0,9 en fuerza."
              warning={cos !== null && (cos <= 0 || cos > 1) ? "El cos φ tiene que estar entre 0 y 1." : undefined}
              suggestions={powerFactorSuggestions}
              suggestionsLabel="Valores habituales de cos φ"
            />
          ) : (
            <SegmentedField label="Dato de la carga" options={loadOptions} value={loadKind} onChange={setLoadKind} />
          )}

          {question === "power" ? null : loadKind === "power" ? (
            <NumberField
              label="Potencia"
              unit={power.unit}
              unitOptions={POWER_UNITS}
              onUnitChange={power.changeUnit}
              value={power.text}
              onChange={power.setText}
              help="Potencia activa que alimenta la línea. Puedes escribirla en vatios o en kilovatios."
              warning={notPositive(power.value)}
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

          {question === "length" ? null : (
            <NumberField
              label="Longitud"
              unit="m"
              value={length}
              onChange={setLength}
              help="Longitud de la línea de un extremo a otro (solo ida). La fórmula ya cuenta el conductor de vuelta."
              warning={notPositive(lengthM)}
            />
          )}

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

          <SegmentedField
            label="Material del conductor"
            options={materialOptions}
            value={material}
            onChange={setMaterial}
          />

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
          secondary={secondary}
          reopenQuery={reopenQuery}
          emptyMessage="Revisa los datos: hay algún campo vacío o con un valor que no es válido."
        />
      }
    />
  );
}
