"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { FromQuery } from "@/components/calculadora/from-query";
import { Notice } from "@/components/calculadora/notice";
import { PrefillNotice } from "@/components/calculadora/prefill-notice";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel, type Recommendation } from "@/components/calculadora/result-panel";
import { ToMemoriaButton, TO_MEMORIA_HINT, toMemoriaLabel } from "@/components/documentos/llevar-a-memoria";
import { cableSectionHandoff, targetForStretch } from "@/lib/documentos/traer";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { POWER_UNITS, usePowerField } from "@/components/calculadora/use-power-field";
import {
  calculateCableSection,
  cableSectionInputSchema,
  GOVERNING_NAMES,
  INSTALLATION_METHODS,
  type CableSectionResult,
} from "@/lib/calc/seccion-cable";
import { lineFromQuery, toFieldText, type LinePrefill } from "@/lib/enlaces/encadenar";
import { savedLineOptions, savedLineQuery, type SavedLineOptions } from "@/lib/enlaces/linea-guardada";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { INSTALLATION_METHOD_NAMES, type AmpacityData, type InstallationMethod } from "@/lib/normativa/intensidades";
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

const stretchGroups = (["Instalación interior", "Derivación individual", "Línea general de alimentación"] as const).map(
  (group) => ({
    label: group,
    options: (Object.entries(VOLTAGE_DROP_LIMITS) as Array<[InstallationStretch, (typeof VOLTAGE_DROP_LIMITS)[InstallationStretch]]>)
      .filter(([, limit]) => limit.group === group)
      .map(([value, limit]) => ({ value, label: `${formatCompact(limit.percent)} % · ${limit.name}` })),
  }),
);

const powerFactorSuggestions = ["1", "0,9", "0,85", "0,8"];
const MUST_BE_POSITIVE = "Tiene que ser mayor que cero.";
const REFERENCE = "ref";

interface CableSectionCalculatorProps {
  /** Tablas de intensidades admisibles y factores de corrección. */
  data: AmpacityData;
  /** `true` si `data` son los datos de prueba inventados (solo en desarrollo). */
  demo: boolean;
  /** Datos traídos de otra calculadora por la dirección. */
  prefill?: LinePrefill | null;
  saved?: SavedLineOptions;
}

/** Calculadora E2 con los datos que traiga la dirección (circuitos de la vivienda, previsión de cargas). */
export function CableSectionTool(props: Omit<CableSectionCalculatorProps, "prefill">) {
  return (
    <FromQuery fallback={<CableSectionCalculator {...props} />}>
      {(params) => <CableSectionCalculator {...props} prefill={lineFromQuery(params)} saved={savedLineOptions(params)} />}
    </FromQuery>
  );
}

