"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { AddButton, IconButton } from "@/components/calculadora/list-buttons";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel, type SecondaryValue } from "@/components/calculadora/result-panel";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { ToggleField, ToggleGroup } from "@/components/calculadora/toggle-field";
import { POWER_UNITS, usePowerField } from "@/components/calculadora/use-power-field";
import { GRADE_CONDITION_LABELS, type GradeChecklist, type GradeCondition } from "@/lib/calc/grado-electrificacion";
import { calculateLoadForecast, loadForecastInputSchema, type WorkplaceKind } from "@/lib/calc/prevision-cargas";
import {
  buildingFeederLinks,
  DWELLING_CIRCUITS_PATH,
  dwellingFeederLinks,
  forecastToCircuitsQuery,
  premisesFeederLinks,
} from "@/lib/enlaces/encadenar";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { BUILDING_EV_FORECAST, EV_SIMULTANEITY } from "@/lib/normativa/itc-bt-52";
import { COMMERCIAL_LOAD, ELECTRIFICATION_MIN_POWER_W, GARAGE_LOAD, INDUSTRIAL_LOAD } from "@/lib/normativa/rebt";

type Mode = "dwelling" | "building" | "workplace";
type Ventilation = "natural" | "forced";

const modeOptions = [
  { value: "dwelling", label: "Una vivienda" },
  { value: "building", label: "Edificio de viviendas" },
  { value: "workplace", label: "Oficinas o naves" },
] as const;

const workplaceOptions = [
  { value: "offices", label: "Comercial u oficinas", detail: `${COMMERCIAL_LOAD.wPerM2} W/m²` },
  { value: "industrial", label: "Industrias", detail: `${INDUSTRIAL_LOAD.wPerM2} W/m²` },
] as const;

const ventilationOptions = [
  { value: "natural", label: "Natural", detail: `${GARAGE_LOAD.naturalVentilationWPerM2} W/m²` },
  { value: "forced", label: "Forzada", detail: `${GARAGE_LOAD.forcedVentilationWPerM2} W/m²` },
] as const;

const conditions = Object.keys(GRADE_CONDITION_LABELS) as GradeCondition[];

const emptyChecklist: GradeChecklist = {
  largeSurface: false,
  manyLightPoints: false,
  manyGeneralSockets: false,
  manyWetSockets: false,
  electricHeating: false,
  airConditioning: false,
  dryer: false,
  automation: false,
  evCharging: false,
};

const MUST_BE_POSITIVE = "Tiene que ser mayor que cero.";
const MUST_BE_COUNT = "Tiene que ser un número entero, sin decimales.";

const watts = (value: number) => `${formatCompact(value, 1)} W`;

interface SurfaceItem {
  id: number;
  surface: string;
}

/** Lista de locales con su superficie, con botones para añadir y quitar. */
function SurfaceList({ items, noun, help, onChange }: { items: SurfaceItem[]; noun: string; help: string; onChange: (items: SurfaceItem[]) => void }) {
  const lower = noun.toLowerCase();
  return (
    <div className="grid gap-3">
      {items.map((item, index) => {
        const surface = parseDecimal(item.surface);
        return (
          <div key={item.id} className="flex items-start gap-2">
            <NumberField
              className="min-w-0 flex-1"
              label={`${noun} ${index + 1}`}
              unit="m²"
              value={item.surface}
              onChange={(value) => onChange(items.map((entry) => (entry.id === item.id ? { ...entry, surface: value } : entry)))}
              help={help}
              warning={
                item.surface.trim() === ""
                  ? `Escribe la superficie o quita el ${lower}.`
                  : surface !== null && surface <= 0
                    ? MUST_BE_POSITIVE
                    : undefined
              }
            />
            <IconButton
              label={`Quitar el ${lower} ${index + 1}`}
              className="mt-9 h-[3.25rem]"
              onClick={() => onChange(items.filter((entry) => entry.id !== item.id))}
            />
          </div>
        );
      })}
      <AddButton onClick={() => onChange([...items, { id: Math.max(0, ...items.map((entry) => entry.id)) + 1, surface: "" }])}>
        Añadir {lower}
      </AddButton>
    </div>
  );
}

