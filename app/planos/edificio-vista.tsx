"use client";

// Resultado de un edificio. Se eligen las plantas que se quieren ver (una,
// varias en cualquier combinación o todas) y el modelo (electricidad o
// telecomunicaciones), y todo lo de debajo se refiere a eso: el resumen, el
// modelo 3D o en planta, las unidades, la parte común, la lista de material y
// lo que se descarga en CSV. El total del edificio siempre está a la vista.
// Aquí no se calcula ningún metro: todo sale de la medición (/lib/planos).

import { useMemo, useState, type ReactNode } from "react";
import { Download, ScanSearch } from "lucide-react";
import { DataTable } from "@/components/calculadora/data-table";
import { Notice } from "@/components/calculadora/notice";
import { NumberField } from "@/components/calculadora/number-field";
import { SegmentedField } from "@/components/calculadora/segmented-field";
import { SelectField } from "@/components/calculadora/select-field";
import { StatusLight } from "@/components/calculadora/status-light";
import { ToggleField } from "@/components/calculadora/toggle-field";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { CalcWarning, ComplianceStatus } from "@/lib/calc/tipos";
import { formatNumber, parseDecimal } from "@/lib/formato";
import {
  EMERGENCY_LINE,
  INDIVIDUAL_LINE,
  INDIVIDUAL_LINE_CABLE,
  LGA_CABLE,
  OCCUPANCY_M2_PER_PERSON,
  PUBLIC_CONCURRENCE_CABLE,
  PUBLIC_CONCURRENCE_OCCUPANCY,
  PUBLIC_CONCURRENCE_PARKING_VEHICLES,
} from "@/lib/normativa/edificios";
import { selectionSummary, type BuildingAnalysis, type BuildingFloor, type BuildingUnit, type FloorSettings, type UnitSettings } from "@/lib/planos/edificio";
import type { PowerSource } from "@/lib/planos/enlace";
import { exportableUnits } from "@/lib/planos/extracto";
import { floorNameOf } from "@/lib/planos/plantas";
import { TELECOM_SERVICE_NAMES } from "@/lib/planos/simbolos-edificio";
import { TELECOM_CABLE_NAMES, telecomSelectionTotals, type TelecomCable } from "@/lib/planos/teleco";
import { networkMaterial, type NetworkMaterial } from "@/lib/planos/teleco-material";
import { DEFAULT_RTV_SETTINGS, calculateRtvLevels, settingsForAnotherBuilding, type RtvSettings } from "@/lib/planos/teleco-niveles";
import { telecomProcedure } from "@/lib/planos/teleco-procedimiento";
import { UNIT_TYPE_NAMES, type UnitType } from "@/lib/planos/unidades";
import { cn } from "@/lib/utils";
import { Tile } from "./casilla";
import { circuitColor, UNIT_TYPE_COLORS } from "./colores";
import { csvNumber, downloadText, toCsvText } from "./descargar";
import { BuildingModel, unitFloorNames, unitTypeLabel } from "./edificio-modelo";
import {
  TELECOM_SECTION_CLASS,
  TELECOM_SECTION_IDS,
  TelecomCommonCard,
  TelecomIndex,
  TelecomLevelsCard,
  TelecomNetworkCard,
  TelecomNetworkMaterial,
  TelecomProcedureCard,
  networkMaterialRows,
  telecomSections,
  telecomUnitsOnFloors,
} from "./teleco-red-vista";
import type { BuildingModelKind, ModelSelection } from "./visor-tipos";

interface BuildingViewProps {
  building: BuildingAnalysis;
  /** Hay un análisis nuevo en marcha (lo de ahora es del anterior). */
  busy: boolean;
  floorSettings: Record<string, FloorSettings>;
  unitSettings: Record<string, UnitSettings>;
  onFloorSettings: (key: string, next: FloorSettings) => void;
  onUnitSettings: (key: string, next: UnitSettings) => void;
}

/** Identificador de la tarjeta del modelo, para llevar la página hasta ella. */
const MODEL_CARD_ID = "modelo-del-edificio";

const CABLES: TelecomCable[] = ["utp", "coax", "fiber"];

const UNIT_WORDS: Record<Exclude<UnitType, "common">, [string, string]> = {
  dwelling: ["vivienda", "viviendas"],
  premises: ["local comercial", "locales comerciales"],
  office: ["oficina", "oficinas"],
  garage: ["garaje", "garajes"],
};

const TYPE_OPTIONS: ReadonlyArray<{
  value: Exclude<UnitType, "common">;
  label: string;
}> = [
  { value: "dwelling", label: UNIT_TYPE_NAMES.dwelling },
  { value: "premises", label: UNIT_TYPE_NAMES.premises },
  { value: "office", label: UNIT_TYPE_NAMES.office },
  { value: "garage", label: UNIT_TYPE_NAMES.garage },
];

const NAME_ORDER = new Intl.Collator("es", {
  numeric: true,
  sensitivity: "base",
});

/** Unidades de abajo arriba y, en cada planta, por su nombre («1ºA», «1ºB»...). Las zonas comunes, que pasan por todas las plantas, al final. */
function sortUnits(units: BuildingUnit[], building: BuildingAnalysis): BuildingUnit[] {
  const floorIndex = new Map(building.floors.map((floor, index) => [floor.key, index]));
  const lowest = (unit: BuildingUnit) => Math.min(...unit.parts.map((part) => floorIndex.get(part.floorKey) ?? Infinity));
  return [...units].sort((a, b) => Number(a.type === "common") - Number(b.type === "common") || lowest(a) - lowest(b) || NAME_ORDER.compare(a.name, b.name));
}

const POWER_SOURCE_NAMES: Record<PowerSource, string> = {
  basic: "Electrificación básica",
  high: "Electrificación elevada",
  premises: "100 W/m², mínimo 3.450 W",
  garage: "Garaje (W/m² según ventilación)",
  common: "Servicios generales (dato)",
  missing: "Falta el dato",
};

/** Plantas que se pueden elegir como nivel: sótanos, baja, entreplanta, de la 1ª a la 30ª y las de arriba. */
const LEVEL_RANKS = [-3, -2, -1, -0.5, 0, 0.5, ...Array.from({ length: 30 }, (_, index) => index + 1), 1000, 1001, 1002, 1003];

const REPEAT_OPTIONS = Array.from({ length: 30 }, (_, index) => ({
  value: String(index + 1),
  label: index === 0 ? "No se repite" : `${index + 1} veces`,
}));

const section = (value: number): string => formatNumber(value, value % 1 === 0 ? 0 : 1);
const text = (value: number): string => String(Math.round(value * 100) / 100).replace(".", ",");

/** «a», «a y b», «a, b y c». */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

function unitsSentence(units: Record<UnitType, number>): string {
  const parts = (Object.keys(UNIT_WORDS) as Array<keyof typeof UNIT_WORDS>)
    .filter((type) => units[type] > 0)
    .map((type) => `${units[type]} ${units[type] === 1 ? UNIT_WORDS[type][0] : UNIT_WORDS[type][1]}`);
  return parts.length > 0 ? joinNames(parts) : "sin viviendas, locales ni oficinas";
}

/** Peor estado de una lista (rojo antes que ámbar antes que verde). */
function worstStatus(statuses: Array<ComplianceStatus | null>): ComplianceStatus | null {
  if (statuses.includes("no-cumple")) return "no-cumple";
  if (statuses.includes("limite")) return "limite";
  if (statuses.includes("cumple")) return "cumple";
  return null;
}

