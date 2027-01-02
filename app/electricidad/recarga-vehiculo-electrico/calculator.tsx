"use client";

import { useState } from "react";
import { CircleCheck, CircleX, Wrench } from "lucide-react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { fieldIssue } from "@/components/calculadora/field-issue";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel, type SecondaryValue } from "@/components/calculadora/result-panel";
import { ToMemoriaButton, TO_MEMORIA_HINT } from "@/components/documentos/llevar-a-memoria";
import { evChargingHandoff } from "@/lib/documentos/traer";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { ToggleField } from "@/components/calculadora/toggle-field";
import { POWER_UNITS, usePowerField } from "@/components/calculadora/use-power-field";
import {
  calculateEvCharging,
  defaultStationSupply,
  evChargingInputSchema,
  SCHEME_NAMES,
  type BuildingEvScheme,
  type EvCheck,
  buildingEvSchema,
  dwellingEvSchema,
} from "@/lib/calc/recarga-ve";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { COLLECTIVE_EV_STEPS, EV_MIN_SECTION_MM2, REFERENCE_STATION_POWER_W } from "@/lib/normativa/itc-bt-52";
import { ELECTRIFICATION_MIN_POWER_W, INSULATION_MAX_TEMPERATURE } from "@/lib/normativa/rebt";
import { cn } from "@/lib/utils";

type Mode = "dwelling" | "building";
type Supply = "singlePhase" | "threePhase";
type Insulation = "PVC" | "XLPE";

const modeOptions = [
  { value: "dwelling", label: "Vivienda unifamiliar", detail: "Circuito C13" },
  { value: "building", label: "Garaje de edificio", detail: "Propiedad horizontal" },
] as const;

const buildingOptions = [
  { value: "new", label: "Nuevo", detail: "Con previsión mínima" },
  { value: "existing", label: "Existente", detail: "Lo que se instala" },
] as const;

const supplyOptions = [
  { value: "singlePhase", label: "Monofásico", detail: "230 V" },
  { value: "threePhase", label: "Trifásico", detail: "400 V" },
] as const;

const insulationOptions = [
  { value: "PVC", label: "PVC", detail: `${INSULATION_MAX_TEMPERATURE.PVC} °C` },
  { value: "XLPE", label: "XLPE / EPR", detail: `${INSULATION_MAX_TEMPERATURE.XLPE} °C` },
] as const;

const schemeOptions = (Object.keys(SCHEME_NAMES) as BuildingEvScheme[]).map((value) => ({
  value,
  label: SCHEME_NAMES[value],
}));

const breakerOptions = COLLECTIVE_EV_STEPS.map((step) => ({
  value: String(step.breakerA),
  label: `${step.breakerA} A · ${formatCompact(step.powerW)} W · hasta ${step.maxStations} estaciones`,
}));

/** Potencias de cargador habituales (escalones de la tabla 1 y 2). */
const STATION_SUGGESTIONS = ["2300", "3680", "7360", "11085", "22170"];
const SECTION_SUGGESTIONS = ["2,5", "4", "6", "10", "16"];

const MUST_BE_POSITIVE = "Tiene que ser mayor que cero.";
const MUST_BE_COUNT = "Tiene que ser un número entero, sin decimales.";

const watts = (value: number) => `${formatCompact(value, 1)} W`;
const kw = (value: number) => `${formatNumber(value / 1000, 2)} kW`;

