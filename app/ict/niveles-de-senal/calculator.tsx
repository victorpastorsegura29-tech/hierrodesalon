"use client";

import { useId, useRef, useState } from "react";
import { ChevronDown, Copy } from "lucide-react";
import { CalculatorWorkspace } from "@/components/calculadora/calculator-workspace";
import { DataTable } from "@/components/calculadora/data-table";
import { AddButton, IconButton } from "@/components/calculadora/list-buttons";
import { NumberField } from "@/components/calculadora/number-field";
import { ResultPanel, type Recommendation, type SecondaryValue } from "@/components/calculadora/result-panel";
import { statusMeta } from "@/components/calculadora/status";
import {
  calculateSignalLevels,
  floorSchema,
  MAX_FLOORS,
  signalLevelsInputSchema,
  type OutletLevel,
} from "@/lib/calc/niveles-senal";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { RTV_DEFAULT_FREQUENCIES_MHZ } from "@/lib/normativa/ict";
import { cn } from "@/lib/utils";

/** Datos de una planta tal cual los escribe el usuario. */
interface FloorState {
  id: number;
  name: string;
  trunk: string;
  tap: string;
  through: string;
  drop: string;
  pau: string;
  nearest: string;
  farthest: string;
  outlet: string;
}

type FloorField = Exclude<keyof FloorState, "id">;

// Red de ejemplo para que haya resultado al abrir. Los valores de cable,
// derivadores, PAU y tomas son orientativos: hay que cambiarlos por los del
// catálogo del fabricante.
const exampleFloors: FloorState[] = [
  { id: 1, name: "Planta 3", trunk: "6", tap: "20", through: "1,5", drop: "6", pau: "7,5", nearest: "4", farthest: "14", outlet: "1" },
  { id: 2, name: "Planta 2", trunk: "3", tap: "16", through: "1,5", drop: "6", pau: "7,5", nearest: "4", farthest: "14", outlet: "1" },
  { id: 3, name: "Planta 1", trunk: "3", tap: "12", through: "0", drop: "6", pau: "7,5", nearest: "4", farthest: "14", outlet: "1" },
];

const NOT_NEGATIVE = "No puede ser negativo.";
const positionLabels = { nearest: "Más cercana", farthest: "Más lejana" } as const;

