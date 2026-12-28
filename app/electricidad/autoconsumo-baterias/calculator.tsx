"use client";

import { useState } from "react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { DataTable } from "@/components/calculadora/data-table";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel, type Recommendation, type SecondaryValue } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { ToggleField } from "@/components/calculadora/toggle-field";
import {
  SELF_CONSUMPTION_MODES,
  calculateInverterConnection,
  calculateSelfConsumption,
  inverterConnectionInputSchema,
  selfConsumptionInputSchema,
  type EnergyScenario,
  type RequirementCheck,
  type SelfConsumptionMode,
} from "@/lib/calc/autoconsumo";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { INSULATION_MAX_TEMPERATURE, NOMINAL_VOLTAGE, type ConductorMaterial, type Insulation, type LineType } from "@/lib/normativa/rebt";
import { cn } from "@/lib/utils";

type View = "energy" | "inverter";

const viewOptions = [
  { value: "energy", label: "Energía y batería", detail: "Ahorro y retorno" },
  { value: "inverter", label: "Inversor y trámites", detail: "ITC-BT-40" },
] as const;

const modeOptions = (Object.entries(SELF_CONSUMPTION_MODES) as Array<[SelfConsumptionMode, string]>).map(([value, label]) => ({
  value,
  label,
}));

const lineOptions = [
  { value: "singlePhase", label: "Monofásica", detail: `${NOMINAL_VOLTAGE.singlePhase} V` },
  { value: "threePhase", label: "Trifásica", detail: `${NOMINAL_VOLTAGE.threePhase} V` },
] as const;

const materialOptions = [
  { value: "copper", label: "Cobre" },
  { value: "aluminium", label: "Aluminio" },
] as const;

const insulationOptions = [
  { value: "PVC", label: "PVC", detail: `${INSULATION_MAX_TEMPERATURE.PVC} °C` },
  { value: "XLPE", label: "XLPE / EPR", detail: `${INSULATION_MAX_TEMPERATURE.XLPE} °C` },
] as const;

const MUST_BE_POSITIVE = "Tiene que ser mayor que cero.";
const notPositive = (value: number | null) => (value !== null && value <= 0 ? MUST_BE_POSITIVE : undefined);
const notPercent = (value: number | null) =>
  value !== null && (value <= 0 || value > 100) ? "Tiene que estar entre 0 y 100." : undefined;
const notNegative = (value: number | null) => (value !== null && value < 0 ? "No puede ser negativo." : undefined);

/** Campo opcional: vacío = null; con texto no numérico = NaN para que el esquema lo rechace. */
function optional(text: string): number | null {
  if (text.trim() === "") return null;
  return parseDecimal(text) ?? Number.NaN;
}

const kwhYear = (value: number) => `${formatNumber(value, 0)} kWh/año`;
const eurYear = (value: number | null) => (value === null ? "—" : `${formatNumber(value, 0)} €/año`);

const comparisonColumns = [
  { header: "Concepto" },
  { header: "Sin batería", numeric: true },
  { header: "Con batería", numeric: true },
];

function comparisonRows(a: EnergyScenario, b: EnergyScenario) {
  const rows: Array<[string, (s: EnergyScenario) => string]> = [
    ["Producción", (s) => kwhYear(s.productionKWh)],
    ["Autoconsumo directo", (s) => kwhYear(s.directKWh)],
    ["Desde la batería", (s) => kwhYear(s.fromBatteryKWh)],
    ["Excedente", (s) => kwhYear(s.surplusKWh)],
    ["Compra a la red", (s) => kwhYear(s.gridKWh)],
    ["Cobertura del consumo", (s) => `${formatNumber(s.selfSufficiencyPercent, 1)} %`],
    ["Producción aprovechada", (s) => `${formatNumber(s.selfConsumptionRatePercent, 1)} %`],
    ["Ahorro total", (s) => eurYear(s.totalSavingEur)],
  ];
  return rows.map(([label, value]) => ({ key: label, cells: [label, value(a), value(b)] }));
}