/** Lista de "Qué pide la norma": comprobaciones con su resultado y requisitos que hay que montar. */
function ChecksList({ checks }: { checks: EvCheck[] }) {
  return (
    <ul className="grid gap-3">
      {checks.map((check) => {
        const Icon = check.ok === null ? Wrench : check.ok ? CircleCheck : CircleX;
        return (
          <li key={check.code} className="flex gap-3">
            <Icon
              aria-hidden
              className={cn(
                "mt-0.5 size-5 shrink-0",
                check.ok === null ? "text-muted-foreground" : check.ok ? "text-ok-text" : "text-bad-text",
              )}
            />
            <span className="min-w-0 text-[0.9375rem] leading-snug">
              <span className="sr-only">{check.ok === null ? "Requisito: " : check.ok ? "Cumple: " : "No cumple: "}</span>
              {check.label}
              <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">{check.reference}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Calculadora E10 · Recarga de vehículo eléctrico. El resultado se recalcula al escribir. */
export function EvChargingCalculator() {
  const [mode, setMode] = useState<Mode>("dwelling");

  // ----- Vivienda unifamiliar (wallbox de 7,4 kW habitual al abrir) -----
  const [supply, setSupply] = useState<Supply>("singlePhase");
  const station = usePowerField("7360");
  const [stations, setStations] = useState("1");
  // Monofásico o trifásico según su potencia, hasta que se elija a mano
  const [stationSupply, setStationSupply] = useState<Supply | null>(null);
  const dwellingPower = usePowerField(String(ELECTRIFICATION_MIN_POWER_W.high));
  const supplyLimit = usePowerField("");
  const [checkCable, setCheckCable] = useState(true);
  const [length, setLength] = useState("15");
  const [section, setSection] = useState("6");
  const [insulation, setInsulation] = useState<Insulation>("PVC");

  // ----- Garaje de edificio -----
  const [building, setBuilding] = useState<"new" | "existing">("new");
  const [spaces, setSpaces] = useState("40");
  const [unassigned, setUnassigned] = useState("4");
  const [scheme, setScheme] = useState<BuildingEvScheme>("collective-spl");
  const plannedEv = usePowerField("");
  const rest = usePowerField("");
  const [toInstall, setToInstall] = useState("0");
  const buildingStation = usePowerField(String(REFERENCE_STATION_POWER_W));
  const [breaker, setBreaker] = useState("32");
  const lgaLimit = usePowerField("");

  const stationWatts = mode === "dwelling" ? station.watts : buildingStation.watts;
  const stationSupplyValue: Supply = stationSupply ?? defaultStationSupply(stationWatts ?? REFERENCE_STATION_POWER_W);

  const stationsCount = parseDecimal(stations);
  const lengthM = parseDecimal(length);
  const sectionMm2 = parseDecimal(section);
  const spacesCount = parseDecimal(spaces);
  const unassignedCount = parseDecimal(unassigned);
  const toInstallCount = parseDecimal(toInstall);

  /** Campo opcional: vacío = `null`; un texto que no es un número invalida el cálculo. */
  const optional = (field: { text: string; watts: number | null }) =>
    field.text.trim() === "" ? null : (field.watts ?? Number.NaN);

  const raw =
    mode === "dwelling"
      ? {
          mode,
          supply,
          stationPowerW: station.watts,
          stationSupply: supply === "threePhase" ? stationSupplyValue : undefined,
          stations: stationsCount,
          dwellingPowerW: dwellingPower.text.trim() === "" ? 0 : dwellingPower.watts,
          supplyLimitW: optional(supplyLimit),
          cable: checkCable ? { lengthM, sectionMm2, material: "copper", insulation } : null,
        }
      : {
          mode,
          existingBuilding: building === "existing",
          spaces: spacesCount,
          unassignedSpaces: unassigned.trim() === "" ? 0 : unassignedCount,
          scheme,
          plannedEvPowerW: optional(plannedEv),
          restOfBuildingW: rest.text.trim() === "" ? 0 : rest.watts,
          stationsToInstall: toInstall.trim() === "" ? 0 : toInstallCount,
          stationPowerW: buildingStation.watts,
          stationSupply: stationSupplyValue,
          collectiveBreakerA: Number(breaker),
          lgaLimitW: optional(lgaLimit),
        };
  const parsed = evChargingInputSchema.safeParse(raw);
  /** Solo con el esquema del modo elegido: la unión de los dos no dice qué dato falla. */
  const checked = (raw.mode === "dwelling" ? dwellingEvSchema : buildingEvSchema).safeParse(raw);
  const result = parsed.success ? calculateEvCharging(parsed.data) : null;

  /** Lo único que falta es decir las estaciones, o la LGA y el resto del edificio para saber cuántas caben. */
  const needsStations = checked.error?.issues.every((issue) => issue.code === "custom" && issue.path[0] === "stationsToInstall") ?? false;

  const secondary: SecondaryValue[] = [];
  if (result?.mode === "dwelling") {
    secondary.push(
      {
        label: "Magnetotérmico del C13",
        value: result.breakerA !== null ? `${result.breakerA} A, curva C` : "Lo dimensiona el proyectista",
      },
      { label: "Intensidad del circuito", value: `${formatNumber(result.currentA, 1)} A` },
      { label: "Vivienda + recarga en la DI", value: kw(result.totalW) },
    );
    if (result.dropPercent !== null) {
      secondary.push({ label: "Caída de tensión (máx. 5 %)", value: `${formatNumber(result.dropPercent, 2)} %` });
    }
  } else if (result?.mode === "building") {
    if (result.evPowerW > 0) {
      secondary.push(
        { label: "Previsión de recarga (P5)", value: watts(result.evPowerW) },
        { label: "Recarga en la LGA", value: watts(result.evLoadW) },
      );
    }
    secondary.push(
      { label: "Factor de simultaneidad", value: formatCompact(result.simultaneity) },
      { label: "Módulos de reserva", value: String(result.reserveModules) },
    );
    if (result.collective) {
      secondary.push({
        label: "Circuitos colectivos",
        value: `${result.collective.circuits} de ${result.collective.step.breakerA} A (${result.collective.stationsPerCircuit} estaciones cada uno)`,
      });
    }
    if (result.maxStationsByLga !== null && result.evPowerW > 0) {
      secondary.push({ label: "Estaciones que caben en la LGA", value: String(result.maxStationsByLga) });
    }
  }

  const notPositive = (value: number | null) => (value !== null && value <= 0 ? MUST_BE_POSITIVE : undefined);
  const notCount = (value: number | null) =>
    value !== null && (value < 0 || !Number.isInteger(value)) ? MUST_BE_COUNT : undefined;
  const existing = building === "existing";
  const collectiveScheme = scheme === "collective" || scheme === "collective-spl" || scheme === "additional-4b";

  return (
    <CalculatorWorkspace
      inputs={parsed.data}
      form={
        <>
          <SegmentedField label="Dónde va la recarga" options={modeOptions} value={mode} onChange={setMode} />

          {mode === "dwelling" ? (
            <>
              <SegmentedField label="Alimentación del circuito" options={supplyOptions} value={supply} onChange={setSupply} />
              <div className="grid gap-5 sm:grid-cols-2">
                <NumberField
                  label="Potencia de cada cargador"
                  unit={station.unit}
                  unitOptions={POWER_UNITS}
                  onUnitChange={station.changeUnit}
                  value={station.text}
                  onChange={station.setText}
                  suggestions={station.unit === "W" ? STATION_SUGGESTIONS : undefined}
                  suggestionsLabel="Potencias habituales"
                  help="Potencia de la estación de recarga (wallbox o toma). Un wallbox de 32 A monofásico son 7.360 W."
                  warning={notPositive(station.value)}
                />
                <NumberField
                  label="Cargadores en el circuito"
                  unit="uds"
                  value={stations}
                  onChange={setStations}
                  help="En monofásico solo cabe 1 por circuito C13; en trifásico, hasta 8 de 3.680 W."
                  warning={notCount(stationsCount) ?? fieldIssue(checked, "stations")}
                />
              </div>
              {supply === "threePhase" ? (
                <SegmentedField label="Cada cargador es" options={supplyOptions} value={stationSupplyValue} onChange={setStationSupply} />
              ) : null}
              <NumberField
                label="Potencia prevista del resto de la vivienda"
                unit={dwellingPower.unit}
                unitOptions={POWER_UNITS}
                onUnitChange={dwellingPower.changeUnit}
                value={dwellingPower.text}
                onChange={dwellingPower.setText}
                help={`Con recarga, una vivienda unifamiliar nueva es de electrificación elevada: como mínimo ${watts(ELECTRIFICATION_MIN_POWER_W.high)}. La recarga se suma entera (simultaneidad 1).`}
                warning={dwellingPower.value !== null && dwellingPower.value < 0 ? "No puede ser negativa." : undefined}
              />
              <NumberField
                label="Potencia que admite la derivación individual (opcional)"
                unit={supplyLimit.unit}
                unitOptions={POWER_UNITS}
                onUnitChange={supplyLimit.changeUnit}
                value={supplyLimit.text}
                onChange={supplyLimit.setText}
                placeholder="Sin comprobar"
                help="Potencia máxima de la derivación individual (o la que se va a contratar). Si la escribes, se comprueba que aguanta la vivienda y la recarga a la vez."
                warning={notPositive(supplyLimit.value)}
              />

              <ToggleField
                label="Comprobar la caída de tensión del cable"
                detail="Máximo 5 % hasta el punto de recarga, cobre"
                checked={checkCable}
                onChange={setCheckCable}
              />
              {checkCable ? (
                <>
                  <div className="grid gap-5 sm:grid-cols-2">
                    <NumberField
                      label="Longitud del circuito"
                      unit="m"
                      value={length}
                      onChange={setLength}
                      help="Desde el cuadro hasta el punto de recarga, solo ida."
                      warning={notPositive(lengthM)}
                    />
                    <NumberField
                      label="Sección del cable"
                      unit="mm²"
                      value={section}
                      onChange={setSection}
                      suggestions={SECTION_SUGGESTIONS}
                      suggestionsLabel="Secciones habituales"
                      help={`Sección de cada conductor de cobre. Como mínimo ${formatCompact(EV_MIN_SECTION_MM2.copper)} mm².`}
                      warning={notPositive(sectionMm2)}
                    />
                  </div>
                  <SegmentedField label="Aislamiento" options={insulationOptions} value={insulation} onChange={setInsulation} />
                </>
              ) : null}
            </>
          ) : (
            <>
              <SegmentedField label="El edificio es" options={buildingOptions} value={building} onChange={setBuilding} />
              <div className="grid gap-5 sm:grid-cols-2">
                <NumberField
                  label="Plazas de aparcamiento"
                  unit="uds"
                  value={spaces}
                  onChange={setSpaces}
                  help={
                    existing
                      ? "Todas las plazas construidas del garaje. En un edificio existente no hay previsión mínima: cuentan las estaciones que se instalan."
                      : "Todas las plazas construidas del garaje. La previsión mínima es 3.680 W por el 10 % de ellas."
                  }
                  warning={notCount(spacesCount) ?? fieldIssue(checked, "spaces")}
                />
                <NumberField
                  label="Plazas sin vivienda asociada"
                  unit="uds"
                  value={unassigned}
                  onChange={setUnassigned}
                  help="Plazas que no van con ninguna vivienda. Sirven para los módulos de reserva de la centralización (20 %, mínimo 1)."
                  warning={
                    notCount(unassignedCount) ??
                    (unassignedCount !== null && spacesCount !== null && unassignedCount > spacesCount
                      ? "No pueden ser más que las plazas."
                      : undefined)
                  }
                />
              </div>
              <SelectField
                label="Esquema de instalación"
                options={schemeOptions}
                value={scheme}
                onChange={setScheme}
                hint="Con el esquema colectivo y SPL, la recarga cuenta un 30 % en la línea general de alimentación; en los demás, entera."
              />
              <NumberField
                label="Resto del edificio (opcional)"
                unit={rest.unit}
                unitOptions={POWER_UNITS}
                onUnitChange={rest.changeUnit}
                value={rest.text}
                onChange={rest.setText}
                placeholder="Sin sumar"
                help="Viviendas, servicios generales, locales y garaje sin la recarga (P1 + P2 + P3 + P4). Sale de la calculadora de previsión de cargas."
                warning={rest.value !== null && rest.value < 0 ? "No puede ser negativa." : undefined}
              />
              <NumberField
                label="Previsión del proyectista para la recarga (opcional)"
                unit={plannedEv.unit}
                unitOptions={POWER_UNITS}
                onUnitChange={plannedEv.changeUnit}
                value={plannedEv.text}
                onChange={plannedEv.setText}
                placeholder={existing ? "La suma" : "Mínima"}
                help={
                  existing
                    ? "Si se prevé más potencia de recarga que la de las estaciones de ahora, escríbela. Se usa la mayor de las dos."
                    : "Si se prevé más potencia de recarga que la mínima, escríbela. Se usa la mayor de las tres: esta, la mínima y la que suman las estaciones."
                }
                warning={notPositive(plannedEv.value)}
              />
              <div className="grid gap-5 sm:grid-cols-2">
                <NumberField
                  label="Estaciones a instalar ahora"
                  unit="uds"
                  value={toInstall}
                  onChange={setToInstall}
                  help={`${
                    existing
                      ? "Déjalo en 0 para saber cuántas caben en la línea general."
                      : "Déjalo en 0 si solo se hace la preinstalación."
                  } Su potencia cuenta entera en la previsión. Con esquema colectivo se calculan los circuitos.`}
                  warning={
                    notCount(toInstallCount) ??
                    fieldIssue(checked, "stationsToInstall") ??
                    (needsStations ? "Escribe cuántas. Para saber cuántas caben, rellena la LGA y el resto del edificio." : undefined)
                  }
                />
                <NumberField
                  label="Potencia de cada estación"
                  unit={buildingStation.unit}
                  unitOptions={POWER_UNITS}
                  onUnitChange={buildingStation.changeUnit}
                  value={buildingStation.text}
                  onChange={buildingStation.setText}
                  help="Las tablas de la norma suponen estaciones monofásicas de 3.680 W."
                  warning={notPositive(buildingStation.value)}
                />
              </div>
              {collectiveScheme ? (
                <SegmentedField label="Cada estación es" options={supplyOptions} value={stationSupplyValue} onChange={setStationSupply} />
              ) : null}
              {collectiveScheme ? (
                <SelectField
                  label="Circuito colectivo (tabla 2)"
                  options={breakerOptions}
                  value={breaker}
                  onChange={setBreaker}
                />
              ) : null}
              <NumberField
                label="Potencia que admite la LGA (opcional)"
                unit={lgaLimit.unit}
                unitOptions={POWER_UNITS}
                onUnitChange={lgaLimit.changeUnit}
                value={lgaLimit.text}
                onChange={lgaLimit.setText}
                placeholder="Sin comprobar"
                help="En edificios existentes, la norma pide calcular cuántas estaciones caben en la línea general de alimentación. Rellena también el resto del edificio."
                warning={notPositive(lgaLimit.value)}
              />
            </>
          )}
        </>
      }
      detailTitle="Qué pide la norma"
      detail={
        result ? (
          <>
            <ChecksList checks={result.checks} />
            <p className="mt-4 text-sm leading-snug text-muted-foreground">
              Verde: cumple. Rojo: no cumple. Llave: requisito que hay que montar, la calculadora no lo puede comprobar.
            </p>
          </>
        ) : (
          <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">Completa los datos para ver la lista.</p>
        )
      }
      result={
        <ResultPanel
          result={result}
          secondary={secondary}
          emptyMessage={
            needsStations
              ? "Escribe las estaciones que se instalan. Si quieres saber cuántas caben, déjalas en 0 y rellena la potencia que admite la LGA y la del resto del edificio."
              : "Revisa los datos: hay algún campo vacío o con un valor que no es válido."
          }
          extraAction={
            parsed.success && parsed.data.mode === "dwelling" && result?.mode === "dwelling" ? (
              <ToMemoriaButton
                handoff={() =>
                  parsed.success && parsed.data.mode === "dwelling" && result?.mode === "dwelling" ? evChargingHandoff(parsed.data, result) : null
                }
                label="Añadir el circuito de recarga a la memoria"
                hint={TO_MEMORIA_HINT}
              />
            ) : undefined
          }
        />
      }
    />
  );
}
