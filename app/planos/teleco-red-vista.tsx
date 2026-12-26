"use client";

// Tarjetas de la red de telecomunicaciones de un edificio, de las antenas al
// RITI: el recuento con el esquema de principio, los niveles de señal en las
// tomas, la parte común, su lista de material y el paso a paso del montaje.
// Aquí no se calcula nada: la red sale de la medición (/lib/planos/teleco-red),
// y los niveles, el material y el procedimiento, de sus funciones puras.

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { Check, Copy, Download } from "lucide-react";
import { DataTable } from "@/components/calculadora/data-table";
import { Notice } from "@/components/calculadora/notice";
import { NumberField } from "@/components/calculadora/number-field";
import { StatusLight } from "@/components/calculadora/status-light";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatCompact, formatNumber, parseDecimal } from "@/lib/formato";
import { RTV_IMPEDANCE_OHM } from "@/lib/normativa/ict";
import { MAIN_CONDUIT } from "@/lib/normativa/ict-canalizaciones";
import { RTV_HEADEND } from "@/lib/normativa/ict-rtv";
import type { BuildingAnalysis } from "@/lib/planos/edificio";
import { buildSchematic } from "@/lib/planos/teleco-esquema";
import { MATERIAL_GROUP_NAMES, type MaterialGroup, type NetworkMaterial } from "@/lib/planos/teleco-material";
import { DEFAULT_RTV_SETTINGS, type ExtremeOutlet, type RtvLevels, type RtvSettings } from "@/lib/planos/teleco-niveles";
import { procedureText, type ProcedureStep } from "@/lib/planos/teleco-procedimiento";
import { shownLength } from "@/lib/planos/teleco-red";
import { Tile } from "./casilla";
import { csvNumber, downloadText } from "./descargar";
import { TelecomSchematic } from "./teleco-esquema";

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** «a», «a y b», «a, b y c». */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

const ROOM_NAMES = { riti: "inferior (RITI)", rits: "superior (RITS)", ritu: "único (RITU)" } as const;

function unitNames(building: BuildingAnalysis): Map<string, string> {
  return new Map(building.telecom.units.map((unit) => [unit.unitKey, unit.name]));
}

function floorNames(building: BuildingAnalysis): Map<string, string> {
  return new Map(building.floors.map((floor) => [floor.key, floor.name]));
}

// ---------------------------------------------------------------------------
// La red, contada, y su esquema
// ---------------------------------------------------------------------------

interface NetworkCardProps {
  building: BuildingAnalysis;
  levels: RtvLevels | null;
  material: NetworkMaterial | null;
  selectedUnit: string | null;
  onShowUnit: (unitKey: string) => void;
}