const toneStyles: Record<RequirementCheck["tone"], string> = {
  ok: "text-ok-text",
  todo: "text-foreground",
  fail: "text-bad-text",
};

const checkColumns = [{ header: "Qué" }, { header: "Resultado" }, { header: "Norma", className: "max-sm:hidden" }];

/** Calculadora E9 · Autoconsumo fotovoltaico y baterías. El resultado se recalcula al escribir. */
export function SelfConsumptionCalculator() {
  const [view, setView] = useState<View>("energy");
  const [mode, setMode] = useState<SelfConsumptionMode>("compensation");

  // ----- Energía -----
  // Valores por defecto de ejemplo (una vivienda), para que haya resultado al abrir.
  const [consumption, setConsumption] = useState("4000");
  const [daytimeShare, setDaytimeShare] = useState("40");
  const [peak, setPeak] = useState("3");
  const [specificYield, setSpecificYield] = useState("1500");
  const [batteryCapacity, setBatteryCapacity] = useState("5");
  const [depthOfDischarge, setDepthOfDischarge] = useState("90");
  const [efficiency, setEfficiency] = useState("90");
  const [energyPrice, setEnergyPrice] = useState("");
  const [surplusPrice, setSurplusPrice] = useState("");
  const [pvCost, setPvCost] = useState("");
  const [batteryCost, setBatteryCost] = useState("");

  const consumptionKWh = parseDecimal(consumption);
  const share = parseDecimal(daytimeShare);
  const peakKWp = parseDecimal(peak);
  const yieldValue = parseDecimal(specificYield);
  const capacity = parseDecimal(batteryCapacity);
  const dod = parseDecimal(depthOfDischarge);
  const eta = parseDecimal(efficiency);

  const energyParsed = selfConsumptionInputSchema.safeParse({
    annualConsumptionKWh: consumptionKWh,
    daytimeSharePercent: share,
    pvPeakKWp: peakKWp,
    specificYieldKWhPerKWp: yieldValue,
    mode,
    batteryCapacityKWh: capacity,
    batteryDepthOfDischargePercent: dod,
    batteryEfficiencyPercent: eta,
    energyPriceEurKWh: optional(energyPrice),
    // Sin excedentes no se pide este precio: lo que quedara escrito no cuenta
    surplusPriceEurKWh: mode === "noSurplus" ? null : optional(surplusPrice),
    pvCostEur: optional(pvCost),
    batteryCostEur: optional(batteryCost),
  });
  const energy = energyParsed.success ? calculateSelfConsumption(energyParsed.data) : null;

  // ----- Inversor -----
  const [inverterPower, setInverterPower] = useState("3");
  const [lineType, setLineType] = useState<LineType>("singlePhase");
  const [supplyType, setSupplyType] = useState<LineType>("singlePhase");
  const [powerFactor, setPowerFactor] = useState("1");
  const [length, setLength] = useState("15");
  const [section, setSection] = useState("4");
  const [material, setMaterial] = useState<ConductorMaterial>("copper");
  const [insulation, setInsulation] = useState<Insulation>("PVC");
  const [urbanLand, setUrbanLand] = useState(true);

  const inverterKW = parseDecimal(inverterPower);
  const cos = parseDecimal(powerFactor);
  const lengthM = parseDecimal(length);
  const sectionMm2 = parseDecimal(section);

  const inverterParsed = inverterConnectionInputSchema.safeParse({
    inverterPowerKW: inverterKW,
    lineType,
    supplyType,
    powerFactor: cos,
    lengthM,
    sectionMm2,
    material,
    insulation,
    mode,
    urbanLand,
  });
  const connection = inverterParsed.success ? calculateInverterConnection(inverterParsed.data) : null;

  // ----- Resultado según la vista -----
  let recommendation: Recommendation | undefined;
  let secondary: SecondaryValue[] = [];
  if (view === "energy" && energy) {
    const s = energy.withBattery;
    secondary = [
      { label: "Producción", value: kwhYear(s.productionKWh) },
      { label: "Autoconsumo directo", value: kwhYear(s.directKWh) },
      ...(energy.hasBattery ? [{ label: "Desde la batería", value: kwhYear(s.fromBatteryKWh) }] : []),
      { label: mode === "noSurplus" ? "Energía recortada" : "Excedente", value: kwhYear(s.surplusKWh) },
      { label: "Compra a la red", value: kwhYear(s.gridKWh) },
      { label: "Producción aprovechada", value: `${formatNumber(s.selfConsumptionRatePercent, 1)} %` },
      ...(s.totalSavingEur !== null ? [{ label: "Ahorro estimado", value: eurYear(s.totalSavingEur) }] : []),
      ...(energy.paybackYears !== null ? [{ label: "Retorno de la inversión", value: `${formatNumber(energy.paybackYears, 1)} años` }] : []),
      ...(energy.batteryPaybackYears !== null
        ? [{ label: "Retorno solo de la batería", value: `${formatNumber(energy.batteryPaybackYears, 1)} años` }]
        : []),
    ];
    const suggested = formatCompact(Math.ceil(energy.recommendedBatteryKWh * 10) / 10);
    const suggestedField = suggested.replace(/\./g, "");
    if (energy.recommendedBatteryKWh > 0.05) {
      recommendation = {
        text: `En un día medio, una batería de unos ${suggested} kWh nominales guarda todo lo que sobra sin pasarse del consumo de noche.`,
        actionLabel: capacity !== null && Math.abs(capacity - (parseDecimal(suggestedField) ?? 0)) < 0.05 ? undefined : `Usar ${suggested} kWh`,
        // Sin separador de miles, para que el campo lo vuelva a leer igual
        onAction: () => setBatteryCapacity(suggestedField),
      };
    } else {
      recommendation = { text: "No sobra energía de los paneles en un día medio: una batería no aportaría casi nada." };
    }
  }
  if (view === "inverter" && connection) {
    secondary = [
      { label: "Intensidad máxima del inversor", value: `${formatNumber(connection.maxCurrentA, 1)} A` },
      { label: "Intensidad para el cable (125 %)", value: `${formatNumber(connection.designCurrentA, 1)} A` },
      { label: "Caída en voltios", value: `${formatNumber(connection.dropV, 2)} V` },
      ...(connection.minimumSectionMm2 !== null
        ? [{ label: "Sección mínima por caída", value: `${formatCompact(connection.minimumSectionMm2)} mm²` }]
        : []),
    ];
    // La sección propuesta cumple la caída y además aguanta la intensidad en tubo
    const suggested = connection.suggestedSectionMm2;
    if (suggested !== null && sectionMm2 !== null && suggested > sectionMm2) {
      const text = formatCompact(suggested);
      recommendation = {
        text: `Con ${text} mm² la caída no pasa del 1,5 % y el cable aguanta la intensidad en tubo.`,
        actionLabel: `Usar ${text} mm²`,
        onAction: () => setSection(text),
      };
    }
  }

  const result = view === "energy" ? energy : connection;

  return (
    <CalculatorWorkspace
      inputs={[view, energyParsed.data, inverterParsed.data]}
      form={
        <>
          <SegmentedField label="Qué quieres calcular" options={viewOptions} value={view} onChange={setView} />

          <SelectField
            label="Modalidad de autoconsumo"
            options={modeOptions}
            value={mode}
            onChange={setMode}
            hint="Sin excedentes, lo que sobra se recorta. Con compensación, se descuenta en la factura cada mes."
          />

          {view === "energy" ? (
            <>
              <div className="grid gap-5 sm:grid-cols-2">
                <NumberField
                  label="Consumo anual"
                  unit="kWh"
                  value={consumption}
                  onChange={setConsumption}
                  help="Suma el consumo de las facturas de un año completo (o mira el total en la web de la distribuidora)."
                  warning={notPositive(consumptionKWh)}
                />
                <NumberField
                  label="Consumo con sol"
                  unit="%"
                  value={daytimeShare}
                  onChange={setDaytimeShare}
                  help="Qué parte del consumo se hace en horas de sol. La curva horaria de la distribuidora lo da exacto."
                  warning={share !== null && (share < 0 || share > 100) ? "Tiene que estar entre 0 y 100." : undefined}
                  suggestions={["30", "40", "50", "60"]}
                  suggestionsLabel="Repartos de ejemplo"
                />
                <NumberField
                  label="Potencia de los paneles"
                  unit="kWp"
                  value={peak}
                  onChange={setPeak}
                  help="Potencia pico total de los módulos (suma de los vatios pico de cada panel)."
                  warning={notPositive(peakKWp)}
                />
                <NumberField
                  label="Producción por kWp"
                  unit="kWh/kWp"
                  value={specificYield}
                  onChange={setSpecificYield}
                  help="Energía al año de 1 kWp en ese tejado, con pérdidas. Sácala de PVGIS (gratis, de la Comisión Europea) con la ubicación, inclinación y orientación. 1.500 es solo un ejemplo."
                  warning={notPositive(yieldValue)}
                />
              </div>

              <fieldset className="grid min-w-0 gap-5">
                <legend className="mb-1.5 text-[0.9375rem] font-medium text-foreground">Batería</legend>
                <div className="grid gap-5 sm:grid-cols-3">
                  <NumberField
                    label="Capacidad"
                    unit="kWh"
                    value={batteryCapacity}
                    onChange={setBatteryCapacity}
                    help="Capacidad nominal de la batería. Pon 0 si no lleva batería."
                    warning={notNegative(capacity)}
                    suggestions={["0", "5", "10"]}
                    suggestionsLabel="Capacidades de ejemplo"
                  />
                  <NumberField
                    label="Descarga útil"
                    unit="%"
                    value={depthOfDischarge}
                    onChange={setDepthOfDischarge}
                    help="Profundidad de descarga que permite el fabricante (DoD). Está en la ficha técnica."
                    warning={notPercent(dod)}
                  />
                  <NumberField
                    label="Rendimiento"
                    unit="%"
                    value={efficiency}
                    onChange={setEfficiency}
                    help="Rendimiento de ida y vuelta: de cada 100 kWh que entran, cuántos salen. Está en la ficha técnica."
                    warning={notPercent(eta)}
                  />
                </div>
              </fieldset>

              <fieldset className="grid min-w-0 gap-5">
                <legend className="mb-1.5 text-[0.9375rem] font-medium text-foreground">Precios (opcional, para el ahorro)</legend>
                <div className="grid gap-5 sm:grid-cols-2">
                  <NumberField
                    label="Precio de la energía comprada"
                    unit="€/kWh"
                    value={energyPrice}
                    onChange={setEnergyPrice}
                    placeholder="Ej.: 0,15"
                    help="Término de energía de la factura, con peajes y cargos, sin la potencia. Si tienes discriminación horaria, usa una media."
                    warning={notNegative(optional(energyPrice))}
                  />
                  {mode !== "noSurplus" ? (
                    <NumberField
                      label="Precio de los excedentes"
                      unit="€/kWh"
                      value={surplusPrice}
                      onChange={setSurplusPrice}
                      placeholder="Ej.: 0,06"
                      help="Lo que paga la comercializadora por cada kWh vertido (compensación) o el precio de venta."
                      warning={notNegative(optional(surplusPrice))}
                    />
                  ) : null}
                  <NumberField
                    label="Coste de paneles e inversor"
                    unit="€"
                    value={pvCost}
                    onChange={setPvCost}
                    placeholder="Presupuesto"
                    help="Coste instalado sin la batería. Sirve para calcular el retorno."
                    warning={notNegative(optional(pvCost))}
                  />
                  <NumberField
                    label="Coste de la batería"
                    unit="€"
                    value={batteryCost}
                    onChange={setBatteryCost}
                    placeholder="Presupuesto"
                    help="Coste instalado de la batería. Sirve para ver si compensa por sí sola."
                    warning={notNegative(optional(batteryCost))}
                  />
                </div>
              </fieldset>
            </>
          ) : (
            <>
              <NumberField
                label="Potencia del inversor"
                unit="kW"
                value={inverterPower}
                onChange={setInverterPower}
                help="Potencia máxima de salida del inversor (o suma de inversores). Es la potencia instalada a efectos legales, no la de los paneles."
                warning={notPositive(inverterKW)}
              />
              <SegmentedField label="Conexión del inversor" options={lineOptions} value={lineType} onChange={setLineType} />
              <SegmentedField label="Suministro de la vivienda o local" options={lineOptions} value={supplyType} onChange={setSupplyType} />
              <div className="grid gap-5 sm:grid-cols-2">
                <NumberField
                  label="Longitud hasta el cuadro"
                  unit="m"
                  value={length}
                  onChange={setLength}
                  help="Del inversor al punto de conexión con la instalación interior o con la red (solo ida)."
                  warning={notPositive(lengthM)}
                />
                <NumberField
                  label="Sección"
                  unit="mm²"
                  value={section}
                  onChange={setSection}
                  help="Sección del conductor de fase de la salida de alterna del inversor."
                  warning={notPositive(sectionMm2)}
                  suggestions={["2,5", "4", "6", "10", "16"]}
                  suggestionsLabel="Secciones habituales en mm²"
                />
              </div>
              <NumberField
                label="Factor de potencia (cos φ)"
                unit=""
                value={powerFactor}
                onChange={setPowerFactor}
                help="Los inversores suelen trabajar con cos φ = 1. Cámbialo solo si el inversor está configurado con otro."
                warning={cos !== null && (cos <= 0 || cos > 1) ? "El cos φ tiene que estar entre 0 y 1." : undefined}
              />
              <SegmentedField label="Material del conductor" options={materialOptions} value={material} onChange={setMaterial} />
              <SegmentedField label="Aislamiento" options={insulationOptions} value={insulation} onChange={setInsulation} />
              {mode !== "noSurplus" ? (
                <ToggleField
                  label="Suelo urbanizado"
                  detail="Con las dotaciones y servicios de la legislación urbanística (RD 244/2019, art. 7)"
                  checked={urbanLand}
                  onChange={setUrbanLand}
                />
              ) : null}
            </>
          )}
        </>
      }
      detailTitle={view === "energy" ? "Con y sin batería" : "Qué le aplica"}
      detail={
        view === "energy" && energy ? (
          <DataTable
            caption="Balance de un año sin batería y con la batería indicada"
            columns={comparisonColumns}
            rows={comparisonRows(energy.withoutBattery, energy.withBattery)}
          />
        ) : view === "inverter" && connection ? (
          <DataTable
            caption="Requisitos y trámites según la potencia y la modalidad"
            columns={checkColumns}
            rows={connection.checks.map((check) => ({
              key: check.key,
              cells: [
                <span key="topic" className="block">
                  {check.topic}
                  <span className="mt-0.5 block text-[0.8125rem] leading-snug font-normal text-muted-foreground sm:hidden">
                    {check.reference}
                  </span>
                </span>,
                <span key="verdict" className="block">
                  <span className={cn("font-semibold", toneStyles[check.tone])}>{check.verdict}</span>
                  <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted-foreground">{check.detail}</span>
                </span>,
                <span key="ref" className="text-[0.8125rem] text-muted-foreground">
                  {check.reference}
                </span>,
              ],
            }))}
          />
        ) : null
      }
      result={
        <ResultPanel
          result={result}
          secondary={secondary}
          recommendation={recommendation}
          emptyMessage="Revisa los datos: hay algún campo vacío o con un valor que no es válido."
        />
      }
    />
  );
}