/** Calculadora E4 · Previsión de cargas. El resultado se recalcula al escribir. */
export function LoadForecastCalculator() {
  const [mode, setMode] = useState<Mode>("dwelling");

  // ----- Una vivienda -----
  const [checklist, setChecklist] = useState<GradeChecklist>(emptyChecklist);
  const planned = usePowerField("");

  // ----- Un edificio (valores de ejemplo para que haya resultado al abrir) -----
  const [basicDwellings, setBasicDwellings] = useState("12");
  const [highDwellings, setHighDwellings] = useState("4");
  const basicPower = usePowerField(String(ELECTRIFICATION_MIN_POWER_W.basic));
  const highPower = usePowerField(String(ELECTRIFICATION_MIN_POWER_W.high));
  const services = usePowerField("15000");
  const [premises, setPremises] = useState<SurfaceItem[]>([
    { id: 1, surface: "80" },
    { id: 2, surface: "20" },
  ]);
  const [garageSurface, setGarageSurface] = useState("300");
  const [garageVentilation, setGarageVentilation] = useState<Ventilation>("forced");
  const [nightTariff, setNightTariff] = useState(false);
  const [evSpaces, setEvSpaces] = useState("");
  const evStations = usePowerField("");
  const [evSpl, setEvSpl] = useState(false);

  // ----- Oficinas o naves -----
  const [workplaceKind, setWorkplaceKind] = useState<WorkplaceKind>("offices");
  const [units, setUnits] = useState<SurfaceItem[]>([
    { id: 1, surface: "120" },
    { id: 2, surface: "30" },
  ]);
  const unitServices = usePowerField("");

  const basicCount = parseDecimal(basicDwellings);
  const highCount = parseDecimal(highDwellings);
  const garageM2 = parseDecimal(garageSurface);
  const spaces = parseDecimal(evSpaces);
  const plannedEmpty = planned.text.trim() === "";

  const raw =
    mode === "dwelling"
      ? {
          mode,
          checklist,
          // Campo vacío = potencia mínima; un texto que no es un número invalida el cálculo
          plannedPowerW: plannedEmpty ? null : (planned.watts ?? Number.NaN),
        }
      : mode === "workplace"
        ? {
            mode,
            kind: workplaceKind,
            surfacesM2: units.map((item) => parseDecimal(item.surface)),
            commonServicesW: unitServices.text.trim() === "" ? 0 : unitServices.watts,
          }
        : {
            mode,
            basicDwellings: basicCount,
            highDwellings: highCount,
            basicPowerW: basicPower.watts,
            highPowerW: highPower.watts,
            commonServicesW: services.text.trim() === "" ? 0 : services.watts,
            premisesSurfacesM2: premises.map((item) => parseDecimal(item.surface)),
            garageSurfaceM2: garageSurface.trim() === "" ? 0 : garageM2,
            garageVentilation,
            nightTariff,
            evSpaces: evSpaces.trim() === "" ? 0 : spaces,
            // Campo vacío = no se sabe; un texto que no es un número invalida el cálculo
            evStationsPowerW: evStations.text.trim() === "" ? 0 : (evStations.watts ?? Number.NaN),
            evSpl,
          };
  const parsed = loadForecastInputSchema.safeParse(raw);
  const result = parsed.success ? calculateLoadForecast(parsed.data) : null;

  const secondary: SecondaryValue[] = [];
  if (result?.mode === "dwelling") {
    secondary.push(
      { label: "Grado de electrificación", value: result.gradeName },
      { label: "Potencia mínima de ese grado", value: watts(result.minPowerW) },
      { label: "Intensidad a 230 V", value: `${formatNumber(result.currentA, 1)} A` },
    );
  } else if (result?.mode === "building") {
    if (result.dwellings > 0) {
      secondary.push(
        { label: `Viviendas (${result.dwellings})`, value: watts(result.dwellingsLoadW) },
        { label: "Coeficiente de simultaneidad", value: formatCompact(result.simultaneity) },
      );
    }
    secondary.push(
      { label: "Servicios generales", value: watts(result.commonServicesW) },
      { label: "Locales y oficinas", value: watts(result.premisesLoadW) },
      { label: "Garaje", value: watts(result.garageLoadW) },
    );
    if (result.evLoadW > 0) secondary.push({ label: result.evIsMinimum ? "Recarga de vehículos (la mínima)" : "Recarga de vehículos", value: watts(result.evLoadW) });
  } else if (result?.mode === "workplace") {
    secondary.push(
      { label: `${workplaceKind === "industrial" ? "Naves y locales" : "Locales y oficinas"} (${result.premises})`, value: watts(result.premisesLoadW) },
      { label: "Servicios comunes", value: watts(result.commonServicesW) },
    );
  }

  const workplaceLoad = workplaceKind === "industrial" ? INDUSTRIAL_LOAD : COMMERCIAL_LOAD;
  const notPositive = (value: number | null) => (value !== null && value <= 0 ? MUST_BE_POSITIVE : undefined);
  const notCount = (value: number | null) =>
    value !== null && (value < 0 || !Number.isInteger(value)) ? MUST_BE_COUNT : undefined;

  // Siguiente paso: los datos de la previsión pasan a las otras calculadoras.
  const nextSteps: Array<{ href: string; label: string; detail: string }> = [];
  if (result?.mode === "dwelling") {
    const feeder = dwellingFeederLinks(result.powerW);
    nextSteps.push(
      {
        href: `${DWELLING_CIRCUITS_PATH}?${forecastToCircuitsQuery(checklist)}`,
        label: "Diseñar los circuitos de la vivienda",
        detail: "Con los equipos que has marcado",
      },
      {
        href: feeder.section,
        label: "Sección de la derivación individual",
        detail: `Con ${watts(result.powerW)} a 230 V`,
      },
      {
        href: feeder.voltageDrop,
        label: "Caída de tensión de la derivación individual",
        detail: `Con ${watts(result.powerW)} a 230 V`,
      },
    );
  } else if (result?.mode === "building" && result.totalW > 0) {
    const feeder = buildingFeederLinks(result.totalW);
    nextSteps.push(
      {
        href: feeder.section,
        label: "Sección de la línea general de alimentación",
        detail: `Con ${watts(result.totalW)} en trifásica`,
      },
      {
        href: feeder.voltageDrop,
        label: "Caída de tensión de la línea general de alimentación",
        detail: `Con ${watts(result.totalW)} en trifásica`,
      },
    );
  } else if (result?.mode === "workplace" && result.totalW > 0) {
    // Con un solo local no hay línea general: la derivación individual sale de su contador
    const single = result.premises === 1;
    const feeder = single ? premisesFeederLinks(result.totalW) : buildingFeederLinks(result.totalW);
    const line = single ? "la derivación individual" : "la línea general de alimentación";
    nextSteps.push(
      { href: feeder.section, label: `Sección de ${line}`, detail: `Con ${watts(result.totalW)} en trifásica` },
      { href: feeder.voltageDrop, label: `Caída de tensión de ${line}`, detail: `Con ${watts(result.totalW)} en trifásica` },
    );
  }

  return (
    <CalculatorWorkspace
      inputs={parsed.data}
      detailTitle="Siguiente paso"
      detail={
        nextSteps.length > 0 ? (
          <>
            <ul className="grid gap-2">
              {nextSteps.map((step) => (
                <li key={step.label}>
                  <Link
                    href={step.href}
                    className="flex min-h-12 items-center justify-between gap-3 rounded-control border-[1.5px] border-input bg-card px-4 py-2.5 transition-colors hover:bg-muted"
                  >
                    <span className="min-w-0">
                      <span className="block text-[0.9375rem] font-semibold text-foreground">{step.label}</span>
                      <span className="block text-[0.8125rem] text-muted-foreground">{step.detail}</span>
                    </span>
                    <ArrowRight aria-hidden className="size-5 shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm leading-snug text-muted-foreground">
              Se abren con la potencia y el tramo ya puestos. Comprueba el tramo (contadores concentrados o no) y
              escribe la longitud de la línea.
            </p>
          </>
        ) : undefined
      }
      form={
        <>
          <SegmentedField label="Qué quieres calcular" options={modeOptions} value={mode} onChange={setMode} />

          {mode === "dwelling" ? (
            <>
              <ToggleGroup label="Marca lo que se cumple en la vivienda">
                {conditions.map((condition) => (
                  <ToggleField
                    key={condition}
                    label={GRADE_CONDITION_LABELS[condition]}
                    checked={checklist[condition]}
                    onChange={(checked) => setChecklist((current) => ({ ...current, [condition]: checked }))}
                  />
                ))}
              </ToggleGroup>
              <p className="-mt-2 text-sm leading-snug text-muted-foreground">
                Con una sola condición marcada, la electrificación pasa a ser elevada.
              </p>

              <NumberField
                label="Potencia que prevé el promotor (opcional)"
                unit={planned.unit}
                unitOptions={POWER_UNITS}
                onUnitChange={planned.changeUnit}
                value={planned.text}
                onChange={planned.setText}
                placeholder="Mínima"
                help="Déjalo vacío para usar la potencia mínima del grado. Si el promotor prevé más potencia, escríbela."
                warning={notPositive(planned.value)}
              />
            </>
          ) : mode === "workplace" ? (
            <>
              <SegmentedField label="Clase de edificio" options={workplaceOptions} value={workplaceKind} onChange={setWorkplaceKind} />
              <fieldset className="min-w-0">
                <legend className="mb-1.5 text-[0.9375rem] font-medium text-foreground">
                  {workplaceKind === "industrial" ? "Naves y locales industriales" : "Locales y oficinas"}
                </legend>
                <p className="mb-3 text-sm leading-snug text-muted-foreground">
                  Una fila por local, con su superficie. Se prevén {workplaceLoad.wPerM2} W/m², con un mínimo de{" "}
                  {watts(workplaceLoad.minPerPremisesW)} por local.
                </p>
                <SurfaceList
                  items={units}
                  noun="Local"
                  help="Superficie en metros cuadrados. Si tiene varias plantas, suma las de todas."
                  onChange={setUnits}
                />
              </fieldset>
              <NumberField
                label="Servicios comunes del edificio (opcional)"
                unit={unitServices.unit}
                unitOptions={POWER_UNITS}
                onUnitChange={unitServices.changeUnit}
                value={unitServices.text}
                onChange={unitServices.setText}
                placeholder="0"
                help="Suma de las potencias de ascensores, alumbrado común, climatización central y demás servicios. Se cuenta entera."
                warning={unitServices.value !== null && unitServices.value < 0 ? "No puede ser negativa." : undefined}
              />
            </>
          ) : (
            <>
              <div className="grid gap-5 sm:grid-cols-2">
                <NumberField
                  label="Viviendas de grado básico"
                  unit="uds"
                  value={basicDwellings}
                  onChange={setBasicDwellings}
                  help="Número de viviendas con electrificación básica."
                  warning={notCount(basicCount)}
                />
                <NumberField
                  label="Viviendas de grado elevado"
                  unit="uds"
                  value={highDwellings}
                  onChange={setHighDwellings}
                  help="Número de viviendas con electrificación elevada."
                  warning={notCount(highCount)}
                />
                <NumberField
                  label="Potencia por vivienda básica"
                  unit={basicPower.unit}
                  unitOptions={POWER_UNITS}
                  onUnitChange={basicPower.changeUnit}
                  value={basicPower.text}
                  onChange={basicPower.setText}
                  help={`Potencia prevista en cada vivienda de grado básico. Como mínimo, ${watts(ELECTRIFICATION_MIN_POWER_W.basic)}.`}
                  warning={notPositive(basicPower.value)}
                />
                <NumberField
                  label="Potencia por vivienda elevada"
                  unit={highPower.unit}
                  unitOptions={POWER_UNITS}
                  onUnitChange={highPower.changeUnit}
                  value={highPower.text}
                  onChange={highPower.setText}
                  help={`Potencia prevista en cada vivienda de grado elevado. Como mínimo, ${watts(ELECTRIFICATION_MIN_POWER_W.high)}.`}
                  warning={notPositive(highPower.value)}
                />
              </div>

              <NumberField
                label="Servicios generales"
                unit={services.unit}
                unitOptions={POWER_UNITS}
                onUnitChange={services.changeUnit}
                value={services.text}
                onChange={services.setText}
                help="Suma de las potencias de ascensores, alumbrado de zonas comunes, grupos de presión, telecomunicaciones y demás servicios del edificio. Se cuenta entera, sin reducción."
                warning={services.value !== null && services.value < 0 ? "No puede ser negativa." : undefined}
              />

              <fieldset className="min-w-0">
                <legend className="mb-1.5 text-[0.9375rem] font-medium text-foreground">Locales comerciales y oficinas</legend>
                <p className="mb-3 text-sm leading-snug text-muted-foreground">
                  Una fila por local, con su superficie. Se prevén {COMMERCIAL_LOAD.wPerM2} W/m², con un mínimo de{" "}
                  {watts(COMMERCIAL_LOAD.minPerPremisesW)} por local.
                </p>
                <SurfaceList
                  items={premises}
                  noun="Local"
                  help="Superficie del local u oficina, en metros cuadrados. Si tiene varias plantas, suma las de todas."
                  onChange={setPremises}
                />
              </fieldset>

              <NumberField
                label="Superficie del garaje"
                unit="m²"
                value={garageSurface}
                onChange={setGarageSurface}
                help={`Si tiene varias plantas, suma las de todas. Déjalo vacío o en 0 si el edificio no tiene garaje. El mínimo que se prevé para un garaje es de ${watts(GARAGE_LOAD.minW)}.`}
                warning={garageM2 !== null && garageM2 < 0 ? "No puede ser negativa." : undefined}
              />

              {garageM2 !== null && garageM2 > 0 ? (
                <SegmentedField
                  label="Ventilación del garaje"
                  options={ventilationOptions}
                  value={garageVentilation}
                  onChange={setGarageVentilation}
                />
              ) : null}

              <NumberField
                label="Plazas del garaje, para sumar la recarga"
                unit="plazas"
                value={evSpaces}
                onChange={setEvSpaces}
                placeholder="0"
                help={`Todas las plazas construidas, tengan o no punto de recarga. Se prevén ${watts(BUILDING_EV_FORECAST.powerPerSpaceW)} por el ${formatCompact(BUILDING_EV_FORECAST.shareOfSpaces * 100)} % de las plazas, como mínimo (ITC-BT-10, apdo. 5.2). Ese mínimo es para edificios nuevos: déjalo vacío si el edificio ya está construido.`}
                warning={notCount(spaces)}
              />
              <NumberField
                label="Potencia de las estaciones de recarga (opcional)"
                unit={evStations.unit}
                unitOptions={POWER_UNITS}
                onUnitChange={evStations.changeUnit}
                value={evStations.text}
                onChange={evStations.setText}
                placeholder="Sin indicar"
                help="La suma de todas las que se van a instalar. Si pasa de la mínima por plazas, cuenta esta (ITC-BT-52, apdo. 4.1)."
                warning={evStations.value !== null && evStations.value < 0 ? "No puede ser negativa." : undefined}
              />
              {(spaces !== null && spaces > 0) || (evStations.watts !== null && evStations.watts > 0) ? (
                <ToggleField
                  label="Con sistema de protección de la línea general (SPL)"
                  detail={`En los esquemas colectivos, la recarga cuenta solo un ${formatCompact(EV_SIMULTANEITY.collectiveWithSpl * 100)} %`}
                  checked={evSpl}
                  onChange={setEvSpl}
                />
              ) : null}

              <ToggleField
                label="Previsto para tarifa nocturna"
                detail="Las viviendas se suman sin coeficiente de simultaneidad"
                checked={nightTariff}
                onChange={setNightTariff}
              />
            </>
          )}
        </>
      }
      result={
        <ResultPanel
          result={result}
          secondary={secondary}
          emptyMessage={
            mode === "dwelling"
              ? "Revisa la potencia prevista: no es un valor válido."
              : "Revisa los datos: hay algún campo vacío o con un valor que no es válido."
          }
        />
      }
    />
  );
}
