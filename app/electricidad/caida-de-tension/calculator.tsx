"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { VoltageLine, type VoltageLineData } from "@/components/esquemas/voltage-line";
import { BreakerField, chosenBreaker, circuitBreakerAdvice } from "@/components/calculadora/breaker-field";
import { CircuitField } from "@/components/calculadora/circuit-field";
import { FromQuery } from "@/components/calculadora/from-query";
import { PrefillNotice } from "@/components/calculadora/prefill-notice";
import { NumberField } from "@/components/calculadora/number-field";
import { LoadRuleNotice, PowerFactorField, usePowerFactorField } from "@/components/calculadora/power-factor-field";
import { ResultPanel, type Recommendation } from "@/components/calculadora/result-panel";
import { ToMemoriaButton, TO_MEMORIA_HINT, toMemoriaLabel } from "@/components/documentos/llevar-a-memoria";
import { targetForStretch, voltageDropHandoff } from "@/lib/documentos/traer";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { useDwellingCircuit } from "@/components/calculadora/use-dwelling-circuit";
import { POWER_UNITS, usePowerField } from "@/components/calculadora/use-power-field";
import {
  breakerForCurrent,
  calculateLineDrop,
  calculateMaxLength,
  calculateMaxPower,
  loadCurrent,
  maxLengthInputSchema,
  maxPowerInputSchema,
  needsPowerFactorForDrop,
  voltageDropInputSchema,
  type LineDropResult,
  type MaxLengthResult,
  type MaxPowerResult,
  type VoltageDropInput,
} from "@/lib/calc/caida-tension";
import { stretchMinimum } from "@/lib/calc/tramos";
import type { SecondaryValue } from "@/components/calculadora/result-panel";
import { dischargeMaxLampPower, dischargeMinimumCurrent, dischargeMinimumVA } from "@/lib/cargas/tipos-de-carga";
import { lineFromQuery, toFieldText, type LinePrefill } from "@/lib/enlaces/encadenar";
import { savedLineOptions, savedLineQuery, type SavedLineOptions } from "@/lib/enlaces/linea-guardada";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { DISCHARGE_LAMP_VA_PER_W } from "@/lib/normativa/receptores";
import {
  CONDUCTOR_REACTANCE,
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
/** Potencia de ejemplo para explicar el 1,8 de las lámparas de descarga (ITC-BT-44). */
const EXAMPLE_LAMPS_W = 1000;

const MUST_BE_POSITIVE = "Tiene que ser mayor que cero.";

/**
 * Calculadora E1 con los datos que traiga la dirección (desde los circuitos
 * de la vivienda o la previsión de cargas).
 */
export function VoltageDropTool() {
  return (
    <FromQuery fallback={<VoltageDropCalculator />}>
      {(params) => <VoltageDropCalculator prefill={lineFromQuery(params)} question={questionFromParams(params)} saved={savedLineOptions(params)} />}
    </FromQuery>
  );
}

/** Calculadora E1 · Caída de tensión. El resultado se recalcula al escribir. */
export function VoltageDropCalculator({
  prefill = null,
  question: initialQuestion = "drop",
  saved,
}: {
  saved?: SavedLineOptions;
  prefill?: LinePrefill | null;
  question?: DropQuestion;
}) {
  const [question, setQuestion] = useState<DropQuestion>(initialQuestion);
  const [lineOpen, setLineOpen] = useState(false);
  const lineField = cn("max-sm:order-2", !lineOpen && "max-sm:hidden");
  // Valores por defecto: los más habituales, para que haya resultado al abrir.
  // Si vienen de otra calculadora, la longitud queda vacía: solo la sabe quien está en la obra.
  const [lineType, setLineType] = useState<LineType>(prefill?.lineType ?? "singlePhase");
  const [loadKind, setLoadKind] = useState<LoadKind>(saved?.current ? "current" : "power");
  const power = usePowerField(saved?.power ?? (prefill?.powerW !== undefined ? toFieldText(prefill.powerW) : saved ? "" : "3000"), saved?.unit);
  const [current, setCurrent] = useState(saved?.current ?? "16");
  const powerFactor = usePowerFactorField(saved?.factor ?? "0,9", saved?.appliance);
  const [length, setLength] = useState(
    saved?.length ?? (prefill?.lengthM !== undefined ? toFieldText(prefill.lengthM) : prefill ? "" : "25"),
  );
  const [section, setSection] = useState(saved?.section ?? (prefill?.sectionMm2 !== undefined ? toFieldText(prefill.sectionMm2) : "2,5"));
  const [material, setMaterial] = useState<ConductorMaterial>(saved?.material ?? "copper");
  const [insulation, setInsulation] = useState<Insulation>(saved?.insulation ?? "PVC");
  const [stretch, setStretch] = useState<InstallationStretch>(prefill?.stretch ?? "dwelling");
  const { choice: circuitChoice, circuit, breaker, chooseCircuit, chooseBreaker } = useDwellingCircuit({
    opensWithExample: !prefill && !saved,
    prefill,
    stretch,
    data: [question, lineType, loadKind, power.text, power.unit, current, powerFactor.text, powerFactor.choice, length, section, material, insulation, stretch],
  });

  const currentA = parseDecimal(current);
  const cos = powerFactor.value;
  const lengthM = parseDecimal(length);
  const sectionMm2 = parseDecimal(section);

  // En una vivienda la caída se calcula con el automático: el elegido o, si no, el que toca por la carga (ITC-BT-25)
  const loadA =
    loadKind === "current" ? currentA : power.watts !== null ? loadCurrent(lineType, { kind: "power", powerW: power.watts }) : null;
  const autoBreakerA = loadA !== null && loadA > 0 ? breakerForCurrent(loadA) : null;
  const breakerA = stretch === "dwelling" ? (chosenBreaker(breaker) ?? autoBreakerA ?? undefined) : undefined;

  const raw = {
    lineType,
    load:
      loadKind === "power" ? { kind: "power", powerW: power.watts } : { kind: "current", currentA, powerFactor: cos },
    breakerA,
    circuit,
    lengthM,
    sectionMm2,
    material,
    insulation,
    stretch,
  };
  // Con la carga en potencia, el cos φ solo se pide en cables gruesos, donde cuenta la reactancia
  let askPowerFactor = false;
  // Cada pregunta valida solo los datos que usa.
  let result: LineDropResult | MaxLengthResult | MaxPowerResult | null = null;
  let dropResult: LineDropResult | null = null;
  let dropInput: VoltageDropInput | null = null;
  let secondary: SecondaryValue[] = [];
  // Con lámparas de descarga y «Potencia máx.»: lo que pueden sumar las lámparas (ITC-BT-44)
  let maxLampPowerW: number | null = null;
  if (question === "drop") {
    const parsed = voltageDropInputSchema.safeParse(raw);
    dropResult = parsed.success ? calculateLineDrop(parsed.data) : null;
    dropInput = parsed.success ? parsed.data : null;
    askPowerFactor =
      loadKind === "power" &&
      dropResult !== null &&
      needsPowerFactorForDrop(Math.max(sectionMm2 ?? 0, dropResult.minimumSection?.sectionMm2 ?? 0));
    if (askPowerFactor) {
      const withFactor = voltageDropInputSchema.safeParse({ ...raw, load: { ...raw.load, powerFactor: cos } });
      if (withFactor.success) {
        dropResult = calculateLineDrop(withFactor.data);
        dropInput = withFactor.data;
      }
    }
    result = dropResult;
    if (dropResult) {
      secondary = [
        ...(dropResult.pending ? [{ label: "Mínimo del circuito", value: "Sin comprobar" }] : []),
        ...(dropResult.belowStretchMinimum
          ? [{ label: `Sección mínima (${dropResult.belowStretchMinimum.reference})`, value: `${formatCompact(dropResult.belowStretchMinimum.sectionMm2)} mm²` }]
          : []),
        ...(dropResult.circuitBreaker?.exceeded ? [{ label: "Automático máximo (ITC-BT-25)", value: `${dropResult.circuitBreaker.maximumA} A` }] : []),
        ...(dropResult.dropBreakerA !== null && dropResult.loadDropPercent !== null
          ? [
              { label: "Calculada con el automático de", value: `${formatCompact(dropResult.dropBreakerA)} A` },
              { label: "Con la carga escrita sería", value: `${formatNumber(dropResult.loadDropPercent, 2)} %` },
            ]
          : []),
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
    askPowerFactor = loadKind === "power" && needsPowerFactorForDrop(sectionMm2 ?? 0);
    const withFactor = askPowerFactor ? maxLengthInputSchema.safeParse({ ...raw, load: { ...raw.load, powerFactor: cos } }) : null;
    const parsed = withFactor?.success ? withFactor : maxLengthInputSchema.safeParse(raw);
    const lengthResult = parsed.success ? calculateMaxLength(parsed.data) : null;
    result = lengthResult;
    if (lengthResult) {
      secondary = [
        ...(breakerA !== undefined ? [{ label: "Calculada con el automático de", value: `${formatCompact(breakerA)} A` }] : []),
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
    const parsed = maxPowerInputSchema.safeParse({ ...raw, powerFactor: cos, byBreaker: true });
    const powerResult = parsed.success ? calculateMaxPower(parsed.data) : null;
    result = powerResult;
    if (powerResult) {
      maxLampPowerW = dischargeMaxLampPower(powerResult.maxPowerW);
      secondary = [
        ...(powerResult.circuitBreakerA !== null ? [{ label: `Automático del ${circuit} (ITC-BT-25)`, value: `${powerResult.circuitBreakerA} A` }] : []),
        ...(powerResult.maxBreakerA !== null ? [{ label: "Automático máximo por caída", value: `${powerResult.maxBreakerA} A` }] : []),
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

  // La línea dibujada: el color de la tensión que llega es el de la caída, aunque la sección no llegue al mínimo. Al buscar los metros o la potencia, el cable llega justo al límite.
  let line: VoltageLineData | null = null;
  if (result && sectionMm2 !== null) {
    if ("dropPercent" in result) {
      line = lengthM === null ? null : { voltageV: result.voltageV, dropPercent: result.dropPercent, limitPercent: VOLTAGE_DROP_LIMITS[stretch].percent, lengthM, sectionMm2, status: result.dropStatus };
    } else {
      const reach = "maxLengthM" in result ? result.maxLengthM : lengthM;
      line = reach === null ? null : { voltageV: result.voltageV, dropPercent: result.limitPercent, limitPercent: result.limitPercent, lengthM: Math.round(reach * 10) / 10, sectionMm2, status: result.status };
    }
  }

  // Para volver a abrir el cálculo desde «Guardados» con los mismos datos
  const reopenQuery = [
    savedLineQuery({
      lineType,
      powerW: loadKind === "power" && question !== "power" ? (power.watts ?? undefined) : undefined,
      lengthM: question !== "length" ? (lengthM ?? undefined) : undefined,
      sectionMm2: sectionMm2 ?? undefined,
      stretch,
      breakerA: stretch === "dwelling" && question !== "power" ? chosenBreaker(breaker) : undefined,
      circuit,
    }, {
      amp: loadKind === "current" && question !== "power" ? current : "",
      pot: loadKind === "power" && question !== "power" ? power.text : "",
      unidad: power.unit, cos: powerFactor.text, aparato: powerFactor.choice, mat: material, ais: insulation,
    }),
    question === "length" ? "q=longitud" : question === "power" ? "q=potencia" : "",
  ]
    .filter(Boolean)
    .join("&");

  // Mínimo fijo del tramo (derivación individual y línea general) o del circuito de la vivienda, que no depende de la caída
  const required = stretchMinimum(stretch, material, false, circuit);
  const belowMinimum = required && sectionMm2 !== null && sectionMm2 < required.sectionMm2 ? required : null;

  let recommendation: Recommendation | undefined = circuitBreakerAdvice(dropResult?.circuitBreaker ?? null, circuit, loadA, chooseBreaker);
  if (recommendation) {
    // Lo primero es el automático: la caída y la sección que se propondría dependen de él
  } else if (dropResult?.minimumSection) {
    const suggested = formatCompact(dropResult.minimumSection.sectionMm2);
    recommendation = {
      text: `Con ${suggested} mm² la caída sería del ${formatNumber(dropResult.minimumSection.dropPercent, 2)} % y cumpliría.`,
      actionLabel: `Usar ${suggested} mm²`,
      onAction: () => setSection(suggested),
    };
  } else if (result && belowMinimum && (dropResult === null || dropResult.compliant)) {
    const suggested = formatCompact(belowMinimum.sectionMm2);
    recommendation = {
      text: `La ${belowMinimum.reference} pide ${suggested} mm² como mínimo en ${belowMinimum.subject}, aunque la caída salga bien.`,
      actionLabel: `Usar ${suggested} mm²`,
      onAction: () => setSection(suggested),
    };
  } else if (dropResult?.dropStatus === "limite" && dropResult.status !== "no-cumple") {
    recommendation = {
      text: "Cumple, pero casi sin margen: está por encima del 95 % del límite.",
    };
  }

  const notPositive = (value: number | null) => (value !== null && value <= 0 ? MUST_BE_POSITIVE : undefined);

  // En la caída solo cuenta el 1,8 de las lámparas de descarga. El 125 % de los
  // motores (ITC-BT-47) es para que el cable no se caliente, no para la caída.
  const dischargeRule = powerFactor.rule === "discharge" ? "discharge" : null;
  const exampleVA = formatNumber(dischargeMinimumVA(EXAMPLE_LAMPS_W), 0);
  const exampleCurrent = formatCompact(
    dischargeMinimumCurrent(EXAMPLE_LAMPS_W, lineType, NOMINAL_VOLTAGE[lineType]),
    2,
  );
  const dischargeCurrentTip =
    lineType === "singlePhase"
      ? `Si das la intensidad, que sea la de esos voltamperios: ${exampleVA} VA son ${exampleCurrent} A a ${NOMINAL_VOLTAGE.singlePhase} V.`
      : `Si das la intensidad, que sea la de esos voltamperios: ${exampleVA} VA son ${exampleCurrent} A por fase a ${NOMINAL_VOLTAGE.threePhase} V.`;
  const dischargeMaxPowerTip =
    maxLampPowerW !== null
      ? `Con esta línea, las lámparas pueden sumar como mucho ${formatNumber(maxLampPowerW, 0)} W.`
      : undefined;

  const limit = VOLTAGE_DROP_LIMITS[stretch];
  const lineSummary = [
    lineType === "singlePhase" ? "Monofásica" : "Trifásica",
    material === "copper" ? "cobre" : "aluminio",
    insulation,
    `${limit.name.charAt(0).toLowerCase()}${limit.name.slice(1)}, límite ${formatCompact(limit.percent)} %`,
  ].join(", ");

  return (
    <CalculatorWorkspace
      inputs={reopenQuery}
      origin={saved ? "Guardado" : prefill ? "Datos recibidos" : "Ejemplo"}
      clearExample={() => {
        power.setText("");
        setCurrent("");
        setLength("");
        setSection("");
      }}
      notice={
        prefill ? (
          <PrefillNotice prefill={prefill} missingLength={question !== "length" && length.trim() === ""} />
        ) : undefined
      }
      figure={<VoltageLine data={line} />}
      form={
        <>
          <SegmentedField
            label="¿Qué quieres saber?"
            options={questionOptions}
            value={question}
            onChange={setQuestion}
            className="max-sm:-order-1"
          />

          <SegmentedField label="Tipo de línea" options={lineOptions} value={lineType} onChange={setLineType} className={lineField} />

          {question === "power" ? (
            <>
              <PowerFactorField
                field={powerFactor}
                help="Solo para dar también la intensidad máxima. Viene en la placa o la ficha del aparato."
              />
              <LoadRuleNotice rule={dischargeRule} extra={dischargeMaxPowerTip} />
            </>
          ) : (
            <SegmentedField label="Dato de la carga" options={loadOptions} value={loadKind} onChange={setLoadKind} />
          )}

          {question === "power" ? null : loadKind === "power" ? (
            <>
              <NumberField
                label="Potencia"
                unit={power.unit}
                unitOptions={POWER_UNITS}
                onUnitChange={power.changeUnit}
                value={power.text}
                onChange={power.setText}
                help={`Potencia activa que alimenta la línea. Puedes escribirla en vatios o en kilovatios. Si son lámparas de descarga (fluorescentes, vapor de sodio...), la ITC-BT-44 pide calcular con ${formatCompact(DISCHARGE_LAMP_VA_PER_W)} veces su potencia.`}
                warning={notPositive(power.value)}
              />
              {askPowerFactor ? (
                <PowerFactorField
                  field={powerFactor}
                  help={`Por encima de ${CONDUCTOR_REACTANCE.negligibleUpToMm2} mm² el cable también tiene reactancia, y la caída depende del cos φ de la carga.`}
                />
              ) : null}
            </>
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
              <PowerFactorField
                field={powerFactor}
                help="Entre 0 y 1. Viene en la placa o la ficha del aparato. Si dudas, 1 es el lado seguro hasta 120 mm²: da la caída más alta. En cables más gruesos, escribe el real."
              />
              <LoadRuleNotice rule={dischargeRule} extra={dischargeCurrentTip} />
            </>
          )}

          {stretch === "dwelling" ? <CircuitField value={circuitChoice} onChange={chooseCircuit} /> : null}
          {stretch === "dwelling" && question !== "power" ? (
            <BreakerField
              value={breaker}
              onChange={chooseBreaker}
              autoA={autoBreakerA}
              note={loadKind === "power" ? "El que toca sale con cos φ 1: si el aparato lo tiene menor, elige el que lleva." : undefined}
            />
          ) : null}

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

          {/* Resumen de lo que casi nunca cambia, solo en el móvil */}
          <button
            type="button"
            aria-expanded={lineOpen}
            onClick={() => setLineOpen(!lineOpen)}
            className="order-1 flex min-h-14 items-center justify-between gap-3 border-y border-border py-2 text-left sm:hidden"
          >
            <span className="leading-snug">{lineSummary}</span>
            <span className="shrink-0 font-semibold text-primary-text underline underline-offset-4">{lineOpen ? "Cerrar" : "Cambiar"}</span>
          </button>

          <SegmentedField
            label="Material del conductor"
            options={materialOptions}
            value={material}
            onChange={setMaterial}
            className={lineField}
          />

          <SegmentedField label="Aislamiento" options={insulationOptions} value={insulation} onChange={setInsulation} className={lineField} />

          <SelectField
            label="Tramo de la instalación"
            groups={stretchGroups}
            value={stretch}
            onChange={setStretch}
            className={lineField}
            hint={
              stretch === "otherLighting" || stretch === "ownTransformerLighting"
                ? "El tramo decide el límite de caída de tensión. Si es alumbrado exterior enterrado, 6 mm² de cobre como mínimo (ITC-BT-09)."
                : "El tramo decide el límite de caída de tensión que se aplica."
            }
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
          extraAction={
            dropInput ? (
              <ToMemoriaButton
                handoff={() => (dropInput ? voltageDropHandoff(dropInput) : null)}
                label={toMemoriaLabel(targetForStretch(dropInput.stretch))}
                hint={TO_MEMORIA_HINT}
              />
            ) : undefined
          }
        />
      }
    />
  );
}