/** Calculadora E2 · Sección de cable. El resultado se recalcula al escribir. */
export function CableSectionCalculator({ data, demo, prefill = null, saved }: CableSectionCalculatorProps) {
  // Si los datos vienen de otra calculadora, la longitud queda vacía: solo la sabe quien está en la obra.
  const [lineType, setLineType] = useState<LineType>(prefill?.lineType ?? "singlePhase");
  const [loadKind, setLoadKind] = useState<LoadKind>(saved?.current ? "current" : "power");
  const power = usePowerField(saved?.power ?? (prefill?.powerW !== undefined ? toFieldText(prefill.powerW) : saved ? "" : "3680"), saved?.unit);
  const [current, setCurrent] = useState(saved?.current ?? "16");
  const [powerFactor, setPowerFactor] = useState(saved?.factor ?? "1");
  const [length, setLength] = useState(
    saved?.length ?? (prefill?.lengthM !== undefined ? toFieldText(prefill.lengthM) : prefill ? "" : "25"),
  );
  const [material, setMaterial] = useState<ConductorMaterial>(saved?.material ?? "copper");
  const [insulation, setInsulation] = useState<Insulation>(saved?.insulation ?? "PVC");
  const [stretch, setStretch] = useState<InstallationStretch>(prefill?.stretch ?? "dwelling");
  const [method, setMethod] = useState<InstallationMethod>(INSTALLATION_METHODS.find(item => item === saved?.method) ?? "B1");
  const [ambient, setAmbient] = useState(saved?.ambient ?? REFERENCE);
  const [grouped, setGrouped] = useState(saved?.grouped ?? "1");

  // Solo se ofrecen los materiales y los métodos que tienen tabla cargada.
  // Si al cambiar otro dato la opción elegida deja de existir, se toma la primera que quede.
  const materials = materialOptions.filter((option) => data.tables.some((table) => table.material === option.value));
  const materialValue: ConductorMaterial = materials.some((option) => option.value === material)
    ? material
    : (materials[0]?.value ?? material);
  const loadedConductors = lineType === "singlePhase" ? 2 : 3;
  const methods = INSTALLATION_METHODS.filter((candidate) =>
    data.tables.some(
      (table) =>
        table.method === candidate &&
        table.material === materialValue &&
        table.insulation === insulation &&
        table.loadedConductors === loadedConductors &&
        table.rows.length > 0,
    ),
  );
  // La tabla 1 de la ITC-BT-19 solo da los cables unipolares al aire (F y G) con 3 conductores cargados.
  const singleCoreOnlyThreePhase =
    loadedConductors === 2 &&
    data.tables.some((table) => table.method === "F" || table.method === "G") &&
    !methods.includes("F") &&
    !methods.includes("G");
  const methodValue: InstallationMethod = methods.includes(method) ? method : methods.includes("B1") ? "B1" : (methods[0] ?? method);

  const currentA = parseDecimal(current);
  const cos = parseDecimal(powerFactor);
  const lengthM = parseDecimal(length);

  // Temperaturas y agrupamientos disponibles según lo que haya cargado.
  const temperatureRows = data.temperatureFactors[insulation];
  const referenceLabel =
    data.referenceAmbientC === undefined
      ? "La de referencia de la tabla · factor 1"
      : `${formatCompact(data.referenceAmbientC)} °C, la de la tabla · factor 1`;
  const ambientOptions = [
    { value: REFERENCE, label: referenceLabel },
    ...temperatureRows.map((row) => ({
      value: String(row.ambientC),
      label: `${formatCompact(row.ambientC)} °C · factor ${formatCompact(row.factor)}`,
    })),
  ];
  // Si al cambiar de aislamiento la temperatura elegida ya no existe, se vuelve a la de referencia.
  const ambientValue = ambientOptions.some((option) => option.value === ambient) ? ambient : REFERENCE;

  const groupingOptions = [
    { value: "1", label: "Solo este circuito · factor 1" },
    ...data.groupingFactors
      .filter((row) => row.circuits > 1)
      .map((row) => ({ value: String(row.circuits), label: `${row.circuits} circuitos · factor ${formatCompact(row.factor)}` })),
  ];

  const parsed = cableSectionInputSchema.safeParse({
    lineType,
    load: loadKind === "power" ? { kind: "power", powerW: power.watts } : { kind: "current", currentA },
    powerFactor: cos,
    lengthM,
    material: materialValue,
    insulation,
    stretch,
    method: methodValue,
    ambientC: ambientValue === REFERENCE ? null : Number(ambientValue),
    groupedCircuits: Number(grouped),
  });
  const outcome = parsed.success ? calculateCableSection(parsed.data, data) : null;

  let result: CableSectionResult | null = outcome?.ok ? outcome.result : null;
  if (result && demo) {
    // Con datos de prueba, el propio resultado lo dice (la barra del móvil tapa el aviso de arriba).
    result = {
      ...result,
      label: "Sección (datos de prueba)",
      warnings: [
        {
          code: "demo-data",
          message: "Resultado calculado con intensidades admisibles inventadas. No vale para una instalación real.",
        },
        ...result.warnings,
      ],
    };
  }

  let recommendation: Recommendation | undefined;
  if (result) {
    const byAmpacity = formatCompact(result.sectionByAmpacityMm2);
    const byDrop = formatCompact(result.sectionByVoltageDropMm2);
    const chosen = formatCompact(result.sectionMm2);
    if (result.governing === "voltageDrop") {
      recommendation = { text: `Por intensidad bastaría con ${byAmpacity} mm², pero la caída de tensión obliga a ${chosen} mm².` };
    } else if (result.governing === "ampacity") {
      recommendation = { text: `Por caída de tensión bastaría con ${byDrop} mm², pero la intensidad admisible obliga a ${chosen} mm².` };
    } else if (result.governing === "protection") {
      recommendation = {
        text: `Se sube a ${chosen} mm² para que quepa un magnetotérmico normalizado de ${result.breakerA} A entre la intensidad de cálculo y la admisible.`,
      };
    }
  }

  const notPositive = (value: number | null) => (value !== null && value <= 0 ? MUST_BE_POSITIVE : undefined);

  return (
    <CalculatorWorkspace
      inputs={parsed.data}
      origin={saved ? "Guardado" : prefill ? "Datos recibidos" : "Ejemplo"}
      clearExample={() => {
        power.setText("");
        setCurrent("");
        setLength("");
      }}
      notice={
        prefill && !demo ? (
          <PrefillNotice prefill={{ ...prefill, sectionMm2: undefined }} missingLength={length.trim() === ""} />
        ) : demo ? (
          <Notice tone="warn" title="Datos de prueba inventados">
            Las intensidades admisibles que usa esta calculadora ahora mismo son inventadas, para poder probarla. No
            son las de la norma UNE-HD 60364-5-52 y el resultado no vale para una instalación real. Esta versión de
            prueba solo se ve en tu ordenador: en la web publicada la calculadora aparece como pendiente hasta que se
            carguen las tablas reales.
          </Notice>
        ) : undefined
      }
      form={
        <>
          <SegmentedField label="Tipo de línea" options={lineOptions} value={lineType} onChange={setLineType} />

          <SegmentedField label="Dato de la carga" options={loadOptions} value={loadKind} onChange={setLoadKind} />

          {loadKind === "power" ? (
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
            <NumberField
              label="Intensidad"
              unit="A"
              value={current}
              onChange={setCurrent}
              help="Intensidad de cálculo de la línea, en amperios."
              warning={notPositive(currentA)}
            />
          )}

          <NumberField
            label="Factor de potencia (cos φ)"
            unit=""
            value={powerFactor}
            onChange={setPowerFactor}
            help="Entre 0 y 1. Lo habitual es 1 en alumbrado y cargas resistivas, y 0,9 en fuerza."
            warning={cos !== null && (cos <= 0 || cos > 1) ? "El cos φ tiene que estar entre 0 y 1." : undefined}
            suggestions={powerFactorSuggestions}
            suggestionsLabel="Valores habituales de cos φ"
          />

          <NumberField
            label="Longitud"
            unit="m"
            value={length}
            onChange={setLength}
            help="Longitud de la línea de un extremo a otro (solo ida)."
            warning={notPositive(lengthM)}
          />

          {materials.length > 1 ? (
            <SegmentedField label="Material del conductor" options={materials} value={materialValue} onChange={setMaterial} />
          ) : (
            <div>
              <p className="mb-1.5 text-[0.9375rem] font-medium text-foreground">Material del conductor</p>
              <p className="text-sm leading-snug text-muted-foreground">
                {materials[0]?.label ?? "Cobre"}. La tabla 1 de la ITC-BT-19 solo trae conductores de cobre; para aluminio
                remite a la norma UNE-HD 60364-5-52.
              </p>
            </div>
          )}

          <SegmentedField label="Aislamiento" options={insulationOptions} value={insulation} onChange={setInsulation} />

          <SelectField
            label="Tramo de la instalación"
            groups={stretchGroups}
            value={stretch}
            onChange={setStretch}
            hint="El tramo decide el límite de caída de tensión que se aplica."
          />

          <SelectField
            label="Método de instalación"
            options={methods.map((item) => ({ value: item, label: `${item} · ${INSTALLATION_METHOD_NAMES[item]}` }))}
            value={methodValue}
            onChange={setMethod}
            hint={`Cómo va instalado el cable. Se consideran ${lineType === "singlePhase" ? "2 conductores cargados (monofásica)" : "3 conductores cargados (trifásica)"}.${singleCoreOnlyThreePhase ? " Los cables unipolares al aire (F y G) solo están en trifásica." : ""}`}
          />

          <SelectField
            label="Temperatura ambiente"
            options={ambientOptions}
            value={ambientValue}
            onChange={setAmbient}
            hint={
              temperatureRows.length > 0
                ? "Si el cable trabaja a una temperatura distinta de la de referencia de la tabla, su intensidad admisible cambia."
                : "La tabla es para aire a 40 °C. Para otra temperatura, la ITC-BT-19 remite a los factores de la norma UNE-HD 60364-5-52."
            }
          />

          <SelectField
            label="Circuitos agrupados"
            options={groupingOptions}
            value={grouped}
            onChange={setGrouped}
            hint={
              groupingOptions.length > 1
                ? "Circuitos que comparten tubo, canal o bandeja con este, contándolo a él."
                : "La tabla es para un solo circuito. Si comparte tubo, canal o bandeja con otros, la ITC-BT-19 remite a los factores de la norma UNE-HD 60364-5-52."
            }
          />
        </>
      }
      result={
        <ResultPanel
          result={result}
          recommendation={recommendation}
          reopenQuery={savedLineQuery({
            lineType,
            powerW: loadKind === "power" ? (power.watts ?? undefined) : undefined,
            lengthM: lengthM ?? undefined,
            stretch,
          }, {
            amp: loadKind === "current" ? current : "", pot: loadKind === "power" ? power.text : "",
            unidad: power.unit, cos: powerFactor, mat: materialValue, ais: insulation,
            met: methodValue, temp: ambientValue, grupo: grouped,
          })}
          secondary={
            result
              ? [
                  { label: "Criterio que manda", value: GOVERNING_NAMES[result.governing] },
                  { label: "Tabla usada", value: result.tableReference },
                  { label: "Intensidad de cálculo (Ib)", value: `${formatNumber(result.designCurrentA, 2)} A` },
                  { label: "Intensidad admisible corregida (Iz)", value: `${formatNumber(result.correctedAmpacityA, 1)} A` },
                  { label: "Magnetotérmico (In)", value: result.breakerA === null ? "Ver aviso" : `${result.breakerA} A` },
                  { label: "Conductor de protección", value: `${formatCompact(result.protectiveConductorMm2)} mm²` },
                  {
                    label: "Caída de tensión",
                    value: `${formatNumber(result.voltageDropPercent, 2)} % (máx. ${formatCompact(result.voltageDropLimitPercent)} %)`,
                  },
                ]
              : []
          }
          emptyMessage={
            outcome && !outcome.ok
              ? outcome.message
              : "Revisa los datos: hay algún campo vacío o con un valor que no es válido."
          }
          extraAction={
            // Con datos de prueba no: las intensidades son inventadas
            parsed.success && outcome?.ok && !demo ? (
              <ToMemoriaButton
                handoff={() => (parsed.success && outcome?.ok ? cableSectionHandoff(parsed.data, outcome.result) : null)}
                label={toMemoriaLabel(targetForStretch(parsed.data.stretch))}
                hint={TO_MEMORIA_HINT}
              />
            ) : undefined
          }
        />
      }
    />
  );
}
