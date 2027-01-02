"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { BreakerField, chosenBreaker, circuitBreakerAdvice } from "@/components/calculadora/breaker-field";
import { CircuitField } from "@/components/calculadora/circuit-field";
import { FromQuery } from "@/components/calculadora/from-query";
import { Notice } from "@/components/calculadora/notice";
import { PrefillNotice } from "@/components/calculadora/prefill-notice";
import { NumberField } from "@/components/calculadora/number-field";
import { LoadRuleNotice, PowerFactorField, usePowerFactorField } from "@/components/calculadora/power-factor-field";
import { ResultPanel, type Recommendation } from "@/components/calculadora/result-panel";
import { ToMemoriaButton, TO_MEMORIA_HINT, toMemoriaLabel } from "@/components/documentos/llevar-a-memoria";
import { cableSectionHandoff, targetForStretch } from "@/lib/documentos/traer";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { useDwellingCircuit } from "@/components/calculadora/use-dwelling-circuit";
import { POWER_UNITS, usePowerField } from "@/components/calculadora/use-power-field";
import { breakerForCurrent } from "@/lib/calc/caida-tension";
import {
  calculateCableSection,
  cableSectionInputSchema,
  designCurrent,
  GOVERNING_NAMES,
  INSTALLATION_METHODS,
  type CableSectionResult,
} from "@/lib/calc/seccion-cable";
import { isGeneralLine, isIndividualLine, stretchAllowsMaterial, stretchAllowsMethod, stretchMinimum } from "@/lib/calc/tramos";
import { dischargeMinimumCurrent, dischargeMinimumVA } from "@/lib/cargas/tipos-de-carga";
import { lineFromQuery, toFieldText, type LinePrefill } from "@/lib/enlaces/encadenar";
import { savedLineOptions, savedLineQuery, type SavedLineOptions } from "@/lib/enlaces/linea-guardada";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import {
  conditionsFor,
  INSTALLATION_METHOD_NAMES,
  NORMATIVE_AMPACITY_DATA,
  type AmpacityData,
  type BuriedCable,
  type GroupingArrangement,
  type InstallationMethod,
} from "@/lib/normativa/intensidades";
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

const buriedCableOptions = [
  { value: "singleCore", label: "Unipolares", detail: "en contacto" },
  { value: "multiCore", label: "Multiconductor", detail: "un solo cable" },
] as const;

/** Mínimo del alumbrado exterior en redes subterráneas. ITC-BT-09, apdo. 5.2.1. */
const OUTDOOR_LIGHTING_HINT = "Si es alumbrado exterior enterrado, 6 mm² de cobre como mínimo (ITC-BT-09).";
const MUST_BE_POSITIVE = "Tiene que ser mayor que cero.";
const REFERENCE = "ref";
/** Potencia de ejemplo para explicar el 1,8 de las lámparas de descarga (ITC-BT-44). */
const EXAMPLE_LAMPS_W = 1000;

/** «2 circuitos», «5 o 6 circuitos», «7 a 9 circuitos»: cuántos cubre cada fila de la tabla de agrupamiento. */
function groupingLabel(arrangement: GroupingArrangement, index: number): string {
  const { rows, openEnded } = arrangement;
  const to = rows[index].circuits;
  const from = index === 0 ? 2 : rows[index - 1].circuits + 1;
  const factor = ` · factor ${formatCompact(rows[index].factor)}`;
  if (openEnded && index === rows.length - 1) return `${from} circuitos o más${factor}`;
  if (from >= to) return `${to} circuitos${factor}`;
  return `${to - from === 1 ? `${from} o ${to}` : `${from} a ${to}`} circuitos${factor}`;
}