/** Recuento de la red entera y su esquema de principio. */
export function TelecomNetworkCard({ building, levels, material, selectedUnit, onShowUnit }: NetworkCardProps) {
  const network = building.telecom.network;
  const schematic = useMemo(() => {
    const floors = floorNames(building);
    const units = unitNames(building);
    return buildSchematic(building.telecom, levels, { floor: (key) => floors.get(key) ?? "", unit: (key) => units.get(key) ?? "" });
  }, [building, levels]);
  if (!network || !material) return null;
  const { counts } = material;
  const tapSizes = new Map<number, number>();
  for (const type of counts.tapsByType) tapSizes.set(type.outputs, (tapSizes.get(type.outputs) ?? 0) + type.count);
  const sizes = (list: Array<[number, number]>) => (list.length === 0 ? undefined : `${joinNames(list.map(([outputs, count]) => `${count} de ${outputs}`))} salidas`);
  const assumed = [network.capture.source === "assumed" ? "el mástil" : null, network.entry?.source === "assumed" ? "la arqueta de entrada" : null].filter((item): item is string => item !== null);
  return (
    <Card className="overflow-hidden p-4 sm:p-6">
      <h2 className="panel-title mb-1">La red, de las antenas al RITI</h2>
      <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
        Todo el edificio, con las plantas tipo contadas tantas veces como se repiten.
        {assumed.length > 0 ? ` El plano no dibuja ${joinNames(assumed)}: se ${assumed.length === 1 ? "ha puesto" : "han puesto"} donde pide el reglamento y va como supuesto.` : ""}
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label="Antenas" value={String(counts.antennas)} detail={`En un mástil de ${formatCompact(network.capture.mastM, 1)} m`} />
        <Tile label="Derivadores" value={String(counts.taps)} detail={sizes([...tapSizes.entries()].sort((a, b) => a[0] - b[0]))} />
        <Tile label={`Cargas de ${RTV_IMPEDANCE_OHM} Ω`} value={String(counts.loads)} detail="Salidas libres y finales de bajante" />
        <Tile label="PAU" value={String(counts.paus)} detail="Uno por vivienda, local u oficina" />
        <Tile label="Distribuidores" value={String(counts.distributors)} detail={sizes(counts.distributorsBySize.map((item) => [item.outputs, item.count]))} />
        <Tile label="Tomas de RTV" value={String(counts.rtvOutlets)} detail={network.users.some((user) => user.copies > 1) ? "Las del plano, con sus copias" : "Dibujadas en el plano"} />
        <Tile label="Registros secundarios" value={String(counts.registers)} detail="Uno en cada planta" />
        <Tile label="Tubos de la principal" value={String(counts.mainConduits)} detail={`De ${MAIN_CONDUIT.diameterMm} mm, por la vertical`} />
      </div>
      {schematic ? (
        <>
          <h3 className="mt-7 mb-1.5 text-lg leading-tight font-bold text-foreground">Esquema de principio</h3>
          <p className="mb-3 text-sm leading-relaxed text-muted-foreground">
            La radio y la televisión bajan desde las antenas; los servicios de los operadores suben desde la arqueta. En cada derivador, su pérdida de derivación en dB.
          </p>
          <TelecomSchematic schematic={schematic} selectedUnit={selectedUnit} onShowUnit={onShowUnit} />
        </>
      ) : null}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Niveles de señal
// ---------------------------------------------------------------------------

const decibels = (value: number): string => formatNumber(value, 1);

interface LevelsCardProps {
  building: BuildingAnalysis;
  levels: RtvLevels | null;
  settings: RtvSettings;
  onSettings: (next: RtvSettings) => void;
  onShowUnit: (unitKey: string) => void;
}

/** Campo de un ajuste numérico: guarda lo tecleado y solo pasa el valor cuando vale. */
function SettingField({
  label,
  unit,
  help,
  value,
  fallback,
  placeholder,
  min,
  max,
  onValue,
}: {
  label: string;
  unit: string;
  help: string;
  /** Valor guardado; `null` = sin dato (lo propone la herramienta). */
  value: number | null;
  /** Valor que se usa con el campo vacío. */
  fallback: number | null;
  placeholder?: string;
  min: number;
  max: number;
  onValue: (value: number | null) => void;
}) {
  const shown = (number: number | null) => (number === null || number === fallback ? "" : formatCompact(number, 2));
  const [text, setText] = useState(shown(value));
  // Último valor que conoce el campo: el que llegó de fuera o el que ha mandado él.
  // Si cambia por fuera (volver a los valores de partida), el campo lo sigue.
  const [known, setKnown] = useState(value);
  if (known !== value) {
    setKnown(value);
    setText(shown(value));
  }
  const empty = text.trim() === "";
  const parsed = empty ? null : parseDecimal(text);
  const invalid = !empty && (parsed === null || parsed < min || parsed > max);
  return (
    <NumberField
      label={label}
      unit={unit}
      value={text}
      placeholder={placeholder ?? (fallback === null ? undefined : formatCompact(fallback, 2))}
      help={help}
      warning={invalid ? `Pon un valor entre ${formatCompact(min)} y ${formatCompact(max)} ${unit}.` : undefined}
      onChange={(next) => {
        setText(next);
        const number = next.trim() === "" ? fallback : parseDecimal(next);
        if (next.trim() !== "" && (number === null || number < min || number > max)) return;
        setKnown(number);
        onValue(number);
      }}
    />
  );
}

function extremeText(extreme: ExtremeOutlet | null, names: Map<string, string>): string | undefined {
  if (!extreme) return undefined;
  return `${extreme.outlet.roomName} · ${names.get(extreme.outlet.unitKey) ?? ""}`;
}

/** Niveles de la TDT en las tomas, derivador de cada planta y ajustes de catálogo. */
export function TelecomLevelsCard({ building, levels, settings, onSettings, onShowUnit }: LevelsCardProps) {
  const network = building.telecom.network;
  if (!network) return null;
  const names = unitNames(building);
  if (!levels) {
    return (
      <Card className="p-4 sm:p-6">
        <h2 className="panel-title mb-3">Niveles de señal en las tomas</h2>
        <Notice>No hay ningún usuario con su PAU unido a un registro secundario: sin ellos no se pueden calcular los niveles.</Notice>
      </Card>
    );
  }
  const levelName = new Map(network.levels.map((level) => [level.id, level.name]));
  const repeated = network.users.some((user) => user.copies > 1);
  const changed =
    settings.headLevelDbuv !== null ||
    Object.keys(settings.tapChoice).length > 0 ||
    settings.cableDbPer100m.low !== DEFAULT_RTV_SETTINGS.cableDbPer100m.low ||
    settings.cableDbPer100m.high !== DEFAULT_RTV_SETTINGS.cableDbPer100m.high ||
    settings.outletDb !== DEFAULT_RTV_SETTINGS.outletDb ||
    settings.splitter2Db !== DEFAULT_RTV_SETTINGS.splitter2Db;
  const lowest = levels.worst?.levelDbuv ?? 0;
  const highest = levels.best?.levelDbuv ?? 0;
  const summary =
    levels.status === "no-cumple"
      ? levels.feasible
        ? `Con la cabecera a ${formatCompact(levels.headLevelDbuv, 1)} dBµV hay tomas fuera del margen: pon un nivel entre ${decibels(levels.window.minDbuv)} y ${decibels(levels.window.maxDbuv)} dBµV.`
        : `Entre la toma con más nivel y la que menos hay ${decibels(levels.spreadDb)} dB, más de los ${formatCompact(levels.range.max - levels.range.min)} dB que caben en el margen: no hay nivel de cabecera que las deje todas dentro.`
      : `Con la cabecera a ${formatCompact(levels.headLevelDbuv, 1)} dBµV, las ${levels.outlets} tomas quedan entre ${decibels(lowest)} y ${decibels(highest)} dBµV.`;
  const setTap = (levelId: string, value: string) => {
    const tapChoice = { ...settings.tapChoice };
    if (value === "auto") delete tapChoice[levelId];
    else tapChoice[levelId] = Number(value);
    onSettings({ ...settings, tapChoice });
  };
  return (
    <Card className="overflow-hidden p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="panel-title">Niveles de señal en las tomas</h2>
        <StatusLight status={levels.status} size="sm" />
      </div>
      <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
        {summary} El reglamento pide entre {formatCompact(levels.range.min)} y {formatCompact(levels.range.max)} dBµV en la TDT (RD 346/2011, Anexo I, apdo. 4.5).
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile
          label="Salida de la cabecera"
          value={formatCompact(levels.headLevelDbuv, 1)}
          unit="dBµV"
          detail={
            levels.headAuto
              ? levels.feasible
                ? `Propuesta. Vale de ${decibels(levels.window.minDbuv)} a ${decibels(levels.window.maxDbuv)}`
                : "Propuesta: la que menos se sale"
              : "Puesta a mano"
          }
        />
        <Tile label="Toma con menos nivel" value={decibels(lowest)} unit="dBµV" detail={extremeText(levels.worst, names)} />
        <Tile label="Toma con más nivel" value={decibels(highest)} unit="dBµV" detail={extremeText(levels.best, names)} />
        <Tile label="Diferencia" value={decibels(levels.spreadDb)} unit="dB" detail={`Caben ${formatCompact(levels.range.max - levels.range.min)} dB`} />
      </div>
      {levels.warnings.length > 0 ? (
        <div className="mt-4 flex flex-col gap-3">
          {levels.warnings.map((warning) => (
            <Notice key={`${warning.code}-${warning.message}`} tone="warn">
              {warning.message}
            </Notice>
          ))}
        </div>
      ) : null}

      <h3 className="mt-7 mb-1.5 text-lg leading-tight font-bold text-foreground">Derivador de cada planta</h3>
      <p className="mb-3 text-sm leading-relaxed text-muted-foreground">
        Se elige solo el que deja las tomas más parejas: cerca de la cabecera, más pérdida de derivación; lejos, menos. Si vas a montar otro, cámbialo y se recalcula todo.
      </p>
      <DataTable
        caption="Derivador de cada planta y nivel de sus tomas"
        columns={[
          { header: "Planta" },
          { header: "Usuarios", numeric: true, className: "max-sm:hidden" },
          { header: "Derivador" },
          { header: "Paso", numeric: true, title: "Pérdida de paso hacia las plantas siguientes, en dB", className: "max-sm:hidden" },
          { header: "Tomas", numeric: true, title: "Nivel más bajo y más alto de sus tomas, en dBµV" },
        ]}
        rows={network.levels.map((level, index) => {
          const tap = levels.taps[index];
          const own = levels.units.filter((unit) => unit.levelId === level.id);
          const low = Math.min(...own.map((unit) => unit.lowestDbuv));
          const high = Math.max(...own.map((unit) => unit.highestDbuv));
          return {
            key: level.id,
            cells: [
              <span key="name">
                {level.name}
                <span className="block text-sm font-normal text-muted-foreground">
                  {network.trunks} derivadores de {tap.outputs} salidas
                  <span className="sm:hidden">
                    {" "}
                    · {plural(level.usedOutputs, "usuario", "usuarios")} · paso {decibels(tap.throughDb)} dB
                  </span>
                </span>
              </span>,
              String(level.usedOutputs),
              <select
                key="tap"
                aria-label={`Derivador de ${level.name}`}
                value={tap.manual ? String(tap.tapDb) : "auto"}
                onChange={(event) => setTap(level.id, event.target.value)}
                className="h-11 max-w-full rounded-control border-[1.5px] border-input bg-card px-2 text-sm font-medium text-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
              >
                <option value="auto">{tap.manual ? "Automático" : `Automático: ${formatCompact(tap.tapDb, 1)} dB`}</option>
                {tap.options.map((option) => (
                  <option key={option} value={String(option)}>
                    {formatCompact(option, 1)} dB
                  </option>
                ))}
              </select>,
              `${decibels(tap.throughDb)} dB`,
              own.length > 0 ? `${decibels(low)} a ${decibels(high)}` : "—",
            ],
          };
        })}
      />

      <h3 className="mt-7 mb-3 text-lg leading-tight font-bold text-foreground">Nivel en cada vivienda, local y oficina</h3>
      <DataTable
        caption="Nivel de la TDT en las tomas de cada usuario"
        columns={[
          { header: "Usuario" },
          { header: "PAU", numeric: true, title: "Pérdida del PAU con su distribuidor, en dB", className: "max-sm:hidden" },
          { header: "Tomas", numeric: true, className: "max-sm:hidden" },
          { header: "Nivel", numeric: true, title: "Nivel más bajo y más alto de sus tomas, en dBµV" },
          { header: "Estado", className: "max-sm:hidden" },
        ]}
        rows={levels.units.map((unit) => {
          const drawn = unit.outlets.some((outlet) => outlet.pointId !== null);
          return {
            key: `${unit.unitKey}#${unit.copy}`,
            cells: [
              <span key="name">
                <button type="button" onClick={() => onShowUnit(unit.unitKey)} className="text-left font-semibold text-primary-text underline decoration-border underline-offset-4 hover:decoration-current">
                  {names.get(unit.unitKey) ?? "Usuario"}
                </button>
                <span className="block text-sm font-normal text-muted-foreground">
                  {repeated ? `${levelName.get(unit.levelId) ?? ""} · ` : ""}
                  {unit.distributorOutputs > 1 ? `Distribuidor de ${unit.distributorOutputs}` : "PAU sin distribuidor"}
                  <span className="sm:hidden"> · {drawn ? plural(unit.outlets.length, "toma", "tomas") : "sin tomas dibujadas"}</span>
                </span>
                {drawn ? null : <span className="block text-sm font-normal text-warn-text">Sin tomas de RTV dibujadas: es el nivel a la salida del distribuidor.</span>}
                {unit.status === "cumple" ? null : <StatusLight status={unit.status} size="sm" className="mt-1 sm:hidden" />}
              </span>,
              `${decibels(unit.pauDb)} dB`,
              drawn ? String(unit.outlets.length) : "—",
              Math.abs(unit.highestDbuv - unit.lowestDbuv) < 0.05 ? decibels(unit.lowestDbuv) : `${decibels(unit.lowestDbuv)} a ${decibels(unit.highestDbuv)}`,
              <StatusLight key="status" status={unit.status} size="sm" />,
            ],
          };
        })}
      />
      <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
        En dBµV, a {formatCompact(settings.frequenciesMhz.low)} y a {formatCompact(settings.frequenciesMhz.high)} MHz: el nivel más bajo de cada usuario es el de su toma más lejana a la frecuencia alta. Toca una toma de
        RTV en el modelo para ver su camino desde la cabecera.
      </p>

      <details className="group mt-5 rounded-control border border-border">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-[0.9375rem] font-medium text-foreground transition-colors hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            Ajustes del cálculo
            <span className="block text-sm font-normal text-muted-foreground">Nivel de la cabecera y pérdidas del material, que son de catálogo</span>
          </span>
          <span aria-hidden className="text-muted-foreground transition-transform group-open:rotate-90">
            ›
          </span>
        </summary>
        <div className="flex flex-col gap-4 border-t border-border px-4 py-4">
          <Notice>
            Las pérdidas de derivadores, distribuidores, cable y tomas no las fija el reglamento: son valores orientativos de catálogo y cada fabricante da los suyos. Cambia los que no
            coincidan con tu material.
          </Notice>
          <div className="grid gap-4 sm:grid-cols-2">
            <SettingField
              label="Nivel de salida de la cabecera"
              unit="dBµV"
              value={settings.headLevelDbuv}
              fallback={null}
              placeholder={levels.headAuto ? formatCompact(levels.headLevelDbuv, 1) : undefined}
              min={60}
              max={130}
              help={`Vacío: lo propone la herramienta, en el centro de lo que vale. El máximo del reglamento para la TDT es de ${RTV_HEADEND.maxOutputDbuv.digital} dBµV.`}
              onValue={(value) => onSettings({ ...settings, headLevelDbuv: value })}
            />
            <SettingField
              label="Pérdida de cada toma"
              unit="dB"
              value={settings.outletDb}
              fallback={DEFAULT_RTV_SETTINGS.outletDb}
              min={0}
              max={10}
              help="Pérdida de inserción de la base de toma, según su catálogo. Vacío: el valor de partida."
              onValue={(value) => onSettings({ ...settings, outletDb: value ?? DEFAULT_RTV_SETTINGS.outletDb })}
            />
            <SettingField
              label={`Cable a ${formatCompact(settings.frequenciesMhz.low)} MHz`}
              unit="dB/100 m"
              value={settings.cableDbPer100m.low}
              fallback={DEFAULT_RTV_SETTINGS.cableDbPer100m.low}
              min={1}
              max={60}
              help="Atenuación del cable coaxial al principio de la banda de la TDT, según su catálogo. Vacío: el valor de partida."
              onValue={(value) => onSettings({ ...settings, cableDbPer100m: { ...settings.cableDbPer100m, low: value ?? DEFAULT_RTV_SETTINGS.cableDbPer100m.low } })}
            />
            <SettingField
              label={`Cable a ${formatCompact(settings.frequenciesMhz.high)} MHz`}
              unit="dB/100 m"
              value={settings.cableDbPer100m.high}
              fallback={DEFAULT_RTV_SETTINGS.cableDbPer100m.high}
              min={1}
              max={60}
              help="Atenuación del cable coaxial al final de la banda de la TDT, según su catálogo. Vacío: el valor de partida."
              onValue={(value) => onSettings({ ...settings, cableDbPer100m: { ...settings.cableDbPer100m, high: value ?? DEFAULT_RTV_SETTINGS.cableDbPer100m.high } })}
            />
            {network.split ? (
              <SettingField
                label="Repartidor de la cabecera"
                unit="dB"
                value={settings.splitter2Db}
                fallback={DEFAULT_RTV_SETTINGS.splitter2Db}
                min={0}
                max={12}
                help="Pérdida del repartidor de dos salidas que lleva cada bajante cuando la cabecera alimenta plantas por encima y por debajo. Vacío: el valor de partida."
                onValue={(value) => onSettings({ ...settings, splitter2Db: value ?? DEFAULT_RTV_SETTINGS.splitter2Db })}
              />
            ) : null}
          </div>
          <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 text-sm font-medium text-foreground">Derivadores con los que se calcula</p>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th scope="col" className="py-1.5 font-medium">
                      Salidas
                    </th>
                    <th scope="col" className="py-1.5 text-right font-medium">
                      Derivación
                    </th>
                    <th scope="col" className="py-1.5 text-right font-medium">
                      Paso
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {settings.taps.map((tap) => (
                    <tr key={`${tap.outputs}-${tap.tapDb}`} className="border-b border-border last:border-b-0">
                      <td className="py-1.5">{tap.outputs}</td>
                      <td className="py-1.5 text-right font-mono">{decibels(tap.tapDb)} dB</td>
                      <td className="py-1.5 text-right font-mono">{decibels(tap.throughDb)} dB</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <p className="mb-1.5 text-sm font-medium text-foreground">PAU con su distribuidor</p>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th scope="col" className="py-1.5 font-medium">
                      Salidas
                    </th>
                    <th scope="col" className="py-1.5 text-right font-medium">
                      Pérdida
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(settings.pauLossDb)
                    .map(([outputs, loss]) => [Number(outputs), loss] as const)
                    .sort((a, b) => a[0] - b[0])
                    .map(([outputs, loss]) => (
                      <tr key={outputs} className="border-b border-border last:border-b-0">
                        <td className="py-1.5">{outputs === 1 ? "1 (sin distribuidor)" : outputs}</td>
                        <td className="py-1.5 text-right font-mono">{decibels(loss)} dB</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" size="compact" disabled={!changed} onClick={() => onSettings(DEFAULT_RTV_SETTINGS)}>
              Volver a los valores de partida
            </Button>
            <p className="min-w-0 flex-1 text-sm leading-relaxed text-muted-foreground">
              Para probar otra red a mano, con tus derivadores, usa la{" "}
              <Link href="/ict/niveles-de-senal" className="font-semibold text-primary-text underline underline-offset-4">
                calculadora de niveles de señal
              </Link>
              .
            </p>
          </div>
        </div>
      </details>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Parte común
// ---------------------------------------------------------------------------

function SheetRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium text-foreground">{children}</dd>
    </>
  );
}

/** Recintos, canalizaciones y redes de los operadores, con las medidas mínimas del reglamento. */
export function TelecomCommonCard({ building }: { building: BuildingAnalysis }) {
  const telecom = building.telecom;
  if (!telecom.building) return null;
  const floors = floorNames(building);
  const network = telecom.network;
  const drawnRegisters = telecom.secondaryRegisters.filter((register) => register.source === "drawn").length;
  const pairs = network?.operators.twistedPair;
  const coax = network?.operators.coax;
  const fiber = network?.operators.fiber;
  return (
    <Card className="overflow-hidden p-4 sm:p-6">
      <h2 className="panel-title mb-4">Parte común de la ICT</h2>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 text-sm sm:max-w-2xl">
        {telecom.enclosures.map((enclosure) => (
          <SheetRow key={`${enclosure.kind}-${enclosure.floorKey}`} label={`Recinto ${ROOM_NAMES[enclosure.kind]}`}>
            {floors.get(enclosure.floorKey)}
          </SheetRow>
        ))}
        {telecom.enclosures.length === 0 ? <SheetRow label="Recintos (RITI, RITS o RITU)">No se han encontrado en el plano</SheetRow> : null}
        {network ? (
          <>
            <SheetRow label="Cabecera de RTV">{network.headend.source === "riser" ? "Supuesta, en lo alto de la vertical" : floors.get(network.headend.floorKey)}</SheetRow>
            <SheetRow label="Registros principales">{network.origin.source === "riser" ? "Supuestos, al pie de la vertical" : floors.get(network.origin.floorKey)}</SheetRow>
          </>
        ) : null}
        {telecom.riser ? (
          <SheetRow label="Canalización principal">
            {network ? `${plural(network.conduits.main.total, "tubo", "tubos")} · ` : ""}
            {formatNumber(telecom.riser.lengthM, 1)} m de vertical
          </SheetRow>
        ) : null}
        <SheetRow label="Registros secundarios">
          {network ? network.registers : telecom.secondaryRegisters.length} ({drawnRegisters === 0 ? "supuestos" : `${drawnRegisters} ${drawnRegisters === 1 ? "dibujado" : "dibujados"}`})
        </SheetRow>
        <SheetRow label="Canalización secundaria (con margen)">{formatNumber(telecom.totals.secondaryConduitOrderM, 1)} m de tubo</SheetRow>
        {network?.entry ? (
          <SheetRow label={network.entry.source === "drawn" ? "Arqueta de entrada" : "Arqueta de entrada (supuesta)"}>
            {formatNumber(shownLength(network.entry.externalM), 1)} m de externa y {formatNumber(shownLength(network.entry.linkM), 1)} m de enlace
          </SheetRow>
        ) : null}
      </dl>

      {network && pairs && coax && fiber ? (
        <>
          <h3 className="mt-7 mb-3 text-lg leading-tight font-bold text-foreground">Redes de los operadores, del registro principal a cada PAU</h3>
          <DataTable
            caption="Acometidas de pares trenzados, de coaxial de banda ancha y de fibra óptica"
            columns={[{ header: "Red" }, { header: "Acometidas", numeric: true }, { header: "Cable", numeric: true, title: "Metros de cable sin el margen" }]}
            rows={[
              {
                key: "pares",
                cells: [
                  <span key="name">
                    Pares trenzados
                    <span className="block text-sm font-normal text-muted-foreground">
                      En estrella: {pairs.users} de usuarios, {pairs.common} de zonas comunes y {pairs.total - pairs.users - pairs.common} de reserva. La más larga, {formatNumber(pairs.longestM, 1)} m.
                    </span>
                  </span>,
                  String(pairs.total),
                  `${formatNumber(pairs.usersM + pairs.spareM, 1)} m`,
                ],
              },
              {
                key: "coaxial",
                cells: [
                  <span key="name">
                    Coaxial de banda ancha
                    <span className="block text-sm font-normal text-muted-foreground">
                      {coax.topology === "star"
                        ? `En estrella: ${coax.users} de usuarios y ${coax.common} de zonas comunes.`
                        : `En árbol-rama: un cable por la vertical con ${plural(coax.taps.length, "derivador", "derivadores")} y, de cada uno, un cable a cada PAU.`}
                    </span>
                  </span>,
                  String(coax.users + coax.common),
                  `${formatNumber(coax.usersM + coax.spareM + coax.trunkM, 1)} m`,
                ],
              },
              {
                key: "fibra",
                cells: [
                  <span key="name">
                    Fibra óptica
                    <span className="block text-sm font-normal text-muted-foreground">
                      {fiber.topology === "direct"
                        ? `Acometidas de ${fiber.fibersPerDrop} fibras, directas a cada PAU: ${fiber.users} de usuarios, ${fiber.common} de zonas comunes y ${fiber.total - fiber.users - fiber.common} de reserva.`
                        : `Cable de ${fiber.riserFibers} fibras por la vertical (${formatNumber(fiber.riserM, 1)} m) con ${plural(fiber.boxes, "caja de segregación", "cajas de segregación")}, y de ahí acometidas de ${fiber.fibersPerDrop} fibras a cada PAU.`}
                    </span>
                  </span>,
                  String(fiber.total),
                  `${formatNumber(fiber.usersM + fiber.spareM, 1)} m`,
                ],
              },
            ]}
          />
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">Metros de cable medidos sobre el plano, sin margen. En la lista de material van con el margen de pedido.</p>

          <h3 className="mt-7 mb-3 text-lg leading-tight font-bold text-foreground">Medidas mínimas de canalizaciones, registros y recintos</h3>
          <DataTable
            caption="Medidas mínimas de cada canalización, registro y recinto de la ICT"
            columns={[{ header: "Elemento" }, { header: "Mínimo" }, { header: "Apartado", className: "max-sm:hidden" }]}
            rows={network.conduits.items.map((item) => ({
              key: item.id,
              cells: [
                <span key="name">
                  {item.name}
                  <span className="block text-sm font-normal text-muted-foreground">{item.note}</span>
                  <span className="block text-sm font-normal text-muted-foreground sm:hidden">{item.reference}</span>
                </span>,
                <span key="minimum" className="font-medium text-foreground">
                  {item.minimum}
                </span>,
                <span key="reference" className="text-muted-foreground">
                  {item.reference}
                </span>,
              ],
            }))}
          />
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            Para {plural(network.conduits.pau, "usuario", "usuarios")}, {network.conduits.pauPerFloor} por planta como mucho y {plural(network.conduits.floors, "planta", "plantas")}, según el Anexo III del RD
            346/2011. Manda el proyecto técnico de la ICT: esto sirve para preparar la obra y revisar el pedido. Puedes probar otros datos en la{" "}
            <Link href="/ict/canalizaciones" className="font-semibold text-primary-text underline underline-offset-4">
              calculadora de canalizaciones
            </Link>
            .
          </p>
        </>
      ) : (
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">Sin canalización principal no se puede montar la red: rotula los recintos o dibuja los registros secundarios de cada planta.</p>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Material de la parte común
// ---------------------------------------------------------------------------

const GROUPS = Object.keys(MATERIAL_GROUP_NAMES) as MaterialGroup[];

const quantityText = (quantity: number, unit: "ud" | "m"): string => (unit === "m" ? `${formatNumber(quantity, 1)} m` : `${formatNumber(quantity, 0)} ud`);

/** Lista de material de la parte común: de las antenas a cada PAU y de la arqueta a los registros. */
export function TelecomNetworkMaterial({ material, marginPercent }: { material: NetworkMaterial; marginPercent: number }) {
  return (
    <div className="mt-6">
      <h3 className="text-lg leading-tight font-bold text-foreground">Parte común: de las antenas y de la arqueta a cada PAU</h3>
      <p className="mt-1 mb-3 text-sm leading-relaxed text-muted-foreground">
        De todo el edificio, elijas las plantas que elijas, y sin repetir nada de la tabla de arriba, que es lo de dentro de cada vivienda o local y el tubo hasta su PAU. Los metros llevan el{" "}
        {formatNumber(marginPercent, 0)} % de margen; las piezas se cuentan una a una.
      </p>
      <DataTable
        caption="Material de la parte común de la ICT, por partes de la red"
        columns={[{ header: "Material" }, { header: "Cantidad", numeric: true }]}
        rows={GROUPS.flatMap((group) => {
          const items = material.items.filter((item) => item.group === group);
          if (items.length === 0) return [];
          return [
            {
              key: `grupo-${group}`,
              muted: true,
              cells: [
                <span key="group" className="label-instrument text-muted-foreground">
                  {MATERIAL_GROUP_NAMES[group]}
                </span>,
                "",
              ],
            },
            ...items.map((item) => ({
              key: item.id,
              cells: [
                <span key="name" className="font-medium">
                  {item.name}
                  <span className="block text-sm font-normal text-muted-foreground">{item.note}</span>
                </span>,
                quantityText(item.quantity, item.unit),
              ],
            })),
          ];
        })}
      />
    </div>
  );
}

/** Filas del CSV con el material de la parte común. */
export function networkMaterialRows(material: NetworkMaterial): string[][] {
  const rows: string[][] = [["Parte común de la ICT (todo el edificio)", "Cantidad", "Unidad", "Nota"]];
  for (const group of GROUPS) {
    const items = material.items.filter((item) => item.group === group);
    if (items.length === 0) continue;
    rows.push([MATERIAL_GROUP_NAMES[group]]);
    for (const item of items) rows.push([item.name, csvNumber(item.quantity, item.unit === "m" ? 1 : 0), item.unit, item.note]);
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Paso a paso
// ---------------------------------------------------------------------------

/** Cómo se monta la ICT de este edificio, en orden, con sus cantidades. */
export function TelecomProcedureCard({ steps }: { steps: ProcedureStep[] }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(procedureText(steps));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // Sin permiso para el portapapeles: queda la descarga.
      setCopied(false);
    }
  };
  return (
    <Card className="overflow-hidden p-4 sm:p-6">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="panel-title">Cómo montarla, paso a paso</h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="compact" onClick={copy}>
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            <span aria-live="polite">{copied ? "Copiado" : "Copiar"}</span>
          </Button>
          <Button variant="outline" size="compact" onClick={() => downloadText("montaje-ict-paso-a-paso.txt", procedureText(steps), "text/plain;charset=utf-8")}>
            <Download aria-hidden />
            Descargar (TXT)
          </Button>
        </div>
      </div>
      <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
        El orden habitual de la obra, con las cantidades de este edificio y el apartado del reglamento de cada paso. Abre el que necesites. La{" "}
        <Link href="/guias/como-se-hace-una-ict-paso-a-paso" className="font-semibold text-primary-text underline underline-offset-4">
          guía de la ICT paso a paso
        </Link>{" "}
        lo cuenta con más detalle, papeles incluidos.
      </p>
      <ol className="-mx-4 border-t border-border sm:-mx-6">
        {steps.map((step, index) => (
          <li key={step.id} className="border-b border-border last:border-b-0">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/50 sm:px-6 [&::-webkit-details-marker]:hidden">
                <span aria-hidden className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-primary font-mono text-xs font-bold text-primary-foreground">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.9375rem] leading-snug font-medium text-foreground">
                    <span className="sr-only">Paso {index + 1}: </span>
                    {step.title}
                  </span>
                  <span className="block text-sm leading-snug text-muted-foreground">{step.summary}</span>
                </span>
                <span aria-hidden className="mt-0.5 text-muted-foreground transition-transform group-open:rotate-90">
                  ›
                </span>
              </summary>
              <div className="flex flex-col gap-3 px-4 pb-5 sm:px-6 sm:pl-[3.75rem]">
                <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[0.9375rem] leading-relaxed text-foreground marker:text-muted-foreground">
                  {step.tasks.map((task) => (
                    <li key={task}>{task}</li>
                  ))}
                </ul>
                {step.figures.length > 0 ? (
                  <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 rounded-control bg-muted px-3 py-2.5 text-sm sm:max-w-xl">
                    {step.figures.map((figure) => (
                      <SheetRow key={figure.label} label={figure.label}>
                        {figure.value}
                      </SheetRow>
                    ))}
                  </dl>
                ) : null}
                <p className="text-sm text-muted-foreground">{step.reference}</p>
              </div>
            </details>
          </li>
        ))}
      </ol>
    </Card>
  );
}