const signedDb = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatCompact(Math.abs(value), 1)} dB`;
/** Texto para volver a escribir un número en un campo (coma decimal, sin miles). */
const fieldText = (value: number) => formatCompact(value, 2).replace(/\./g, "");

/** Calculadora T1 · Niveles de señal en tomas. El resultado se recalcula al escribir. */
export function SignalLevelsCalculator() {
  const [lowFrequency, setLowFrequency] = useState(String(RTV_DEFAULT_FREQUENCIES_MHZ.low));
  const [highFrequency, setHighFrequency] = useState(String(RTV_DEFAULT_FREQUENCIES_MHZ.high));
  const [headLow, setHeadLow] = useState("92");
  const [headHigh, setHeadHigh] = useState("92");
  const [cableLow, setCableLow] = useState("12");
  const [cableHigh, setCableHigh] = useState("15");
  const [extraLoss, setExtraLoss] = useState("0");
  const [floors, setFloors] = useState<FloorState[]>(exampleFloors);
  const [openFloor, setOpenFloor] = useState<number | null>(exampleFloors[0].id);
  const nextId = useRef(exampleFloors.length + 1);

  const fLow = parseDecimal(lowFrequency);
  const fHigh = parseDecimal(highFrequency);
  const headLowValue = parseDecimal(headLow);
  const headHighValue = parseDecimal(headHigh);
  const fLowText = fLow !== null ? formatCompact(fLow) : "baja";
  const fHighText = fHigh !== null ? formatCompact(fHigh) : "alta";

  const floorInputs = floors.map((floor) => ({
    name: floor.name,
    trunkLengthM: parseDecimal(floor.trunk),
    tapLossDb: parseDecimal(floor.tap),
    throughLossDb: parseDecimal(floor.through),
    dropLengthM: parseDecimal(floor.drop),
    pauLossDb: parseDecimal(floor.pau),
    nearestOutletM: parseDecimal(floor.nearest),
    farthestOutletM: parseDecimal(floor.farthest),
    outletLossDb: parseDecimal(floor.outlet),
  }));
  // Para señalar en la lista qué planta tiene un dato sin rellenar o no válido.
  const floorValid = floorInputs.map((floor) => floorSchema.safeParse(floor).success);

  const parsed = signalLevelsInputSchema.safeParse({
    headLevelLowDbuv: headLowValue,
    headLevelHighDbuv: headHighValue,
    lowFrequencyMhz: fLow,
    highFrequencyMhz: fHigh,
    cableLossLowDbPer100m: parseDecimal(cableLow),
    cableLossHighDbPer100m: parseDecimal(cableHigh),
    extraLossDb: extraLoss.trim() === "" ? 0 : parseDecimal(extraLoss),
    floors: floorInputs,
  });
  const result = parsed.success ? calculateSignalLevels(parsed.data) : null;

  // ----- Edición de la lista de plantas -----
  const updateFloor = (id: number, field: FloorField, value: string) => {
    setFloors((list) => list.map((floor) => (floor.id === id ? { ...floor, [field]: value } : floor)));
  };
  const duplicateFloor = (id: number) => {
    const newId = nextId.current++;
    setFloors((list) => {
      const index = list.findIndex((floor) => floor.id === id);
      if (index === -1 || list.length >= MAX_FLOORS) return list;
      const copy = { ...list[index], id: newId, name: `${list[index].name} (copia)`.slice(0, 40) };
      return [...list.slice(0, index + 1), copy, ...list.slice(index + 1)];
    });
    setOpenFloor(newId);
  };
  const addFloor = () => {
    const newId = nextId.current++;
    setFloors((list) => {
      if (list.length >= MAX_FLOORS) return list;
      const last = list[list.length - 1];
      return [...list, { ...(last ?? exampleFloors[0]), id: newId, name: `Planta nueva ${list.length + 1}` }];
    });
    setOpenFloor(newId);
  };
  const removeFloor = (id: number) => {
    setFloors((list) => (list.length > 1 ? list.filter((floor) => floor.id !== id) : list));
  };

  // ----- Resumen y propuesta de ajuste -----
  const secondary: SecondaryValue[] = [];
  let recommendation: Recommendation | undefined;
  if (result) {
    const { worst, best, adjustment, range } = result;
    const frequency = (band: "low" | "high") => (band === "low" ? fLowText : fHighText);
    secondary.push(
      { label: "Más desfavorable en", value: `${worst.floorName} · ${frequency(worst.band)} MHz` },
      { label: "Toma más favorable", value: `${formatNumber(best.levelDbuv, 1)} dBµV` },
      { label: "Más favorable en", value: `${best.floorName} · ${frequency(best.band)} MHz` },
      { label: "Diferencia entre las dos", value: `${formatNumber(result.spreadDb, 1)} dB` },
      { label: "Rango admisible en toma", value: `${range.min} a ${range.max} dBµV` },
    );

    if (adjustment.kind === "shift") {
      const shift = adjustment.suggestedShiftDb;
      const verb = shift < 0 ? "Baja" : "Sube";
      const lowest = Math.min(Math.abs(adjustment.minShiftDb), Math.abs(adjustment.maxShiftDb));
      const highest = Math.max(Math.abs(adjustment.minShiftDb), Math.abs(adjustment.maxShiftDb));
      recommendation = {
        text: `${verb} la salida de la cabecera entre ${formatCompact(lowest, 1)} y ${formatCompact(highest, 1)} dB. Con ${signedDb(shift)}, las tomas quedarían entre ${formatNumber(worst.levelDbuv + shift, 1)} y ${formatNumber(best.levelDbuv + shift, 1)} dBµV.`,
        actionLabel: `Aplicar ${signedDb(shift)}`,
        onAction: () => {
          if (headLowValue !== null) setHeadLow(fieldText(headLowValue + shift));
          if (headHighValue !== null) setHeadHigh(fieldText(headHighValue + shift));
        },
      };
    } else if (adjustment.kind === "headMax") {
      recommendation = {
        text: `No se arregla con la ganancia: para que lleguen todas las tomas, la cabecera tendría que salir ${formatNumber(adjustment.excessDb, 1)} dB por encima de su nivel máximo. Cambia derivadores: menos pérdida de derivación en ${worst.floorName}.`,
      };
    } else if (adjustment.kind === "rebalance") {
      recommendation = {
        text: `No se arregla con la ganancia: entre la toma más favorable y la más desfavorable hay ${formatNumber(result.spreadDb, 1)} dB y el rango solo deja ${range.max - range.min} dB. Cambia derivadores: menos pérdida de derivación en ${worst.floorName} o más en ${best.floorName}.`,
      };
    } else {
      recommendation = {
        text: `Todas las tomas están dentro del rango. Margen de ${formatNumber(adjustment.marginToMinDb, 1)} dB hasta el mínimo y de ${formatNumber(adjustment.marginToMaxDb, 1)} dB hasta el máximo.`,
      };
    }
  }

  const notNegative = (text: string) => {
    const value = parseDecimal(text);
    return value !== null && value < 0 ? NOT_NEGATIVE : undefined;
  };
  const levelsOf = (index: number): OutletLevel[] => result?.outlets.filter((outlet) => outlet.floorIndex === index) ?? [];

  return (
    <CalculatorWorkspace
      inputs={parsed.data}
      form={
        <>
          <fieldset className="min-w-0" data-report-heading="Cabecera y cable">
            <legend className="mb-3 text-base font-semibold text-foreground">Cabecera y cable</legend>
            <div className="grid gap-5 sm:grid-cols-2">
              <NumberField
                label="Frecuencia baja"
                unit="MHz"
                value={lowFrequency}
                onChange={setLowFrequency}
                help="La frecuencia más baja de la banda que distribuyes. Sirve para etiquetar los resultados."
                warning={fLow !== null && fLow <= 0 ? "Tiene que ser mayor que cero." : undefined}
              />
              <NumberField
                label="Frecuencia alta"
                unit="MHz"
                value={highFrequency}
                onChange={setHighFrequency}
                help="La frecuencia más alta de la banda. A más frecuencia, más atenúa el cable."
                warning={fLow !== null && fHigh !== null && fHigh <= fLow ? "Tiene que ser mayor que la frecuencia baja." : undefined}
              />
              <NumberField
                label={`Salida de cabecera a ${fLowText} MHz`}
                unit="dBµV"
                value={headLow}
                onChange={setHeadLow}
                help="Nivel de salida del amplificador de cabecera para los canales de la parte baja de la banda."
              />
              <NumberField
                label={`Salida de cabecera a ${fHighText} MHz`}
                unit="dBµV"
                value={headHigh}
                onChange={setHeadHigh}
                help="Nivel de salida del amplificador de cabecera para los canales de la parte alta de la banda."
              />
              <NumberField
                label={`Cable a ${fLowText} MHz`}
                unit="dB/100 m"
                value={cableLow}
                onChange={setCableLow}
                help="Atenuación del cable coaxial a la frecuencia baja, en dB por cada 100 m. Está en el catálogo del fabricante."
                warning={notNegative(cableLow)}
              />
              <NumberField
                label={`Cable a ${fHighText} MHz`}
                unit="dB/100 m"
                value={cableHigh}
                onChange={setCableHigh}
                help="Atenuación del cable coaxial a la frecuencia alta, en dB por cada 100 m."
                warning={notNegative(cableHigh)}
              />
              <NumberField
                className="sm:col-span-2"
                label="Otras pérdidas a la salida de la cabecera"
                unit="dB"
                value={extraLoss}
                onChange={setExtraLoss}
                help="Mezcladores o distribuidores entre el amplificador y el primer derivador. Si no hay, déjalo en 0."
                warning={notNegative(extraLoss)}
              />
            </div>
          </fieldset>

          <fieldset className="min-w-0">
            <legend className="mb-1 text-base font-semibold text-foreground">Red, planta a planta</legend>
            <p className="mb-3 text-sm leading-snug text-muted-foreground">
              Empieza por la planta más cercana a la cabecera y sigue en el orden en que baja el cable. Si varias
              plantas son iguales, rellena una y duplícala.
            </p>
            <ol className="grid gap-3">
              {floors.map((floor, index) => (
                <FloorCard
                  key={floor.id}
                  floor={floor}
                  index={index}
                  isLast={index === floors.length - 1}
                  canRemove={floors.length > 1}
                  canDuplicate={floors.length < MAX_FLOORS}
                  open={openFloor === floor.id}
                  valid={floorValid[index]}
                  levels={levelsOf(index)}
                  onToggle={() => setOpenFloor((current) => (current === floor.id ? null : floor.id))}
                  onChange={(field, value) => updateFloor(floor.id, field, value)}
                  onDuplicate={() => duplicateFloor(floor.id)}
                  onRemove={() => removeFloor(floor.id)}
                />
              ))}
            </ol>
            <div className="mt-3">
              <AddButton onClick={addFloor} disabled={floors.length >= MAX_FLOORS}>
                Añadir planta
              </AddButton>
            </div>
          </fieldset>
        </>
      }
      detailTitle="Nivel en cada toma"
      detail={
        result ? (
          <>
            <DataTable
              caption="Nivel de señal en la toma más cercana y en la más lejana de cada planta, a las dos frecuencias"
              columns={[
                { header: "Planta" },
                { header: "Toma", className: "max-sm:hidden" },
                { header: `${fLowText} MHz`, numeric: true },
                { header: `${fHighText} MHz`, numeric: true },
                { header: "Estado" },
              ]}
              rows={result.outlets.map((outlet) => {
                const meta = statusMeta[outlet.status];
                return {
                  key: `${outlet.floorIndex}-${outlet.position}`,
                  cells: [
                    <span key="floor" className="block">
                      <span className={cn(outlet.position === "farthest" && "sm:sr-only")}>{outlet.floorName}</span>
                      {/* En el móvil, la toma va debajo del nombre de la planta */}
                      <span className="block text-[0.8125rem] font-normal text-muted-foreground sm:hidden">
                        {positionLabels[outlet.position]}
                      </span>
                    </span>,
                    positionLabels[outlet.position],
                    formatNumber(outlet.lowDbuv, 1),
                    formatNumber(outlet.highDbuv, 1),
                    <span key="status" className={cn("inline-flex items-center gap-1.5 font-mono text-xs font-bold tracking-wide whitespace-nowrap uppercase", meta.textClass)}>
                      <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", meta.barClass)} />
                      {meta.label}
                    </span>,
                  ],
                };
              })}
            />
            <p className="mt-4 text-sm leading-snug text-muted-foreground">
              Niveles en dBµV. En cada planta se calcula la toma más cercana al PAU y la más lejana; las demás tomas de
              la vivienda quedan entre esos dos valores.
            </p>
          </>
        ) : (
          <p className="text-[0.9375rem] leading-relaxed text-muted-foreground">Completa los datos de la red para ver la tabla de tomas.</p>
        )
      }
      result={
        <ResultPanel
          result={result}
          secondary={secondary}
          recommendation={recommendation}
          emptyMessage="Revisa los datos de la red: hay algún campo vacío o con un valor que no es válido."
        />
      }
    />
  );
}

interface FloorCardProps {
  floor: FloorState;
  index: number;
  isLast: boolean;
  canRemove: boolean;
  canDuplicate: boolean;
  open: boolean;
  /** `false` si a la planta le falta algún dato o tiene uno no válido. */
  valid: boolean;
  levels: OutletLevel[];
  onToggle: () => void;
  onChange: (field: FloorField, value: string) => void;
  onDuplicate: () => void;
  onRemove: () => void;
}

/** Una planta de la red: cabecera con el resumen y, desplegados, sus datos. */
function FloorCard({ floor, index, isLast, canRemove, canDuplicate, open, valid, levels, onToggle, onChange, onDuplicate, onRemove }: FloorCardProps) {
  const bodyId = useId();
  const nameId = useId();
  const displayName = floor.name.trim() || `Planta ${index + 1}`;

  // Resumen de niveles de la planta para la cabecera plegada.
  const values = levels.flatMap((outlet) => [outlet.lowDbuv, outlet.highDbuv]);
  const worstStatus = levels.some((outlet) => outlet.status === "no-cumple")
    ? "no-cumple"
    : levels.some((outlet) => outlet.status === "limite")
      ? "limite"
      : levels.length > 0
        ? "cumple"
        : null;
  const meta = worstStatus ? statusMeta[worstStatus] : null;

  const nearest = parseDecimal(floor.nearest);
  const farthest = parseDecimal(floor.farthest);
  const notNegative = (text: string) => {
    const value = parseDecimal(text);
    return value !== null && value < 0 ? NOT_NEGATIVE : undefined;
  };

  return (
    <li className="min-w-0 rounded-control border-[1.5px] border-border bg-background" data-report-heading={`${index + 1}. ${displayName}`}>
      <div className="flex items-center gap-1 p-1.5">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={onToggle}
          className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-thumb px-2 text-left transition-colors hover:bg-muted"
        >
          <ChevronDown aria-hidden className={cn("size-5 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[0.9375rem] font-semibold text-foreground">
              <span className="font-mono text-muted-foreground">{index + 1}.</span> {displayName}
            </span>
            <span
              className={cn(
                "block truncate font-mono text-xs",
                !valid ? "font-semibold text-bad-text" : meta ? meta.textClass : "text-muted-foreground",
              )}
            >
              {!valid ? (
                "Revisa los datos de esta planta"
              ) : values.length > 0 && meta ? (
                <>
                  {formatNumber(Math.min(...values), 1)} a {formatNumber(Math.max(...values), 1)} dBµV
                  {/* En pantallas estrechas el estado se lee por el color; el texto queda para lectores de pantalla */}
                  <span className="max-[30rem]:sr-only"> · {meta.label}</span>
                </>
              ) : (
                "Sin resultado todavía"
              )}
            </span>
          </span>
        </button>
        <IconButton label={`Duplicar ${displayName}`} onClick={onDuplicate} disabled={!canDuplicate} className="border-transparent bg-transparent">
          <Copy aria-hidden className="size-5" />
        </IconButton>
        <IconButton label={`Quitar ${displayName}`} onClick={onRemove} disabled={!canRemove} className="border-transparent bg-transparent" />
      </div>

      <div id={bodyId} hidden={!open} className="border-t border-border p-3 sm:p-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor={nameId} className="mb-1.5 block text-[0.9375rem] font-medium text-foreground">
              Nombre de la planta
            </label>
            <input
              id={nameId}
              type="text"
              value={floor.name}
              maxLength={40}
              autoComplete="off"
              onChange={(event) => onChange("name", event.target.value)}
              aria-invalid={floor.name.trim() === "" || undefined}
              className="h-[3.25rem] w-full rounded-control border-[1.5px] border-input bg-card px-3.5 text-base font-medium text-foreground transition-[border-color,box-shadow] duration-150 focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none aria-invalid:border-bad"
            />
            {floor.name.trim() === "" ? (
              <p className="mt-1.5 text-sm leading-snug font-medium text-bad-text">Ponle un nombre a la planta.</p>
            ) : null}
          </div>

          <NumberField
            label="Cable hasta el derivador"
            unit="m"
            value={floor.trunk}
            onChange={(value) => onChange("trunk", value)}
            help={
              index === 0
                ? "Metros de cable desde la cabecera hasta el derivador de esta planta."
                : "Metros de cable desde el derivador de la planta anterior hasta el de esta."
            }
            warning={notNegative(floor.trunk)}
          />
          <NumberField
            label="Pérdida de derivación"
            unit="dB"
            value={floor.tap}
            onChange={(value) => onChange("tap", value)}
            help="Atenuación entre la entrada del derivador y la salida hacia la vivienda. Está en el catálogo del derivador."
            warning={notNegative(floor.tap)}
          />
          <NumberField
            label="Pérdida de paso"
            unit="dB"
            value={floor.through}
            onChange={(value) => onChange("through", value)}
            help={
              isLast
                ? "Atenuación del derivador hacia las plantas siguientes. En la última planta no se usa: puedes dejarla en 0."
                : "Atenuación (inserción) que el derivador añade a la señal que sigue hacia las plantas siguientes."
            }
            warning={notNegative(floor.through)}
          />
          <NumberField
            label="Cable del derivador al PAU"
            unit="m"
            value={floor.drop}
            onChange={(value) => onChange("drop", value)}
            help="Metros de cable de la red de dispersión, desde el derivador hasta el PAU de la vivienda."
            warning={notNegative(floor.drop)}
          />
          <NumberField
            label="Pérdida del PAU y distribuidor"
            unit="dB"
            value={floor.pau}
            onChange={(value) => onChange("pau", value)}
            help="Atenuación del PAU y del distribuidor que reparte la señal a las tomas de la vivienda."
            warning={notNegative(floor.pau)}
          />
          <NumberField
            label="Pérdida de la toma"
            unit="dB"
            value={floor.outlet}
            onChange={(value) => onChange("outlet", value)}
            help="Atenuación de la base de toma. Está en el catálogo de la toma."
            warning={notNegative(floor.outlet)}
          />
          <NumberField
            label="Cable a la toma más cercana"
            unit="m"
            value={floor.nearest}
            onChange={(value) => onChange("nearest", value)}
            help="Metros de cable desde el PAU hasta la toma más cercana de la vivienda."
            warning={notNegative(floor.nearest)}
          />
          <NumberField
            label="Cable a la toma más lejana"
            unit="m"
            value={floor.farthest}
            onChange={(value) => onChange("farthest", value)}
            help="Metros de cable desde el PAU hasta la toma más lejana de la vivienda."
            warning={
              notNegative(floor.farthest) ??
              (nearest !== null && farthest !== null && farthest < nearest
                ? "No puede ser menor que la distancia a la toma más cercana."
                : undefined)
            }
          />
        </div>
      </div>
    </li>
  );
}