/** Avisos sin repetir (el mismo aviso puede salir en varias plantas). */
function uniqueWarnings(lists: CalcWarning[][]): CalcWarning[] {
  const seen = new Set<string>();
  const out: CalcWarning[] = [];
  for (const warning of lists.flat()) {
    const key = `${warning.code}|${warning.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(warning);
  }
  return out;
}

function SheetRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium text-foreground">{children}</dd>
    </>
  );
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

function electricCsv(building: BuildingAnalysis, floors: BuildingFloor[]): string {
  const number = csvNumber;
  const unitName = new Map(building.units.map((unit) => [unit.key, unit.name]));
  const summary = selectionSummary(
    building,
    floors.map((floor) => floor.key),
  );
  const rows: string[][] = [
    ["Plantas", floors.map((floor) => (floor.repeat > 1 ? `${floor.name} (x${floor.repeat})` : floor.name)).join(", ")],
    [],
    [
      "Planta",
      "Veces que se repite",
      "Unidad",
      "Circuito",
      "Uso",
      "Puntos en la planta",
      "Magnetotérmico (A)",
      "Sección (mm²)",
      "Tubo (mm)",
      "Tubo con margen (m)",
      "Conductor con margen (m)",
      "Caída de tensión del circuito (%)",
    ],
  ];
  for (const floor of floors) {
    for (const circuit of floor.analysis.circuits) {
      rows.push([
        floor.name,
        String(floor.repeat),
        unitName.get(circuit.unitKey ?? "") ?? "",
        circuit.id,
        circuit.name,
        String(circuit.pointIds.length),
        String(circuit.breakerA),
        number(circuit.sectionMm2, 1),
        String(circuit.conduitMm),
        number(circuit.conduitOrderM),
        number(circuit.cableOrderM),
        number(circuit.dropPercent),
      ]);
    }
  }
  rows.push([], ["Material de estas plantas", "Metros con margen"]);
  for (const row of summary.totals.cableBySection) rows.push([`Conductor de ${number(row.sectionMm2, 1)} mm²`, number(row.meters)]);
  for (const row of summary.totals.conduitByDiameter) rows.push([`Tubo de ${row.diameterMm} mm`, number(row.meters)]);
  const links = building.links;
  if (links.lines.length > 0) {
    rows.push(
      [],
      ["Derivación individual (todo el edificio)", "Potencia (W)", "Fases", "Longitud (m)", "Sección fase y neutro (mm²)", "Protección (mm²)", "Tubo (mm)", "Caída de tensión (%)"],
      ...links.lines.map((line) => [
        line.name,
        line.powerW !== null ? number(line.powerW, 0) : "",
        String(line.phases),
        line.lengthM !== null ? number(line.lengthM) : "",
        number(line.sectionMm2, 1),
        number(line.protectionMm2, 1),
        String(line.conduitMm),
        line.dropPercent !== null ? number(line.dropPercent) : "",
      ]),
    );
    if (links.general) {
      const general = links.general;
      rows.push([], ["Línea general de alimentación", "Potencia (W)", "Longitud (m)", "Sección (mm²)", "Neutro (mm²)", "Tubo (mm)", "Caída de tensión (%)"]);
      rows.push([
        "LGA",
        number(general.powerW, 0),
        number(general.lengthM),
        number(general.sectionMm2, 1),
        number(general.neutralMm2, 1),
        String(general.conduitMm),
        number(general.dropPercent),
      ]);
    }
    rows.push([], ["Material de las derivaciones (todo el edificio)", "Metros con margen"]);
    for (const row of links.totals.cableBySection) rows.push([`Conductor de ${number(row.sectionMm2, 1)} mm²`, number(row.orderM)]);
    rows.push([`Tubo de ${INDIVIDUAL_LINE.minConduitMm} mm o más`, number(links.totals.conduitOrderM)]);
    rows.push(["Tubos de reserva", number(links.totals.spareConduitOrderM)]);
    rows.push([`Hilo de mando de ${number(INDIVIDUAL_LINE.controlWireMm2, 1)} mm²`, number(links.totals.controlWireOrderM)]);
  }
  return toCsvText(rows);
}

function telecomCsv(building: BuildingAnalysis, floors: BuildingFloor[], network: NetworkMaterial | null): string {
  const number = csvNumber;
  const keys = new Set(floors.map((floor) => floor.key));
  const floorName = new Map(building.floors.map((floor) => [floor.key, floor.name]));
  const totals = telecomSelectionTotals(building.telecom, [...keys], building.options.plan.marginPercent);
  const rows: string[][] = [
    ["Plantas", floors.map((floor) => (floor.repeat > 1 ? `${floor.name} (x${floor.repeat})` : floor.name)).join(", ")],
    [],
    ["Planta", "Unidad", "Estancia", "Servicios", "Longitud desde el PAU (m)", "Copias"],
  ];
  const place = new Map(sortUnits(building.units, building).map((unit, index) => [unit.key, index]));
  const units = [...building.telecom.units].sort((a, b) => (place.get(a.unitKey) ?? Infinity) - (place.get(b.unitKey) ?? Infinity));
  for (const unit of units) {
    for (const outlet of unit.outlets) {
      if (!keys.has(outlet.floorKey)) continue;
      rows.push([
        floorName.get(outlet.floorKey) ?? "",
        unit.name,
        outlet.roomName,
        outlet.services.map((service) => TELECOM_SERVICE_NAMES[service]).join(" + "),
        number(outlet.lengthM),
        String(unit.copies),
      ]);
    }
  }
  rows.push([], ["Material de estas plantas", "Metros con margen"]);
  for (const cable of CABLES) if (totals.cablesOrderM[cable] > 0) rows.push([TELECOM_CABLE_NAMES[cable], number(totals.cablesOrderM[cable])]);
  rows.push(["Tubo de la red interior de usuario", number(totals.interiorConduitOrderM)]);
  if (totals.secondaryConduitOrderM > 0) rows.push(["Tubo de la canalización secundaria", number(totals.secondaryConduitOrderM)]);
  if (building.telecom.riser) rows.push([], ["Canalización principal (todo el edificio, sin margen)", number(building.telecom.riser.lengthM)]);
  if (network) rows.push([], ...networkMaterialRows(network));
  return toCsvText(rows);
}

// ---------------------------------------------------------------------------
// Partes
// ---------------------------------------------------------------------------

/** Una vivienda, local u oficina con sus circuitos y sus ajustes. */
function UnitItem({
  unit,
  building,
  settings,
  onSettings,
  onShow,
}: {
  unit: BuildingUnit;
  building: BuildingAnalysis;
  settings: UnitSettings;
  onSettings: (next: UnitSettings) => void;
  onShow: () => void;
}) {
  const circuits = building.circuits.filter((circuit) => circuit.unitKey === unit.key);
  const status = worstStatus(circuits.map((circuit) => circuit.status));
  const multiFloor = unit.parts.length > 1;
  const details = [unitTypeLabel(unit), unitFloorNames(unit, building)];
  if (unit.type !== "common") details.push(`${formatNumber(unit.areaM2, 1)} m²`);
  details.push(`${circuits.length} ${circuits.length === 1 ? "circuito" : "circuitos"}`);
  // Lo de dentro (tabla de circuitos y ajustes) solo se dibuja al abrirla: con muchas unidades, la página va más ligera.
  const [open, setOpen] = useState(false);
  return (
    <li className="border-b border-border last:border-b-0">
      <details className="group" onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/50 sm:px-6 [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="mt-1 size-3 shrink-0 rounded-[3px]" style={{ backgroundColor: UNIT_TYPE_COLORS[unit.type] }} />
          <span className="min-w-0 flex-1">
            <span className="block text-[0.9375rem] leading-snug font-medium text-foreground">
              {unit.name}
              {unit.copies > 1 ? <span className="font-mono text-sm text-muted-foreground"> ×{unit.copies}</span> : null}
            </span>
            <span className="block text-sm leading-snug text-muted-foreground">{details.join(" · ")}</span>
          </span>
          {status ? <StatusLight status={status} size="sm" className="max-sm:hidden" /> : null}
          <span aria-hidden className="mt-0.5 text-muted-foreground transition-transform group-open:rotate-90">
            ›
          </span>
        </summary>
        {open ? (
          <div className="flex flex-col gap-4 px-4 pb-5 sm:px-6">
            {unit.type === "common" && unit.garageAreaM2 > 0 ? (
              <ToggleField
                label="Pública concurrencia (ITC-BT-28)"
                detail={`Tiene ${formatNumber(unit.garageAreaM2, 0)} m² de garaje. Un garaje cerrado y cubierto para más de ${PUBLIC_CONCURRENCE_PARKING_VEHICLES} vehículos es de pública concurrencia: márcalo si es así.`}
                checked={unit.publicConcurrence}
                onChange={(value) => onSettings({ ...settings, publicConcurrence: value })}
              />
            ) : null}
            {unit.type !== "common" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <SelectField
                  label="Tipo"
                  options={TYPE_OPTIONS}
                  value={unit.type as Exclude<UnitType, "common">}
                  onChange={(value) => onSettings({ ...settings, type: value })}
                  hint={
                    unit.typeSource === "label"
                      ? "Sale del rótulo del plano."
                      : unit.typeSource === "guessed"
                        ? "Deducido por sus estancias: cámbialo si no es así."
                        : "Elegido a mano."
                  }
                />
                {unit.type === "premises" || unit.type === "office" || unit.type === "garage" ? (
                  <ToggleField
                    label="Pública concurrencia (ITC-BT-28)"
                    detail={
                      unit.type === "garage"
                        ? `Un garaje cerrado y cubierto para más de ${PUBLIC_CONCURRENCE_PARKING_VEHICLES} vehículos lo es sea cual sea su ocupación: márcalo si es así.`
                        : unit.publicConcurrenceSource === "use"
                          ? "Por su rótulo (bar, restaurante, hotel...) lo es sea cual sea su ocupación."
                          : unit.occupancy !== null
                            ? `Ocupación: ${unit.occupancy} personas (1 por cada ${formatNumber(OCCUPANCY_M2_PER_PERSON, 1)} m² sin aseos ni pasillos). ${
                                unit.type === "premises"
                                  ? `Se marca sola por encima de ${PUBLIC_CONCURRENCE_OCCUPANCY.commercialAndOffices}.`
                                  : `Márcala si la oficina recibe público y pasa de ${PUBLIC_CONCURRENCE_OCCUPANCY.commercialAndOffices}.`
                              }`
                            : undefined
                    }
                    checked={unit.publicConcurrence}
                    onChange={(value) => onSettings({ ...settings, publicConcurrence: value })}
                  />
                ) : null}
              </div>
            ) : null}

            {unit.dwelling ? (
              <p className="text-sm leading-relaxed text-muted-foreground">
                La ITC-BT-25 pide electrificación {unit.dwelling.gradeName.toLowerCase()}: al menos {formatNumber(unit.dwelling.minPowerW, 0)} W de potencia prevista y{" "}
                {unit.dwelling.rcdCount} {unit.dwelling.rcdCount === 1 ? "interruptor diferencial" : "interruptores diferenciales"}.
              </p>
            ) : null}
            {unit.publicConcurrence ? (
              <p className="text-sm leading-relaxed text-muted-foreground">
                De pública concurrencia: el alumbrado va repartido de forma que el corte de una línea no apague más de la tercera parte de las lámparas, el alumbrado de
                emergencia va en líneas de {EMERGENCY_LINE.maxPoints} puntos como máximo (lo que pide la instrucción con fuente central; aquí se aplica también con aparatos
                autónomos) y los cables tienen que ser {PUBLIC_CONCURRENCE_CABLE.toLowerCase()}.
              </p>
            ) : null}

            {circuits.length > 0 ? (
              <DataTable
                caption={`Circuitos de ${unit.name}`}
                columns={[
                  { header: "Circuito" },
                  ...(multiFloor ? [{ header: "Plantas", className: "max-sm:hidden" }] : []),
                  {
                    header: "Puntos",
                    numeric: true,
                    className: "max-sm:hidden",
                  },
                  {
                    header: "PIA",
                    numeric: true,
                    title: "Interruptor automático, en amperios",
                    className: "max-sm:hidden",
                  },
                  {
                    header: "Sección",
                    numeric: true,
                    title: "Sección del conductor, en mm²",
                    className: "max-sm:hidden",
                  },
                  {
                    header: "Tubo",
                    numeric: true,
                    title: "Metros de tubo con el margen",
                  },
                  {
                    header: "Conductor",
                    numeric: true,
                    title: "Metros de conductor con el margen",
                    className: "max-sm:hidden",
                  },
                  {
                    header: "Caída",
                    numeric: true,
                    title: "Caída de tensión hasta el punto más alejado",
                  },
                ]}
                rows={circuits.map((circuit) => ({
                  key: circuit.id,
                  cells: [
                    <span key="name" className="flex items-start gap-2">
                      <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: circuitColor(circuit.code) }} />
                      <span>
                        {circuit.code}
                        <span className="block text-sm font-normal text-muted-foreground">{circuit.name}</span>
                        <span className="block text-sm font-normal text-muted-foreground sm:hidden">
                          {circuit.pointIds.length} {circuit.pointIds.length === 1 ? "punto" : "puntos"} · {circuit.breakerA} A · {section(circuit.sectionMm2)} mm² ·{" "}
                          {formatNumber(circuit.cableOrderM, 1)} m de conductor
                        </span>
                        {circuit.warnings.map((warning) => (
                          <span key={warning.code} className="mt-1 block text-sm font-normal text-warn-text">
                            {warning.message}
                          </span>
                        ))}
                        <span className="mt-2 block sm:hidden">
                          <StatusLight status={circuit.status} size="sm" />
                        </span>
                      </span>
                    </span>,
                    ...(multiFloor
                      ? [
                          building.floors
                            .filter((floor) => circuit.floorKeys.includes(floor.key))
                            .map((floor) => floor.name)
                            .join(", "),
                        ]
                      : []),
                    circuit.pointIds.length,
                    `${circuit.breakerA} A`,
                    `${section(circuit.sectionMm2)} mm²`,
                    `${formatNumber(circuit.conduitOrderM, 1)} m`,
                    `${formatNumber(circuit.cableOrderM, 1)} m`,
                    <span key="drop" className="inline-flex items-center justify-end gap-2">
                      {formatNumber(circuit.dropPercent, 2)} %
                      <StatusLight status={circuit.status} size="sm" className="max-sm:hidden" />
                    </span>,
                  ],
                }))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                {unit.type === "common" ? "Sin cuadro de servicios generales dibujado: sus puntos no se miden." : "Sin circuitos: no tiene cuadro dibujado o no tiene puntos."}
              </p>
            )}

            {unit.warnings.map((warning) => (
              <p key={warning.code} className="text-sm text-warn-text">
                {warning.message}
              </p>
            ))}

            <div>
              <Button variant="outline" size="compact" onClick={onShow}>
                <ScanSearch aria-hidden />
                Ver en el modelo
              </Button>
            </div>
          </div>
        ) : null}
      </details>
    </li>
  );
}

/** Derivaciones individuales, línea general de alimentación y previsión de cargas. */
function LinksCard({ building }: { building: BuildingAnalysis }) {
  const links = building.links;
  const floorName = new Map(building.floors.map((floor) => [floor.key, floor.name]));
  const forecast = links.forecast;
  const general = links.general;
  const where =
    links.arrangement === "concentrated" && links.meters[0]
      ? `Contadores centralizados en ${floorName.get(links.meters[0].floorKey)?.toLowerCase() ?? "una planta"}.`
      : links.arrangement === "byFloors"
        ? `Contadores en ${links.meters.length} sitios: ${joinNames(links.meters.map((meters) => `${floorName.get(meters.floorKey) ?? ""} (${meters.lines})`))}.`
        : links.arrangement === "single"
          ? "Un solo usuario: el contador va junto a la caja general de protección y no hay línea general de alimentación."
          : "No se ha encontrado la centralización de contadores en el plano.";
  return (
    <Card className="overflow-hidden p-4 sm:p-6">
      <h2 className="panel-title mb-1">Derivaciones individuales y línea general</h2>
      <p className="mb-4 text-sm leading-relaxed text-muted-foreground">{where} Son de todo el edificio: no cambian al elegir plantas.</p>
      {links.lines.length > 0 ? (
        <DataTable
          caption="Derivaciones individuales con su longitud, sección, tubo y caída de tensión"
          columns={[
            { header: "Derivación" },
            { header: "Potencia", numeric: true, className: "max-sm:hidden" },
            { header: "Longitud", numeric: true, className: "max-sm:hidden" },
            {
              header: "Sección",
              numeric: true,
              title: "Fase y neutro, en mm²",
            },
            {
              header: "Tubo Ø",
              numeric: true,
              title: "Diámetro exterior mínimo del tubo, en mm",
              className: "max-sm:hidden",
            },
            {
              header: "Caída",
              numeric: true,
              title: "Caída de tensión en la derivación",
            },
          ]}
          rows={links.lines.map((line) => ({
            key: line.key,
            cells: [
              <span key="name">
                {line.name}
                <span className="block text-sm font-normal text-muted-foreground">
                  {UNIT_TYPE_NAMES[line.type]} · {line.phases === 3 ? "trifásica" : "monofásica"} · {POWER_SOURCE_NAMES[line.powerSource]}
                </span>
                <span className="block text-sm font-normal text-muted-foreground sm:hidden">
                  {line.powerW !== null ? `${formatNumber(line.powerW, 0)} W · ` : ""}
                  {line.lengthM !== null ? `${formatNumber(line.lengthM, 1)} m · ` : ""}
                  tubo de {line.conduitMm} mm
                </span>
                {line.warnings.map((warning) => (
                  <span key={warning.code} className="mt-1 block text-sm font-normal text-warn-text">
                    {warning.message}
                  </span>
                ))}
                {line.status ? (
                  <span className="mt-2 block sm:hidden">
                    <StatusLight status={line.status} size="sm" />
                  </span>
                ) : null}
              </span>,
              line.powerW !== null ? `${formatNumber(line.powerW, 0)} W` : "—",
              line.lengthM !== null ? `${formatNumber(line.lengthM, 1)} m` : "—",
              <span key="section">
                {line.polarConductors} × {section(line.sectionMm2)} mm²
                <span className="block text-xs font-normal whitespace-normal text-muted-foreground">+ protección {section(line.protectionMm2)} mm²</span>
                {line.raisedBy ? (
                  <span className="block text-xs font-normal whitespace-normal text-warn-text">{line.raisedBy === "drop" ? "subida por caída" : "subida por intensidad"}</span>
                ) : null}
              </span>,
              `${line.conduitMm} mm${line.conduits > 1 ? ` ×${line.conduits}` : ""}`,
              line.dropPercent !== null ? (
                <span key="drop" className="inline-flex items-center justify-end gap-2">
                  {formatNumber(line.dropPercent, 2)} %{line.status ? <StatusLight status={line.status} size="sm" className="max-sm:hidden" /> : null}
                </span>
              ) : (
                "—"
              ),
            ],
          }))}
        />
      ) : null}

      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        {general ? (
          <div>
            <h3 className="mb-2 text-lg leading-tight font-bold text-foreground">Línea general de alimentación (ITC-BT-14)</h3>
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm">
              <SheetRow label="Potencia que lleva">{formatNumber(general.powerW, 0)} W</SheetRow>
              <SheetRow label="Longitud">{formatNumber(general.lengthM, 1)} m</SheetRow>
              <SheetRow label="Sección de fase">{section(general.sectionMm2)} mm²</SheetRow>
              <SheetRow label="Neutro">{section(general.neutralMm2)} mm²</SheetRow>
              <SheetRow label="Tubo">{general.conduitMm} mm</SheetRow>
              <SheetRow label={general.ampacityA !== null ? `Intensidad (el cable admite ${formatNumber(general.ampacityA, 0)} A)` : "Intensidad"}>
                {formatNumber(general.currentA, 1)} A
              </SheetRow>
              <div className="col-span-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <dt className="text-muted-foreground">Caída de tensión (límite {formatNumber(general.dropLimitPercent, 1)} %)</dt>
                <dd className="inline-flex items-center gap-2 font-medium text-foreground">
                  {formatNumber(general.dropPercent, 2)} %
                  <StatusLight status={general.status} size="sm" />
                </dd>
              </div>
            </dl>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Cable: {LGA_CABLE.toLowerCase()}.</p>
          </div>
        ) : null}
        {forecast ? (
          <div>
            <h3 className="mb-2 text-lg leading-tight font-bold text-foreground">Previsión de cargas (ITC-BT-10)</h3>
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm">
              {forecast.dwellings > 0 ? (
                <>
                  <SheetRow label={`Viviendas (${forecast.dwellings}), media ${formatNumber(forecast.meanDwellingPowerW, 0)} W × ${formatNumber(forecast.simultaneity, 1)}`}>
                    {formatNumber(forecast.dwellingsLoadW, 0)} W
                  </SheetRow>
                </>
              ) : null}
              <SheetRow label="Servicios generales">{forecast.commonServicesW > 0 ? `${formatNumber(forecast.commonServicesW, 0)} W` : "sin dato"}</SheetRow>
              {forecast.premisesLoadW > 0 ? <SheetRow label="Locales y oficinas">{formatNumber(forecast.premisesLoadW, 0)} W</SheetRow> : null}
              {forecast.garageLoadW > 0 ? <SheetRow label="Garaje">{formatNumber(forecast.garageLoadW, 0)} W</SheetRow> : null}
              <div className="col-span-2 mt-1 flex items-center justify-between gap-4 border-t border-border pt-1.5">
                <dt className="font-medium text-foreground">Total del edificio</dt>
                <dd className="font-mono font-semibold text-foreground">{formatNumber(forecast.totalW / 1000, 2)} kW</dd>
              </div>
            </dl>
          </div>
        ) : null}
      </div>

      {links.lines.length > 0 ? (
        <div className="mt-6">
          <h3 className="mb-3 text-lg leading-tight font-bold text-foreground">Material de las derivaciones</h3>
          <DataTable
            caption="Material de las derivaciones individuales"
            columns={[{ header: "Material" }, { header: "Metros", numeric: true }]}
            rows={[
              ...links.totals.cableBySection.map((row) => ({
                key: `di-${row.sectionMm2}`,
                cells: [`Conductor de ${section(row.sectionMm2)} mm²`, `${formatNumber(row.orderM, 1)} m`],
              })),
              {
                key: "di-tubo",
                cells: [`Tubo de ${INDIVIDUAL_LINE.minConduitMm} mm o más`, `${formatNumber(links.totals.conduitOrderM, 1)} m`],
              },
              ...(links.totals.spareConduitOrderM > 0
                ? [
                    {
                      key: "di-reserva",
                      cells: [`Tubos de reserva (${links.meters.reduce((sum, meters) => sum + meters.spareConduits, 0)})`, `${formatNumber(links.totals.spareConduitOrderM, 1)} m`],
                    },
                  ]
                : []),
              {
                key: "di-mando",
                cells: [
                  `Hilo de mando de ${section(INDIVIDUAL_LINE.controlWireMm2)} mm² (${INDIVIDUAL_LINE.controlWireColor})`,
                  `${formatNumber(links.totals.controlWireOrderM, 1)} m`,
                ],
              },
            ]}
          />
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Cable: {INDIVIDUAL_LINE_CABLE.toLowerCase()}.</p>
        </div>
      ) : null}
    </Card>
  );
}

/** Red interior de cada unidad y lo que le falta para los mínimos. */
function TelecomUnitsCard({ building, floorKeys }: { building: BuildingAnalysis; floorKeys: ReadonlyArray<string> }) {
  const place = new Map(sortUnits(building.units, building).map((unit, index) => [unit.key, index]));
  const units = telecomUnitsOnFloors(building, floorKeys).sort((a, b) => (place.get(a.unitKey) ?? Infinity) - (place.get(b.unitKey) ?? Infinity));
  if (units.length === 0) return null;
  return (
    <Card id={TELECOM_SECTION_IDS.units} className={cn("overflow-hidden p-4 sm:p-6", TELECOM_SECTION_CLASS)}>
      <h2 className="panel-title mb-1">Redes interiores de usuario</h2>
      <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
        En estrella desde el PAU: un cable por toma y por servicio. Metros sin el margen, de una sola vivienda o local.
      </p>
      <DataTable
        caption="Red interior de cada vivienda, local y oficina"
        columns={[
          { header: "Unidad" },
          {
            header: "Tomas",
            numeric: true,
            title: "Registros de toma dibujados y, debajo, el mínimo del reglamento",
          },
          {
            header: "Pares",
            numeric: true,
            title: "Cable de pares trenzados, en metros",
            className: "max-sm:hidden",
          },
          {
            header: "Coaxial",
            numeric: true,
            title: "Cable coaxial, en metros",
            className: "max-sm:hidden",
          },
          {
            header: "Fibra",
            numeric: true,
            title: "Cable de fibra óptica, en metros",
            className: "max-sm:hidden",
          },
          {
            header: "Tubo",
            numeric: true,
            title: "Tubo de la red interior, en metros",
          },
        ]}
        rows={units.map((unit) => ({
          key: unit.unitKey,
          cells: [
            <span key="name">
              {unit.name}
              {unit.copies > 1 ? <span className="font-mono text-sm text-muted-foreground"> ×{unit.copies}</span> : null}
              <span className="block text-sm font-normal text-muted-foreground">
                {UNIT_TYPE_NAMES[unit.type]} · PAU {unit.pau ? (unit.pau.source === "drawn" ? "dibujado" : "supuesto") : "sin encontrar"}
              </span>
              <span className="block text-sm font-normal text-muted-foreground sm:hidden">
                {CABLES.filter((cable) => unit.cablesM[cable] > 0)
                  .map((cable) => `${formatNumber(unit.cablesM[cable], 1)} m de ${cable === "utp" ? "pares" : cable === "coax" ? "coaxial" : "fibra"}`)
                  .join(" · ")}
              </span>
              {unit.required === null ? null : unit.missing.length === 0 ? (
                <span className="mt-1 block text-sm font-normal text-ok-text">Llega a los mínimos del reglamento.</span>
              ) : (
                <span className="mt-1 block text-sm font-normal text-warn-text">
                  Faltan {unit.missing.map((item) => `${item.count} de ${TELECOM_SERVICE_NAMES[item.service].toLowerCase()}`).join(", ")}.
                </span>
              )}
              {unit.warnings
                .filter((warning) => warning.code !== "outlets-missing")
                .map((warning) => (
                  <span key={warning.code} className="mt-1 block text-sm font-normal text-warn-text">
                    {warning.message}
                  </span>
                ))}
            </span>,
            unit.required ? (
              <span key="outlets">
                {unit.outlets.length}
                <span className="block font-sans text-sm font-normal text-muted-foreground">mín. {unit.required.totalRegisters}</span>
              </span>
            ) : (
              unit.outlets.length
            ),
            unit.cablesM.utp > 0 ? `${formatNumber(unit.cablesM.utp, 1)} m` : "—",
            unit.cablesM.coax > 0 ? `${formatNumber(unit.cablesM.coax, 1)} m` : "—",
            unit.cablesM.fiber > 0 ? `${formatNumber(unit.cablesM.fiber, 1)} m` : "—",
            `${formatNumber(unit.conduitM, 1)} m`,
          ],
        }))}
      />
      <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
        «Tomas» son los registros de toma dibujados y, debajo, el mínimo que pide el reglamento (RD 346/2011 con la Orden ECE/983/2019). Un registro con dos servicios cuenta en los dos.
      </p>
    </Card>
  );
}

/** Ajustes de una planta: nivel, repeticiones y alturas. */
function FloorRow({
  floor,
  settings,
  onSettings,
  units,
  defaults,
}: {
  floor: BuildingFloor;
  settings: FloorSettings;
  onSettings: (next: FloorSettings) => void;
  units: number;
  /** Alturas de los ajustes de la medición (las que se usan con el campo vacío). */
  defaults: { clearHeightM: number; heightM: number };
}) {
  const [clear, setClear] = useState(settings.clearHeightM !== undefined ? text(settings.clearHeightM) : "");
  const [height, setHeight] = useState(settings.heightM !== undefined ? text(settings.heightM) : "");
  // Si los ajustes cambian por fuera (otro plano, ajustes borrados), los campos los siguen.
  const [seen, setSeen] = useState({ clear: settings.clearHeightM, height: settings.heightM });
  if (seen.clear !== settings.clearHeightM || seen.height !== settings.heightM) {
    setSeen({ clear: settings.clearHeightM, height: settings.heightM });
    if (seen.clear !== settings.clearHeightM) setClear(settings.clearHeightM !== undefined ? text(settings.clearHeightM) : "");
    if (seen.height !== settings.heightM) setHeight(settings.heightM !== undefined ? text(settings.heightM) : "");
  }
  const levels = LEVEL_RANKS.includes(floor.rank) ? LEVEL_RANKS : [...LEVEL_RANKS, floor.rank].sort((a, b) => a - b);

  // Las dos alturas se comprueban juntas: el techo tiene que quedar por debajo del suelo
  // de la planta de arriba, con 10 cm de forjado como mínimo.
  const check = (rawClear: string, rawHeight: string) => {
    const clearValue = rawClear.trim() === "" ? defaults.clearHeightM : parseDecimal(rawClear);
    const heightValue = rawHeight.trim() === "" ? defaults.heightM : parseDecimal(rawHeight);
    const clearInRange = clearValue !== null && clearValue >= 2 && clearValue <= 6;
    const heightInRange = heightValue !== null && heightValue <= 10;
    const fits = clearInRange && heightInRange && clearValue + 0.1 <= heightValue + 1e-9;
    return {
      clearValue,
      heightValue,
      clearOk: clearInRange && (fits || !heightInRange),
      heightOk: heightInRange && (fits || !clearInRange),
    };
  };
  const state = check(clear, height);
  const clearInvalid = clear.trim() !== "" && !state.clearOk;
  const heightInvalid = height.trim() !== "" && !state.heightOk;
  const maxClear = Math.min(6, (state.heightOk && state.heightValue !== null ? state.heightValue : floor.heightM) - 0.1);
  const minHeight = (state.clearOk && state.clearValue !== null ? state.clearValue : floor.clearHeightM) + 0.1;
  const commit = (rawClear: string, rawHeight: string) => {
    const next = check(rawClear, rawHeight);
    const clearHeightM = rawClear.trim() === "" ? undefined : next.clearOk && next.clearValue !== null ? next.clearValue : settings.clearHeightM;
    const heightM = rawHeight.trim() === "" ? undefined : next.heightOk && next.heightValue !== null ? next.heightValue : settings.heightM;
    if (clearHeightM !== settings.clearHeightM || heightM !== settings.heightM) onSettings({ ...settings, clearHeightM, heightM });
  };
  const commitClear = (raw: string) => {
    setClear(raw);
    commit(raw, height);
  };
  const commitHeight = (raw: string) => {
    setHeight(raw);
    commit(clear, raw);
  };
  const [open, setOpen] = useState(false);
  return (
    <li className="border-b border-border last:border-b-0">
      <details className="group" onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/50 sm:px-6 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="block text-[0.9375rem] leading-snug font-medium text-foreground">
              {floor.name}
              {floor.repeat > 1 ? <span className="font-mono text-sm text-muted-foreground"> ×{floor.repeat}</span> : null}
            </span>
            <span className="block text-sm leading-snug text-muted-foreground">
              Cota {formatNumber(floor.elevationM, 2)} m · {formatNumber(floor.clearHeightM, 2)} m libres · {units} {units === 1 ? "unidad" : "unidades"}
              {floor.title ? ` · título «${floor.title}»` : " · sin título"}
            </span>
            {!floor.aligned ? <span className="block text-sm text-warn-text">No se ha podido superponer con la de abajo: se ha centrado.</span> : null}
          </span>
          <span aria-hidden className="mt-0.5 text-muted-foreground transition-transform group-open:rotate-90">
            ›
          </span>
        </summary>
        {open ? (
          <div className="grid gap-4 px-4 pb-5 sm:grid-cols-2 sm:px-6">
            <SelectField
              label="Qué planta es"
              options={levels.map((rank) => ({
                value: String(rank),
                // Una planta sin título entre dos niveles no tiene nombre de nivel: se usa el suyo.
                label: LEVEL_RANKS.includes(rank) ? floorNameOf(rank) : floor.name,
              }))}
              value={String(floor.rank)}
              onChange={(value) => {
                const rank = Number(value);
                onSettings({ ...settings, rank, name: floorNameOf(rank) });
              }}
              hint="Cambia su nombre y su sitio en el edificio."
            />
            <SelectField
              label="Planta tipo: se repite"
              options={REPEAT_OPTIONS}
              value={String(floor.repeat)}
              onChange={(value) => onSettings({ ...settings, repeat: Number(value) })}
              hint="Las plantas iguales se dibujan una vez y se cuentan tantas veces como se repiten."
            />
            <NumberField
              label="Altura libre de esta planta"
              unit="m"
              value={clear}
              onChange={commitClear}
              placeholder={text(floor.clearHeightM)}
              help="De suelo a techo. Vacío: la de los ajustes de la medición."
              warning={clearInvalid ? `Pon una altura entre 2 y ${text(maxClear)} m (menos que de suelo a suelo).` : undefined}
            />
            <NumberField
              label="De suelo a suelo"
              unit="m"
              value={height}
              onChange={commitHeight}
              placeholder={text(floor.heightM)}
              help="Hasta el suelo de la planta de encima, forjado incluido. Vacío: la de los ajustes."
              warning={heightInvalid ? `Pon una altura entre ${text(minHeight)} y 10 m.` : undefined}
            />
          </div>
        ) : null}
      </details>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Vista
// ---------------------------------------------------------------------------

export function BuildingView({ building, busy, floorSettings, unitSettings, onFloorSettings, onUnitSettings }: BuildingViewProps) {
  // Plantas elegidas; `null` = todo el edificio.
  const [chosen, setChosen] = useState<string[] | null>(null);
  const [model, setModel] = useState<BuildingModelKind>("electric");
  const [selectedUnit, setSelectedUnit] = useState<string | null>(null);
  // Circuito o punto elegido en el modelo (con su planta).
  const [selection, setSelection] = useState<ModelSelection | null>(null);
  // Plantas que se veían antes de tocar el rótulo de una planta para verla sola.
  const [isolatedFrom, setIsolatedFrom] = useState<{ chosen: string[] | null } | null>(null);
  // Ajustes de catálogo de la red de RTV (nivel de cabecera, pérdidas y derivador de cada planta), con el plano para el
  // que se pusieron: esta vista sigue montada al abrir otro edificio, y lo elegido a mano para uno no vale para el siguiente.
  const planKey = [...building.files.map((file) => file.name), ...building.floors.map((floor) => floor.key)].join("\n");
  const [rtvState, setRtvState] = useState<{ planKey: string; settings: RtvSettings }>({ planKey, settings: DEFAULT_RTV_SETTINGS });
  const rtvSettings = useMemo(() => (rtvState.planKey === planKey ? rtvState.settings : settingsForAnotherBuilding(rtvState.settings)), [rtvState, planKey]);
  const setRtvSettings = (settings: RtvSettings) => setRtvState({ planKey, settings });

  const allKeys = building.floors.map((floor) => floor.key);
  const kept = chosen ? allKeys.filter((key) => chosen.includes(key)) : [];
  const isAll = kept.length === 0 || kept.length === allKeys.length;
  const keys = isAll ? allKeys : kept;
  const floors = building.floors.filter((floor) => keys.includes(floor.key));

  // Sumas sencillas sobre lo ya medido: no hace falta guardarlas aparte.
  const summary = selectionSummary(building, keys);
  const whole = selectionSummary(building, allKeys);
  const margin = building.options.plan.marginPercent;
  const telecomTotals = telecomSelectionTotals(building.telecom, keys, margin);
  // Niveles, material y paso a paso de la red entera: se rehacen al cambiar un ajuste, sin leer el plano otra vez.
  const rtvLevels = useMemo(() => calculateRtvLevels(building.telecom, rtvSettings), [building.telecom, rtvSettings]);
  const networkList = useMemo(() => networkMaterial(building.telecom, rtvLevels, margin), [building.telecom, rtvLevels, margin]);
  const procedure = useMemo(() => {
    const names = new Map(building.floors.map((floor) => [floor.key, floor.name]));
    return telecomProcedure(building.telecom, rtvLevels, networkList, (key) => names.get(key) ?? "");
  }, [building, rtvLevels, networkList]);
  const activeUnit = selectedUnit && building.units.some((unit) => unit.key === selectedUnit) ? selectedUnit : null;

  const toggleFloor = (key: string) => {
    setIsolatedFrom(null);
    if (isAll) {
      setChosen([key]);
      return;
    }
    const next = keys.includes(key) ? keys.filter((item) => item !== key) : [...keys, key];
    setChosen(next.length === 0 || next.length === allKeys.length ? null : next);
  };

  // Tocar el rótulo de una planta en el 3D la deja sola; «Volver» enseña lo que se veía antes.
  const isolateFloor = (key: string) => {
    if (keys.length === 1 && keys[0] === key) return;
    setIsolatedFrom({ chosen });
    setChosen([key]);
  };
  const leaveIsolated = isolatedFrom
    ? () => {
        setChosen(isolatedFrom.chosen);
        setIsolatedFrom(null);
      }
    : null;

  const showUnit = (key: string) => {
    setSelection(null);
    setSelectedUnit(key);
    document.getElementById(MODEL_CARD_ID)?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start",
    });
  };

  const selectionName = isAll ? "Todo el edificio" : joinNames(floors.map((floor) => floor.name));
  const units = sortUnits(
    building.units.filter((unit) => unit.parts.some((part) => keys.includes(part.floorKey))),
    building,
  );
  const unitsByFloor = new Map(building.floors.map((floor) => [floor.key, floor.unitKeys.length]));
  const telecomCable = CABLES.reduce((sum, cable) => sum + telecomTotals.cablesOrderM[cable], 0);

  const generalWarnings = uniqueWarnings([building.warnings]);
  const modelWarnings =
    model === "electric"
      ? uniqueWarnings([building.links.warnings, ...floors.map((floor) => floor.analysis.warnings.filter((warning) => warning.code !== "unit-note"))])
      : uniqueWarnings([building.telecom.warnings]);
  const notes = uniqueWarnings(floors.map((floor) => floor.analysis.warnings.filter((warning) => warning.code === "unit-note")));

  return (
    <div className={cn("flex flex-col gap-6 transition-opacity", busy && "opacity-60")} aria-busy={busy}>
      {/* ----- Qué se ve ----- */}
      {/* En el móvil, el selector en poco alto y el modelo justo debajo: las cifras van después. */}
      <Card className="p-2 max-sm:-order-2 sm:p-6">
        <div className="flex flex-col gap-2 sm:gap-5 lg:flex-row lg:items-end lg:justify-between">
          {building.floors.length > 1 ? (
            <div className="min-w-0">
              <h2 className="panel-title max-sm:sr-only">Plantas</h2>
              <p className="mt-1 text-sm text-muted-foreground max-sm:sr-only">Toca una planta para verla sola y añade otras para verlas juntas.</p>
              <div role="group" aria-label="Plantas que se ven" className="flex gap-2 max-sm:overflow-x-auto max-sm:p-1 max-sm:[&>button]:shrink-0 sm:mt-3 sm:flex-wrap">
                <button
                  type="button"
                  aria-pressed={isAll}
                  onClick={() => {
                    setChosen(null);
                    setIsolatedFrom(null);
                  }}
                  className={cn(
                    "inline-flex min-h-11 items-center rounded-control border px-3.5 text-[0.9375rem] font-medium transition-colors",
                    isAll ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card text-foreground hover:bg-muted",
                  )}
                >
                  Todo el edificio
                </button>
                {building.floors.map((floor) => {
                  const pressed = !isAll && keys.includes(floor.key);
                  return (
                    <button
                      key={floor.key}
                      type="button"
                      aria-pressed={pressed}
                      onClick={() => toggleFloor(floor.key)}
                      className={cn(
                        "inline-flex min-h-11 items-center gap-1.5 rounded-control border px-3.5 text-[0.9375rem] font-medium transition-colors",
                        pressed ? "border-primary bg-primary-soft text-foreground" : "border-input bg-card text-foreground hover:bg-muted",
                      )}
                    >
                      {floor.name}
                      {floor.repeat > 1 ? <span className="font-mono text-xs text-muted-foreground">×{floor.repeat}</span> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <h2 className="panel-title max-sm:sr-only">{building.floors[0]?.name ?? "Planta"}</h2>
          )}
          <SegmentedField
            label="Modelo"
            options={[
              { value: "electric", label: "Electricidad" },
              { value: "telecom", label: "Telecomunicaciones" },
            ]}
            value={model}
            onChange={setModel}
            className="w-full shrink-0 max-sm:[&>legend]:sr-only max-[359px]:[&_label]:px-0.5 max-[359px]:[&_label]:text-[0.8125rem] lg:w-96"
          />
        </div>
      </Card>

      {/* ----- Resumen de lo elegido ----- */}
      <div>
        <p className="mb-3 text-[0.9375rem] text-foreground">
          <span className="font-semibold">{selectionName}</span>
          <span className="text-muted-foreground">
            {" "}
            · {summary.floors} {summary.floors === 1 ? "planta" : "plantas"} · {unitsSentence(summary.units)}
          </span>
        </p>
        {model === "electric" ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Tile label="Superficie útil" value={formatNumber(summary.areaM2, 0)} unit="m²" />
            <Tile label="Estancias" value={String(summary.rooms)} />
            <Tile label="Puntos" value={String(summary.points)} />
            <Tile label="Circuitos" value={String(summary.circuits)} />
            <Tile label="Tubo" value={formatNumber(summary.totals.conduitM, 0)} unit="m" />
            <Tile label="Conductor" value={formatNumber(summary.totals.cableM, 0)} unit="m" />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Tile label="Tomas" value={String(telecomTotals.outlets)} />
            <Tile label="PAU" value={String(telecomTotals.paus)} />
            <Tile label="Pares trenzados" value={formatNumber(telecomTotals.cablesOrderM.utp, 0)} unit="m" />
            <Tile label="Coaxial" value={formatNumber(telecomTotals.cablesOrderM.coax, 0)} unit="m" />
            <Tile label="Fibra óptica" value={formatNumber(telecomTotals.cablesOrderM.fiber, 0)} unit="m" />
            <Tile label="Tubo" value={formatNumber(telecomTotals.interiorConduitOrderM + telecomTotals.secondaryConduitOrderM, 0)} unit="m" />
          </div>
        )}
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {model === "electric"
            ? isAll
              ? `Circuitos de todo el edificio, con el ${formatNumber(margin, 0)} % de margen. Las derivaciones individuales van aparte, más abajo.`
              : `Todo el edificio: ${formatNumber(whole.totals.conduitM, 0)} m de tubo y ${formatNumber(whole.totals.cableM, 0)} m de conductor en los circuitos (las derivaciones van aparte).`
            : isAll
              ? `Redes interiores y canalización secundaria, con el ${formatNumber(margin, 0)} % de margen: ${formatNumber(telecomCable, 0)} m de cable en total.`
              : `Todo el edificio: ${building.telecom.totals.outlets} tomas, ${building.telecom.totals.paus} PAU y ${formatNumber(
                  CABLES.reduce((sum, cable) => sum + building.telecom.totals.cablesOrderM[cable], 0),
                  0,
                )} m de cable.`}
        </p>
        {model === "telecom" ? <TelecomIndex sections={telecomSections(building, keys)} /> : null}
        {model === "electric" && exportableUnits(building).length > 0 ? (
          <p className="mt-2 text-sm leading-snug text-muted-foreground">
            Cuando esté bien leído,{" "}
            <a href="#llevar-a-documentos" className="font-semibold text-primary-text underline underline-offset-4">
              haz el papeleo de cada vivienda o local: memoria, boletín y presupuesto
            </a>{" "}
            sin teclear lo medido.
          </p>
        ) : null}
      </div>

      {/* ----- Modelo ----- */}
      <BuildingModel
        id={MODEL_CARD_ID}
        building={building}
        floorKeys={keys}
        model={model}
        selectedUnit={activeUnit}
        onSelectUnit={(key) => {
          if (key) setSelection(null);
          setSelectedUnit(key);
        }}
        selection={selection}
        onSelect={(next) => {
          if (next) setSelectedUnit(null);
          setSelection(next);
        }}
        rtvLevels={rtvLevels}
        onIsolateFloor={isolateFloor}
        onLeaveIsolated={leaveIsolated}
      />

      {/* ----- Avisos ----- */}
      {generalWarnings.map((warning) => (
        <Notice key={`${warning.code}-${warning.message}`} tone="warn">
          {warning.message}
        </Notice>
      ))}
      {modelWarnings.map((warning) => (
        <Notice key={`${warning.code}-${warning.message}`} tone="warn">
          {warning.message}
        </Notice>
      ))}
      {notes.length > 0 ? (
        <Notice>
          {notes.map((note) => (
            <p key={note.message}>{note.message}</p>
          ))}
        </Notice>
      ) : null}

      {model === "electric" ? (
        <>
          {/* ----- Unidades ----- */}
          {units.length > 0 ? (
            <Card className="overflow-hidden p-4 sm:p-6">
              <h2 className="panel-title mb-1">Viviendas, locales y oficinas</h2>
              <p className="mb-4 text-sm leading-relaxed text-muted-foreground">
                Cada una con sus circuitos desde su propio cuadro. Ábrela para ver sus circuitos o para cambiar su tipo. Los locales y oficinas no siguen la tabla de circuitos de
                viviendas (ITC-BT-25): van en circuitos de alumbrado, de emergencia, de tomas y de cada receptor.
              </p>
              <ul className="-mx-4 border-t border-border sm:-mx-6">
                {units.map((unit) => (
                  <UnitItem
                    key={unit.key}
                    unit={unit}
                    building={building}
                    settings={unitSettings[unit.key] ?? {}}
                    onSettings={(next) => onUnitSettings(unit.key, next)}
                    onShow={() => showUnit(unit.key)}
                  />
                ))}
              </ul>
            </Card>
          ) : null}

          {building.links.lines.length > 0 || building.links.forecast ? <LinksCard building={building} /> : null}

          {/* ----- Material de lo elegido ----- */}
          {summary.totals.cableBySection.length > 0 ? (
            <Card className="overflow-hidden p-4 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="panel-title">Lista de material de los circuitos</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{selectionName}</p>
                </div>
                <Button
                  variant="outline"
                  size="compact"
                  onClick={() => downloadText(isAll ? "edificio-electricidad.csv" : "plantas-electricidad.csv", electricCsv(building, floors), "text/csv;charset=utf-8")}
                >
                  <Download aria-hidden />
                  Descargar en Excel (CSV)
                </Button>
              </div>
              <DataTable
                caption="Metros de conductor por sección y de tubo por diámetro de las plantas elegidas"
                columns={[{ header: "Material" }, { header: "Metros", numeric: true }]}
                rows={[
                  ...summary.totals.cableBySection.map((row) => ({
                    key: `cable-${row.sectionMm2}`,
                    cells: [`Conductor de ${section(row.sectionMm2)} mm²`, `${formatNumber(row.meters, 1)} m`],
                  })),
                  ...summary.totals.conduitByDiameter.map((row) => ({
                    key: `tubo-${row.diameterMm}`,
                    cells: [`Tubo de ${row.diameterMm} mm`, `${formatNumber(row.meters, 1)} m`],
                  })),
                ]}
              />
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                Con el {formatNumber(margin, 0)} % de margen y las plantas tipo contadas tantas veces como se repiten. El conductor cuenta fase, neutro y protección. El CSV lleva
                cada circuito planta a planta, las derivaciones individuales y la línea general.
              </p>
            </Card>
          ) : null}
        </>
      ) : (
        <>
          <TelecomNetworkCard building={building} levels={rtvLevels} material={networkList} selectedUnit={activeUnit} onShowUnit={showUnit} />
          <TelecomLevelsCard building={building} levels={rtvLevels} settings={rtvSettings} onSettings={setRtvSettings} onShowUnit={showUnit} />
          {/* Primero lo común, que es por donde baja y sube la señal; después, lo de dentro de cada vivienda o local. */}
          <TelecomCommonCard building={building} />
          <TelecomUnitsCard building={building} floorKeys={keys} />
          <Card id={TELECOM_SECTION_IDS.material} className={cn("overflow-hidden p-4 sm:p-6", TELECOM_SECTION_CLASS)}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="panel-title">Lista de material de telecomunicaciones</h2>
                <p className="mt-1 text-sm text-muted-foreground">{selectionName}</p>
              </div>
              <Button
                variant="outline"
                size="compact"
                onClick={() => downloadText(isAll ? "edificio-telecomunicaciones.csv" : "plantas-telecomunicaciones.csv", telecomCsv(building, floors, networkList), "text/csv;charset=utf-8")}
              >
                <Download aria-hidden />
                Descargar en Excel (CSV)
              </Button>
            </div>
            {/* Con la parte común debajo, cada tabla lleva su título: se ve de un vistazo qué cuenta cada una. */}
            {networkList ? <h3 className="mb-3 text-lg leading-tight font-bold text-foreground">Redes interiores y canalización secundaria</h3> : null}
            <DataTable
              caption="Metros de cable y de tubo de telecomunicaciones de las plantas elegidas"
              columns={[{ header: "Material" }, { header: "Metros", numeric: true }]}
              rows={[
                ...CABLES.filter((cable) => telecomTotals.cablesOrderM[cable] > 0).map((cable) => ({
                  key: cable,
                  cells: [TELECOM_CABLE_NAMES[cable], `${formatNumber(telecomTotals.cablesOrderM[cable], 1)} m`],
                })),
                {
                  key: "interior",
                  cells: ["Tubo de la red interior de usuario", `${formatNumber(telecomTotals.interiorConduitOrderM, 1)} m`],
                },
                ...(telecomTotals.secondaryConduitOrderM > 0
                  ? [
                      {
                        key: "secundaria",
                        cells: ["Tubo de la canalización secundaria", `${formatNumber(telecomTotals.secondaryConduitOrderM, 1)} m`],
                      },
                    ]
                  : []),
              ]}
            />
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              Con el {formatNumber(margin, 0)} % de margen y las plantas tipo contadas tantas veces como se repiten. La canalización secundaria es la de las unidades cuyo PAU está
              en estas plantas.
            </p>
            {networkList ? <TelecomNetworkMaterial material={networkList} marginPercent={margin} /> : null}
          </Card>
          {procedure ? <TelecomProcedureCard steps={procedure} /> : null}
        </>
      )}

      {/* ----- Plantas ----- */}
      <Card className="overflow-hidden p-4 sm:p-6">
        <h2 className="panel-title mb-1">Plantas del edificio</h2>
        <p className="mb-4 text-sm leading-relaxed text-muted-foreground">De abajo arriba. Abre una para cambiar qué planta es, cuántas veces se repite o sus alturas.</p>
        <ul className="-mx-4 border-t border-border sm:-mx-6">
          {building.floors.map((floor) => (
            <FloorRow
              key={floor.key}
              defaults={{ clearHeightM: building.options.plan.ceilingHeightM, heightM: building.options.floorHeightM }}
              floor={floor}
              settings={floorSettings[floor.key] ?? {}}
              onSettings={(next) => onFloorSettings(floor.key, next)}
              units={unitsByFloor.get(floor.key) ?? 0}
            />
          ))}
        </ul>
      </Card>
    </div>
  );
}