interface CableSectionCalculatorProps {
  /** Tablas de intensidades admisibles y factores de corrección. Sin ellas, las de la norma. */
  data?: AmpacityData;
  /** `true` si `data` son los datos de prueba inventados (solo en desarrollo). */
  demo?: boolean;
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
export function CableSectionCalculator({ data = NORMATIVE_AMPACITY_DATA, demo = false, prefill = null, saved }: CableSectionCalculatorProps) {
  // Si los datos vienen de otra calculadora, la longitud queda vacía: solo la sabe quien está en la obra.
  const [lineType, setLineType] = useState<LineType>(prefill?.lineType ?? "singlePhase");
  const [loadKind, setLoadKind] = useState<LoadKind>(saved?.current ? "current" : "power");
  const power = usePowerField(saved?.power ?? (prefill?.powerW !== undefined ? toFieldText(prefill.powerW) : saved ? "" : "3680"), saved?.unit);
  const [current, setCurrent] = useState(saved?.current ?? "16");
  const powerFactor = usePowerFactorField(saved?.factor ?? "1", saved?.appliance);
  const [length, setLength] = useState(
    saved?.length ?? (prefill?.lengthM !== undefined ? toFieldText(prefill.lengthM) : prefill ? "" : "25"),
  );
  const [material, setMaterial] = useState<ConductorMaterial>(saved?.material ?? "copper");
  const [insulationChoice, setInsulation] = useState<Insulation>(saved?.insulation ?? "PVC");
  const [stretch, setStretch] = useState<InstallationStretch>(prefill?.stretch ?? "dwelling");
  const [method, setMethod] = useState<InstallationMethod>(INSTALLATION_METHODS.find(item => item === saved?.method) ?? "B1");
  const [ambient, setAmbient] = useState(saved?.ambient ?? REFERENCE);
  const [grouped, setGrouped] = useState(saved?.grouped ?? "1");
  const [arrangement, setArrangement] = useState(saved?.arrangement ?? "");
  const [buriedCable, setBuriedCable] = useState<BuriedCable>(saved?.buriedCable ?? "singleCore");
  const [soil, setSoil] = useState(saved?.soil ?? REFERENCE);
  const [depth, setDepth] = useState(saved?.depth ?? REFERENCE);
  const { choice: circuitChoice, circuit, breaker, chooseCircuit, chooseBreaker } = useDwellingCircuit({
    opensWithExample: !prefill && !saved,
    prefill,
    stretch,
    data: [lineType, loadKind, power.text, power.unit, current, powerFactor.text, powerFactor.choice, length, material, insulationChoice, stretch, method, ambient, grouped, arrangement, buriedCable, soil, depth],
  });

  // Solo se ofrecen los materiales y los métodos que tienen tabla cargada.
  // Si al cambiar otro dato la opción elegida deja de existir, se toma la primera que quede.
  const materials = materialOptions.filter((option) => stretchAllowsMaterial(stretch, option.value) && data.tables.some((table) => table.material === option.value));
  const materialValue: ConductorMaterial = materials.some((option) => option.value === material)
    ? material
    : (materials[0]?.value ?? material);
  const loadedConductors = lineType === "singlePhase" ? 2 : 3;
  const methodsFor = (candidateInsulation: Insulation) =>
    INSTALLATION_METHODS.filter(
      (candidate) =>
        stretchAllowsMethod(stretch, candidate) &&
        data.tables.some(
          (table) =>
            table.method === candidate &&
            table.material === materialValue &&
            table.insulation === candidateInsulation &&
            table.loadedConductors === loadedConductors &&
            table.rows.length > 0,
        ),
    );
  // Con aluminio, la línea general y la derivación solo tienen tabla con XLPE (enterradas bajo tubo)
  const insulations = insulationOptions.filter((option) => methodsFor(option.value).length > 0);
  const insulation: Insulation = insulations.some((option) => option.value === insulationChoice)
    ? insulationChoice
    : (insulations[0]?.value ?? insulationChoice);
  const methods = methodsFor(insulation);
  // La tabla 1 de la ITC-BT-19 solo da los cables unipolares al aire (F y G) con 3 conductores cargados.
  const singleCoreOnlyThreePhase =
    loadedConductors === 2 &&
    stretchAllowsMethod(stretch, "F") &&
    data.tables.some((table) => table.method === "F" || table.method === "G") &&
    !methods.includes("F") &&
    !methods.includes("G");
  const methodValue: InstallationMethod = methods.includes(method) ? method : methods.includes("B1") ? "B1" : (methods[0] ?? method);

  const currentA = parseDecimal(current);
  const cos = powerFactor.value;
  const lengthM = parseDecimal(length);

  // Condiciones del método elegido: aire o terreno, temperaturas, agrupamientos y zanja.
  const conditions = conditionsFor(data, methodValue);
  const buried = conditions?.medium === "ground";
  const temperatureRows = conditions?.temperatureFactors[insulation] ?? [];
  const referenceLabel =
    conditions?.referenceC === undefined
      ? "La de referencia de la tabla · factor 1"
      : `${formatCompact(conditions.referenceC)} °C, la de la tabla · factor 1`;
  const ambientOptions = [
    { value: REFERENCE, label: referenceLabel },
    ...temperatureRows
      .filter((row) => row.ambientC !== conditions?.referenceC)
      .map((row) => ({
        value: String(row.ambientC),
        label: `${formatCompact(row.ambientC)} °C · factor ${formatCompact(row.factor)}`,
      })),
  ];
  // Si al cambiar de aislamiento o de método la opción elegida ya no existe, se vuelve a la de referencia.
  const pick = (options: ReadonlyArray<{ value: string }>, value: string) => (options.some((option) => option.value === value) ? value : options[0].value);
  const ambientValue = pick(ambientOptions, ambient);

  const arrangements = conditions?.groupings ?? [];
  const chosenArrangement = arrangements.find((item) => item.id === arrangement) ?? arrangements[0];
  const aloneFactor = chosenArrangement?.rows.find((row) => row.circuits === 1)?.factor ?? 1;
  const multiRows = chosenArrangement ? { ...chosenArrangement, rows: chosenArrangement.rows.filter((row) => row.circuits > 1) } : null;
  const groupingOptions = [
    { value: "1", label: `Solo este circuito · factor ${formatCompact(aloneFactor)}` },
    ...(multiRows?.rows.map((row, index) => ({ value: String(row.circuits), label: groupingLabel(multiRows, index) })) ?? []),
  ];
  const groupedValue = pick(groupingOptions, grouped);
  // Cómo van juntos solo importa con varios circuitos (o si uno solo ya lleva factor, como bajo el techo)
  const showArrangement = arrangements.length > 1 && (groupedValue !== "1" || arrangements.some((item) => item.rows.some((row) => row.circuits === 1 && row.factor !== 1)));

  const soilRows = conditions?.resistivity?.factors[buriedCable] ?? [];
  const soilOptions = [
    ...soilRows
      .filter((row) => row.kmW === conditions?.resistivity?.referenceKmW)
      .map((row) => ({ value: REFERENCE, label: `${formatCompact(row.kmW)} K·m/W${row.name ? `, ${row.name.toLowerCase()}` : ""} · factor 1` })),
    ...soilRows
      .filter((row) => row.kmW !== conditions?.resistivity?.referenceKmW)
      .map((row) => ({
        value: String(row.kmW),
        label: `${formatCompact(row.kmW)} K·m/W${row.name ? `, ${row.name.toLowerCase()}` : ""} · factor ${formatCompact(row.factor)}`,
      })),
  ];
  const depthRows = conditions?.depth?.factors ?? [];
  const depthOptions = depthRows.map((row) => ({
    value: row.depthM === conditions?.depth?.referenceM ? REFERENCE : String(row.depthM),
    label: `${formatNumber(row.depthM, 2)} m · factor ${formatCompact(row.factor)}`,
  }));
  const soilValue = soilOptions.length > 0 ? pick(soilOptions, soil) : REFERENCE;
  const depthValue = depthOptions.some((option) => option.value === depth) ? depth : REFERENCE;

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
    groupedCircuits: Number(groupedValue),
    arrangement: chosenArrangement?.id,
    loadRule: powerFactor.rule ?? undefined,
    breakerA: stretch === "dwelling" ? chosenBreaker(breaker) : undefined,
    circuit,
    ...(conditions?.resistivity
      ? {
          buriedCable,
          soilResistivityKmW: soilValue === REFERENCE ? undefined : Number(soilValue),
          depthM: depthValue === REFERENCE ? undefined : Number(depthValue),
        }
      : {}),
  });
  const outcome = parsed.success ? calculateCableSection(parsed.data, data) : null;
  const autoBreakerA = parsed.success ? breakerForCurrent(designCurrent(parsed.data)) : null;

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

  let recommendation: Recommendation | undefined = circuitBreakerAdvice(result?.circuitBreaker ?? null, circuit, parsed.success ? designCurrent(parsed.data) : null, chooseBreaker);
  if (result && !recommendation) {
    const byAmpacity = formatCompact(result.sectionByAmpacityMm2);
    const byDrop = formatCompact(result.sectionByVoltageDropMm2);
    const chosen = formatCompact(result.sectionMm2);
    if (result.governing === "voltageDrop") {
      recommendation = { text: `Por intensidad bastaría con ${byAmpacity} mm², pero la caída de tensión obliga a ${chosen} mm².` };
    } else if (result.governing === "ampacity") {
      recommendation = { text: `Por caída de tensión bastaría con ${byDrop} mm², pero la intensidad admisible obliga a ${chosen} mm².` };
    } else if (result.governing === "stretchMinimum") {
      const minimum = stretchMinimum(stretch, materialValue, buried, circuit);
      recommendation = {
        text: `Por el cálculo bastaría con ${formatCompact(Math.max(result.sectionByAmpacityMm2, result.sectionByVoltageDropMm2))} mm², pero la ${minimum?.reference} pide ${chosen} mm² como mínimo en ${minimum?.subject}.`,
      };
    } else if (result.governing === "protection") {
      recommendation = {
        text:
          result.fuseA !== null
            ? `Se sube a ${chosen} mm² para que los fusibles de ${result.fuseA} A protejan la línea contra sobrecargas.`
            : `Se sube a ${chosen} mm² para que quepa un magnetotérmico normalizado de ${result.breakerA} A entre la intensidad de cálculo y la admisible.`,
      };
    }
  }

  // Regla de la norma según la carga: aquí se aplica sola, salvo el 1,8 de las lámparas si se da la intensidad
  const lampsVA = formatNumber(dischargeMinimumVA(EXAMPLE_LAMPS_W), 0);
  const lampsCurrent = formatCompact(dischargeMinimumCurrent(EXAMPLE_LAMPS_W, lineType, NOMINAL_VOLTAGE[lineType]), 2);
  const ruleTip =
    powerFactor.rule === "motor"
      ? `La calculadora ya lo aplica al elegir el cable. ${stretch === "dwelling" ? "La caída de tensión se calcula con el automático." : "La caída de tensión se calcula con la intensidad real."}`
      : loadKind === "power"
        ? "La calculadora ya lo aplica: escribe la potencia de las lámparas."
        : `Como das la intensidad, que sea ya la de esos voltamperios: ${lampsVA} VA son ${lampsCurrent} A${lineType === "threePhase" ? " por fase" : ""}.`;

  // Por qué no salen todos los métodos con este material, aislamiento y tipo de línea
  const enclosedOnly = isGeneralLine(stretch) ? "La línea general" : isIndividualLine(stretch) ? "La derivación individual" : null;
  const methodHints = [
    enclosedOnly ? `${enclosedOnly} solo puede ir en tubo, en canal o en conducto de obra (${isGeneralLine(stretch) ? "ITC-BT-14" : "ITC-BT-15"}): los demás métodos no salen.` : "",
    `Cómo va instalado el cable. Se consideran ${lineType === "singlePhase" ? "2 conductores cargados (monofásica)" : "3 conductores cargados (trifásica)"}.`,
    materialValue === "aluminium" && !demo ? "Con aluminio, el reglamento y su guía solo dan intensidades para cables enterrados." : "",
    materialValue === "copper" && singleCoreOnlyThreePhase ? "Los cables unipolares al aire (F y G) solo están en trifásica." : "",
    insulation === "PVC" && insulations.length > 1 && !demo ? "Enterrado bajo tubo (D1) solo está con XLPE." : "",
  ].filter(Boolean);

  const stretchHint = [
    "El tramo decide el límite de caída de tensión que se aplica.",
    stretch === "dwelling" ? "En una vivienda los conductores son de cobre (ITC-BT-25)." : "",
    stretch === "otherLighting" || stretch === "ownTransformerLighting" ? OUTDOOR_LIGHTING_HINT : "",
  ].filter(Boolean).join(" ");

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

          <PowerFactorField field={powerFactor} help="Entre 0 y 1. Viene en la placa o la ficha del aparato. Con 1 la intensidad sale más baja: si dudas, usa 0,9." />
          <LoadRuleNotice rule={powerFactor.rule} extra={ruleTip} />

          {stretch === "dwelling" ? <CircuitField value={circuitChoice} onChange={chooseCircuit} /> : null}
          {stretch === "dwelling" ? <BreakerField value={breaker} onChange={chooseBreaker} autoA={autoBreakerA} /> : null}

          <NumberField
            label="Longitud"
            unit="m"
            value={length}
            onChange={setLength}
            help="Longitud de la línea de un extremo a otro (solo ida)."
            warning={notPositive(lengthM)}
          />

          <SegmentedField label="Material del conductor" options={materials} value={materialValue} onChange={setMaterial} />

          <SegmentedField label="Aislamiento" options={insulations} value={insulation} onChange={setInsulation} />

          <SelectField
            label="Tramo de la instalación"
            groups={stretchGroups}
            value={stretch}
            onChange={setStretch}
            hint={stretchHint}
          />

          <SelectField
            label="Método de instalación"
            options={methods.map((item) => ({ value: item, label: `${item} · ${INSTALLATION_METHOD_NAMES[item]}` }))}
            value={methodValue}
            onChange={setMethod}
            hint={methodHints.join(" ")}
          />

          {conditions?.resistivity ? (
            <SegmentedField label="Tipo de cable" options={buriedCableOptions} value={buriedCable} onChange={setBuriedCable} />
          ) : null}

          <SelectField
            label={buried ? "Temperatura del terreno" : "Temperatura ambiente"}
            options={ambientOptions}
            value={ambientValue}
            onChange={setAmbient}
            hint={
              buried
                ? "A la profundidad del cable. Si no la sabes, deja la de la tabla."
                : "La del aire que rodea al cable. En una cubierta al sol o junto a una caldera puede pasar de 40 °C."
            }
          />

          {conditions?.resistivity ? (
            <SelectField
              label="Terreno"
              options={soilOptions}
              value={soilValue}
              onChange={setSoil}
              hint="Resistividad térmica: cuanto más seco o rocoso es el terreno, peor evacúa el calor del cable."
            />
          ) : null}

          {conditions?.depth ? <SelectField label="Profundidad de la zanja" options={depthOptions} value={depthValue} onChange={setDepth} /> : null}

          <SelectField
            label="Circuitos juntos"
            options={groupingOptions}
            value={groupedValue}
            onChange={setGrouped}
            hint={
              arrangements.length === 0
                ? "Este método es para cables separados entre sí, que no se calientan unos a otros."
                : buried
                  ? "Circuitos cargados en la misma zanja, contando este. En tubo, uno por tubo."
                  : "Circuitos cargados que comparten tubo, canal o bandeja, contando este. Si van juntos menos de 2 m, como a la salida de un cuadro, no cuentan."
            }
          />

          {showArrangement ? (
            <SelectField
              label="Cómo van juntos"
              options={arrangements.map((item) => ({ value: item.id, label: item.name }))}
              value={chosenArrangement?.id ?? ""}
              onChange={setArrangement}
            />
          ) : null}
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
            breakerA: stretch === "dwelling" ? chosenBreaker(breaker) : undefined,
            circuit,
          }, {
            amp: loadKind === "current" ? current : "", pot: loadKind === "power" ? power.text : "",
            unidad: power.unit, cos: powerFactor.text, aparato: powerFactor.choice, mat: materialValue, ais: insulation,
            met: methodValue, temp: ambientValue, grupo: groupedValue,
            disp: showArrangement ? (chosenArrangement?.id ?? "") : "",
            ...(conditions?.resistivity ? { cable: buriedCable, terreno: soilValue, prof: depthValue } : {}),
          })}
          secondary={
            result
              ? [
                  ...(result.pending ? [{ label: "Mínimo del circuito", value: "Sin comprobar" }] : []),
                  ...(result.circuitBreaker?.exceeded ? [{ label: "Automático máximo (ITC-BT-25)", value: `${result.circuitBreaker.maximumA} A` }] : []),
                  { label: "Criterio que manda", value: circuit && result.governing === "stretchMinimum" ? `Sección mínima del ${circuit}` : GOVERNING_NAMES[result.governing] },
                  { label: "Tabla usada", value: result.tableReference },
                  { label: "Intensidad de cálculo (Ib)", value: `${formatNumber(result.designCurrentA, 2)} A` },
                  { label: "Intensidad admisible corregida (Iz)", value: `${formatNumber(result.correctedAmpacityA, 1)} A` },
                  ...(result.cableCurrentA !== result.designCurrentA
                    ? [{ label: "Intensidad para el cable (125 %)", value: `${formatNumber(result.cableCurrentA, 2)} A` }]
                    : []),
                  ...(isGeneralLine(stretch)
                    ? [
                        { label: "Fusibles de la CGP (gG)", value: result.fuseA === null ? "Ver aviso" : `${result.fuseA} A` },
                        { label: "Neutro", value: result.generalLine ? `${formatCompact(result.generalLine.neutralMm2)} mm²` : "Ver aviso" },
                        { label: "Tubo", value: result.generalLine ? `${result.generalLine.conduitMm} mm` : "Ver aviso" },
                      ]
                    : [
                        { label: "Magnetotérmico (In)", value: result.breakerA === null ? "Ver aviso" : `${result.breakerA} A` },
                        { label: "Conductor de protección", value: `${formatCompact(result.protectiveConductorMm2)} mm²` },
                      ]),
                  {
                    label: result.dropBreakerA === null ? "Caída de tensión" : `Caída de tensión con los ${formatCompact(result.dropBreakerA)} A del automático`,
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
