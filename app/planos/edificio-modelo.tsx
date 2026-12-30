"use client";

// Tarjeta del modelo del edificio: el 3D (plantas apiladas o separadas) o la
// planta (las plantas una junto a otra), sus botones, la ficha de lo elegido
// (una unidad, un circuito o un mecanismo) y la leyenda del modelo que se está
// viendo (electricidad o telecomunicaciones), que sirve también de filtro.
// Todo lo que enseña sale de la medición (/lib/planos).

import dynamic from "next/dynamic";
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Box, Footprints, Layers, Map as MapIcon, Maximize2, Minimize2, Minus, Plus, RotateCcw, ScanSearch, X } from "lucide-react";
import { StatusLight } from "@/components/calculadora/status-light";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { ComplianceStatus } from "@/lib/calc/tipos";
import { formatCompact, formatNumber } from "@/lib/formato";
import { POINT_KIND_NAMES } from "@/lib/planos/clasificar";
import type { BuildingAnalysis, BuildingUnit } from "@/lib/planos/edificio";
import { TELECOM_SERVICE_NAMES } from "@/lib/planos/simbolos-edificio";
import { TELECOM_CABLE_NAMES } from "@/lib/planos/teleco";
import type { RtvLevels } from "@/lib/planos/teleco-niveles";
import { UNIT_TYPE_NAMES, type UnitType } from "@/lib/planos/unidades";
import { cn } from "@/lib/utils";
import { useStageTheme } from "./visor/tema-lienzo";
import { circuitColor, LINK_COLORS, TELECOM_COLORS, UNIT_TYPE_COLORS } from "./colores";
import { BuildingPlan2D, buildingSymbolCounts, telecomSymbolOf } from "./edificio-planta-2d";
import { BUTTON_ZOOM, CircuitSheet, PointSheet, Row, SHEET_GRID, STAGE_BACKGROUND, StageButton, useFullscreen, useSheetCover, WallLink } from "./fichas";
import { PageArrows } from "./flechas-pagina";
import { SymbolIcon, SymbolLegend, toggleSymbol } from "./leyenda-mecanismos";
import { symbolOfPoint, type SymbolKey } from "./simbolos-mecanismos";
import { OrientationCube, ToolsToggle, ViewToolbar } from "./visor/barra-vistas";
import type { BuildingModelKind, ModelSelection, ViewerApi, ViewMode } from "./visor-tipos";

// El visor 3D pesa (three.js) y solo funciona en el navegador: se carga aparte.
const Visor3D = dynamic(() => import("./visor/visor-3d"), {
  ssr: false,
  loading: () => <p className="grid h-full place-items-center text-sm text-muted-foreground">Cargando el visor 3D…</p>,
});

interface BuildingModelProps {
  building: BuildingAnalysis;
  /** Plantas que se enseñan (claves). */
  floorKeys: ReadonlyArray<string>;
  model: BuildingModelKind;
  selectedUnit: string | null;
  onSelectUnit: (key: string | null) => void;
  /** Circuito o mecanismo elegido (con su planta). */
  selection: ModelSelection | null;
  onSelect: (selection: ModelSelection | null) => void;
  /** Se ha tocado el rótulo de una planta en el 3D: verla sola. */
  onIsolateFloor: (key: string) => void;
  /** Si hay una planta sola por haber tocado su rótulo: volver a lo de antes. */
  onLeaveIsolated: (() => void) | null;
  /** Niveles de la TDT calculados para la red del edificio: las fichas del modelo de telecomunicaciones los enseñan. */
  rtvLevels?: RtvLevels | null;
  /** Para poder llevar la página hasta la tarjeta. */
  id?: string;
}

const section = (value: number): string => formatNumber(value, value % 1 === 0 ? 0 : 1);

const VIEWER_LABEL =
  "Modelo 3D del edificio por plantas. Flechas para girar, más y menos para acercar o alejar, 1 a 7 para cambiar de vista. Toca una vivienda, un tubo o un mecanismo para ver sus datos.";

/** Redes de telecomunicaciones que se pueden apagar en el modelo. */
const TELECOM_FILTERS: Array<{ key: string; label: string; color: string }> = [
  { key: "utp", label: "Pares trenzados", color: TELECOM_COLORS.utp },
  { key: "coax", label: "Coaxial", color: TELECOM_COLORS.coax },
  { key: "fiber", label: "Fibra óptica", color: TELECOM_COLORS.fiber },
  { key: "canalizaciones", label: "Canalizaciones", color: TELECOM_COLORS.secondary },
];

/** Orden natural de los códigos: C2 antes que C10. */
const compareCodes = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true });

/** Nombre del tipo de una unidad, con la pública concurrencia si la tiene. */
export function unitTypeLabel(unit: BuildingUnit): string {
  return `${UNIT_TYPE_NAMES[unit.type]}${unit.publicConcurrence ? " de pública concurrencia" : ""}`;
}

/** Plantas por las que pasa una unidad, por su nombre. */
export function unitFloorNames(unit: BuildingUnit, building: BuildingAnalysis): string {
  const names = building.floors.filter((floor) => unit.parts.some((part) => part.floorKey === floor.key)).map((floor) => floor.name);
  return names.join(", ");
}

/** Ficha eléctrica de una unidad: lo que lleva y su derivación individual. */
function ElectricSheet({ unit, building }: { unit: BuildingUnit; building: BuildingAnalysis }) {
  const circuits = building.circuits.filter((circuit) => circuit.unitKey === unit.key);
  const line = building.links.lines.find((item) => item.unitKey === unit.key && item.copy === 0);
  const conduit = circuits.reduce((sum, circuit) => sum + circuit.conduitOrderM, 0);
  const cable = circuits.reduce((sum, circuit) => sum + circuit.cableOrderM, 0);
  return (
    <dl className={SHEET_GRID}>
      {unit.type !== "common" ? <Row label="Superficie">{formatNumber(unit.areaM2, 1)} m²</Row> : null}
      {unit.dwelling ? (
        <Row label="Electrificación">
          {unit.dwelling.gradeName} · {formatNumber(unit.dwelling.minPowerW, 0)} W
        </Row>
      ) : null}
      {unit.occupancy !== null ? <Row label="Ocupación (ITC-BT-28)">{unit.occupancy} personas</Row> : null}
      <Row label="Circuitos">{circuits.length}</Row>
      <Row label="Tubo con margen">{formatNumber(conduit, 1)} m</Row>
      <Row label="Conductor con margen">{formatNumber(cable, 1)} m</Row>
      {line ? (
        <>
          <Row label="Derivación individual">
            {line.lengthM !== null ? `${formatNumber(line.lengthM, 1)} m · ` : ""}
            {line.polarConductors} × {section(line.sectionMm2)} mm²
          </Row>
          {line.dropPercent !== null && line.status ? (
            <div className="col-span-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <dt className="text-muted-foreground">Caída en la derivación</dt>
              <dd className="inline-flex items-center gap-2 font-medium whitespace-nowrap text-foreground">
                {formatNumber(line.dropPercent, 2)} %
                <StatusLight status={line.status} size="sm" />
              </dd>
            </div>
          ) : null}
        </>
      ) : null}
    </dl>
  );
}

/** Un margen de niveles en una línea: «53,1 a 61,0 dBµV» (o uno solo si no cambia). */
function levelRange(levels: number[]): string {
  const low = formatNumber(Math.min(...levels), 1);
  const high = formatNumber(Math.max(...levels), 1);
  return low === high ? `${low} dBµV` : `${low} a ${high} dBµV`;
}

/** El peor de varios estados (para el semáforo de un conjunto de tomas). */
function worstStatus(statuses: ComplianceStatus[]): ComplianceStatus {
  return statuses.includes("no-cumple") ? "no-cumple" : statuses.includes("limite") ? "limite" : "cumple";
}

/** Fila de un nivel de señal con su semáforo (ocupa las dos columnas para que el semáforo no estreche la de los nombres). */
function LevelRow({ label, levels, status }: { label: string; levels: number[]; status: ComplianceStatus }) {
  return (
    <div className="col-span-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="inline-flex items-center gap-2 font-medium whitespace-nowrap text-foreground">
        {levelRange(levels)}
        <StatusLight status={status} size="sm" />
      </dd>
    </div>
  );
}

/** Ficha de telecomunicaciones de una unidad: su PAU, su sitio en la red de RTV, sus tomas y lo que falta. */
function TelecomSheet({ unit, building, levels }: { unit: BuildingUnit; building: BuildingAnalysis; levels: RtvLevels | null }) {
  const model = building.telecom.units.find((item) => item.unitKey === unit.key);
  if (!model) return <p className="text-sm text-muted-foreground">Las zonas comunes no tienen red interior de usuario.</p>;
  const registers = (Object.keys(model.registers) as Array<keyof typeof model.registers>).filter((service) => model.registers[service] > 0);
  // Su sitio en la red de RTV: el derivador del que cuelga (uno por copia en las plantas tipo), su distribuidor y el nivel que le llega.
  const user = building.telecom.network?.users.find((item) => item.unitKey === unit.key);
  const taps = [...new Set((user?.levelIds ?? []).flatMap((id) => levels?.taps.filter((tap) => tap.levelId === id).map((tap) => `${tap.outputs} salidas · ${formatCompact(tap.tapDb, 1)} dB`) ?? []))];
  const unitLevels = levels?.units.filter((item) => item.unitKey === unit.key) ?? [];
  return (
    <dl className={SHEET_GRID}>
      <Row label="PAU">{model.pau ? (model.pau.source === "drawn" ? "Dibujado" : "Supuesto") : "No hay"}</Row>
      {taps.length > 0 ? <Row label="Derivador de su planta">{taps.join(" y ")}</Row> : null}
      {user ? <Row label="Distribuidor del PAU">{user.distributorOutputs > 1 ? `${user.distributorOutputs} salidas` : "No lleva"}</Row> : null}
      {unitLevels.length > 0 ? (
        <LevelRow
          label={unitLevels.some((item) => item.outlets.some((outlet) => outlet.pointId !== null)) ? "TDT en sus tomas" : "TDT a la salida del PAU"}
          levels={unitLevels.flatMap((item) => [item.lowestDbuv, item.highestDbuv])}
          status={worstStatus(unitLevels.map((item) => item.status))}
        />
      ) : null}
      <Row label="Registros de toma">{model.outlets.length}</Row>
      {registers.map((service) => (
        <Row key={service} label={TELECOM_SERVICE_NAMES[service]}>
          {model.registers[service]}
        </Row>
      ))}
      {(Object.keys(model.cablesM) as Array<keyof typeof model.cablesM>)
        .filter((cable) => model.cablesM[cable] > 0)
        .map((cable) => (
          <Row key={cable} label={TELECOM_CABLE_NAMES[cable]}>
            {formatNumber(model.cablesM[cable], 1)} m
          </Row>
        ))}
      <div className="col-span-2 mt-1 text-sm">
        {model.required === null ? (
          <span className="text-muted-foreground">Sin mínimo de registros para este tipo.</span>
        ) : model.missing.length === 0 ? (
          <span className="text-ok-text font-medium">Llega a los registros de toma mínimos.</span>
        ) : (
          <span className="font-medium text-warn-text">Faltan {model.missing.map((item) => `${item.count} de ${TELECOM_SERVICE_NAMES[item.service].toLowerCase()}`).join(", ")}.</span>
        )}
      </div>
    </dl>
  );
}

/** Nivel de la TDT que llega a una toma de RTV elegida (en una planta tipo, el de todas sus copias). */
function OutletLevelSheet({ levels, floorKey, pointId }: { levels: RtvLevels; floorKey: string; pointId: number }) {
  const outlets = levels.units.flatMap((unit) => unit.outlets.filter((outlet) => outlet.floorKey === floorKey && outlet.pointId === pointId));
  if (outlets.length === 0) return null;
  const taps = [...new Set(outlets.flatMap((outlet) => levels.taps.filter((tap) => tap.levelId === outlet.levelId).map((tap) => `${tap.outputs} salidas · ${formatCompact(tap.tapDb, 1)} dB`)))];
  return (
    <dl className={cn(SHEET_GRID, "mt-1.5")}>
      <LevelRow label="Nivel de TDT" levels={outlets.flatMap((outlet) => [outlet.levelDbuv.low, outlet.levelDbuv.high])} status={worstStatus(outlets.map((outlet) => outlet.status))} />
      <Row label="Cable desde el PAU">{formatNumber(Math.max(...outlets.map((outlet) => outlet.interiorM)), 1)} m</Row>
      {taps.length > 0 ? <Row label="Derivador de su planta">{taps.join(" y ")}</Row> : null}
    </dl>
  );
}

function LegendSwatch({ color, label, square }: { color: string; label: string; square?: boolean }) {
  return (
    <li className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("shrink-0", square ? "size-3 rounded-[3px]" : "h-1.5 w-5 rounded-full")} style={{ backgroundColor: color }} />
      {label}
    </li>
  );
}

/** Botón de la leyenda que enciende o apaga una parte de la instalación. */
function FilterChip({ label, title, color, shown, onToggle, onHighlight, children }: { label: string; title?: string; color: string; shown: boolean; onToggle: () => void; onHighlight: (on: boolean) => void; children?: ReactNode }) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={shown}
        title={title}
        onClick={onToggle}
        onPointerEnter={() => onHighlight(shown)}
        onPointerLeave={() => onHighlight(false)}
        onFocus={() => onHighlight(shown)}
        onBlur={() => onHighlight(false)}
        className={cn(
          "inline-flex min-h-10 items-center gap-2 rounded-control border px-3 text-sm font-medium whitespace-nowrap transition-colors",
          shown ? "border-input bg-card text-foreground hover:bg-muted" : "border-border bg-muted text-muted-foreground line-through",
        )}
      >
        <span aria-hidden className="size-3 rounded-full" style={{ backgroundColor: shown ? color : "transparent", border: `2px solid ${color}` }} />
        {label}
        {children}
      </button>
    </li>
  );
}

export function BuildingModel({ building, floorKeys, model, selectedUnit, onSelectUnit, selection, onSelect, onIsolateFloor, onLeaveIsolated, rtvLevels = null, id }: BuildingModelProps) {
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [canUse3D, setCanUse3D] = useState(true);
  const [separated, setSeparated] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const extra = toolsOpen ? "contents" : "max-sm:hidden sm:contents";
  const [mode, setMode] = useState<ViewMode>("orbit");
  // Partes de la instalación apagadas (tipos de circuito, derivaciones o redes) y la que se resalta.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [highlight, setHighlight] = useState<string | null>(null);
  // Tipos de mecanismo que no se dibujan (en el 3D y en la planta).
  const [hiddenSymbols, setHiddenSymbols] = useState<ReadonlySet<string>>(() => new Set());
  const apiRef = useRef<ViewerApi | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const showing3D = view === "3d" && canUse3D;
  const walking = showing3D && mode === "walk";
  const several = floorKeys.length > 1;

  const exitFullscreen = useCallback(() => setExpanded(false), []);
  useFullscreen(expanded, exitFullscreen);
  useStageTheme(stageRef, showing3D);

  // Lo elegido solo vale si sigue existiendo en la medición y en las plantas de ahora.
  const unit = selectedUnit ? building.units.find((item) => item.key === selectedUnit) : undefined;
  const chosenCircuit = selection?.kind === "circuit" && model === "electric" ? building.circuits.find((circuit) => circuit.id === selection.id && circuit.floorKeys.some((key) => floorKeys.includes(key))) : undefined;
  const pointFloor = selection?.kind === "point" ? building.floors.find((floor) => floor.key === selection.floorKey && floorKeys.includes(floor.key)) : undefined;
  const chosenPoint = selection?.kind === "point" ? pointFloor?.analysis.points.find((point) => point.id === selection.id) : undefined;
  const active = chosenCircuit || chosenPoint ? selection : null;
  const pointCircuit = chosenPoint?.circuitId ? building.circuits.find((circuit) => circuit.id === chosenPoint.circuitId) : undefined;
  const sheetOpen = Boolean(active) || Boolean(unit);
  const coverLeft = useSheetCover(sheetOpen);

  const types = (Object.keys(UNIT_TYPE_COLORS) as UnitType[]).filter((type) => building.units.some((item) => item.type === type && item.parts.some((part) => floorKeys.includes(part.floorKey))));
  const title = model === "electric" ? "Modelo eléctrico del edificio" : "Modelo de telecomunicaciones del edificio";
  const codes = [...new Set(building.circuits.filter((circuit) => circuit.floorKeys.some((key) => floorKeys.includes(key))).map((circuit) => circuit.code))].sort(compareCodes);

  const toggle = (key: string) => {
    // Al apagar lo que lleva lo elegido, su ficha se cierra.
    const owner = chosenCircuit?.code ?? pointCircuit?.code ?? null;
    if (!hidden.has(key) && owner === key) onSelect(null);
    setHidden((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const highlightOf = (key: string) => (on: boolean) => setHighlight(on ? key : null);

  // Símbolo del mecanismo elegido (las tomas de teleco, por sus servicios).
  const chosenSymbol: SymbolKey | null = chosenPoint && pointFloor ? (chosenPoint.kind === "telecom" && model === "telecom" ? telecomSymbolOf(building, pointFloor.key, chosenPoint.id) : symbolOfPoint(chosenPoint.kind, chosenPoint.wet)) : null;
  const symbolCounts = useMemo(() => buildingSymbolCounts(building, floorKeys, model), [building, floorKeys, model]);
  const toggleSymbolShown = (symbol: SymbolKey) => {
    // Al ocultar el tipo del mecanismo elegido, su ficha se cierra.
    if (!hiddenSymbols.has(symbol) && chosenSymbol === symbol) onSelect(null);
    setHiddenSymbols((previous) => toggleSymbol(previous, symbol));
  };

  return (
    <Card id={id} className={cn("overflow-hidden max-sm:-order-1", expanded && "fixed inset-0 z-[45] flex flex-col rounded-none border-0")} data-expanded={expanded}>
      <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-2 sm:px-6 sm:py-4", expanded && "max-sm:py-2")}>
        <h2 className={cn("panel-title", !onLeaveIsolated || expanded ? "max-sm:sr-only" : "")}>{title}</h2>
        <div className="flex flex-wrap gap-1.5 max-sm:w-full sm:gap-2">
          {onLeaveIsolated ? (
            <Button variant="outline" size="compact" onClick={onLeaveIsolated}>
              <ArrowLeft aria-hidden />
              Volver al edificio
            </Button>
          ) : null}
          {canUse3D ? (
            <>
              <Button variant={showing3D ? "primary" : "outline"} size="compact" className="max-sm:px-2.5 max-sm:[&_svg]:hidden" aria-pressed={showing3D} onClick={() => setView("3d")}>
                <Box aria-hidden />
                3D
              </Button>
              <Button
                variant={showing3D ? "outline" : "primary"}
                size="compact"
                className="max-sm:px-2.5 max-sm:[&_svg]:hidden"
                aria-pressed={!showing3D}
                onClick={() => {
                  setView("2d");
                  setMode("orbit");
                }}
              >
                <MapIcon aria-hidden />
                Planta
              </Button>
            </>
          ) : null}
          <ToolsToggle open={toolsOpen} onToggle={() => setToolsOpen((value) => !value)} xray={showing3D} />
          <div className={extra}>
          {showing3D ? (
            <Button variant={walking ? "primary" : "outline"} size="compact" aria-pressed={walking} aria-label="Recorrer por dentro" onClick={() => setMode(walking ? "orbit" : "walk")}>
              <Footprints aria-hidden />
              {/* En el móvil, más cortos: caben en menos filas y queda más sitio para el modelo. */}
              Recorrer<span className="max-sm:hidden"> por dentro</span>
            </Button>
          ) : null}
          {showing3D && several ? (
            <Button variant={separated ? "primary" : "outline"} className="border-primary font-semibold" size="compact" aria-pressed={separated} onClick={() => setSeparated((value) => !value)}>
              <Layers aria-hidden />
              Separar plantas
            </Button>
          ) : null}
          </div>
        </div>
      </div>
      {showing3D ? <ViewToolbar className={cn("px-2 pb-2 sm:px-6 sm:pb-3", !toolsOpen && "max-sm:hidden")} /> : null}

      <div className={cn("relative", expanded && "flex min-h-0 flex-1 flex-col")}>
        <div ref={stageRef} className={cn("relative border-y border-border", expanded ? "min-h-0 flex-1" : "h-[max(22rem,min(57svh,34rem))] sm:h-[34rem]")} style={{ background: STAGE_BACKGROUND }}>
          {showing3D ? (
            <Visor3D
              building={building}
              floorKeys={floorKeys}
              model={model}
              separated={separated}
              hidden={hidden}
              hiddenSymbols={hiddenSymbols}
              filterBy={model === "electric" ? "code" : "network"}
              highlight={highlight}
              selection={active}
              onSelect={onSelect}
              selectedUnit={selectedUnit}
              onSelectUnit={onSelectUnit}
              mode={mode}
              onModeChange={setMode}
              onIsolateFloor={onIsolateFloor}
              coverLeft={coverLeft}
              apiRef={apiRef}
              onUnavailable={() => setCanUse3D(false)}
              label={VIEWER_LABEL}
            />
          ) : (
            <BuildingPlan2D
              building={building}
              floorKeys={floorKeys}
              model={model}
              selectedUnit={selectedUnit}
              onSelectUnit={onSelectUnit}
              selection={active}
              onSelect={onSelect}
              onIsolateFloor={onIsolateFloor}
              apiRef={apiRef}
              coverLeft={coverLeft}
              hiddenSymbols={hiddenSymbols}
            />
          )}

          {showing3D ? <OrientationCube className="absolute top-3 right-[4.125rem] z-10" /> : null}
          <div data-label-block className="absolute top-3 right-3 z-10 flex flex-col overflow-hidden rounded-control border border-border bg-card shadow-card">
            <StageButton label={expanded ? "Salir de pantalla completa" : "Pantalla completa"} onClick={() => setExpanded((value) => !value)}>
              {expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
            </StageButton>
            <span aria-hidden className="h-px bg-border" />
            <StageButton label="Recolocar" onClick={() => apiRef.current?.reset()}>
              <RotateCcw aria-hidden />
            </StageButton>
          </div>
          {expanded ? null : <PageArrows stageRef={stageRef} />}
          <div data-label-block className="absolute right-3 bottom-3 z-10 flex flex-col overflow-hidden rounded-control border border-border bg-card shadow-card">
            <StageButton label="Acercar" onClick={() => apiRef.current?.zoomBy(BUTTON_ZOOM)}>
              <Plus aria-hidden />
            </StageButton>
            <span aria-hidden className="h-px bg-border" />
            <StageButton label="Alejar" onClick={() => apiRef.current?.zoomBy(1 / BUTTON_ZOOM)}>
              <Minus aria-hidden />
            </StageButton>
          </div>
          {walking ? (
            <div data-label-block className="absolute top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-control border border-border bg-card py-1 pr-1 pl-3 text-sm font-medium whitespace-nowrap text-foreground shadow-card max-[359px]:left-3 max-[359px]:translate-x-0">
              Recorrido interior
              <button type="button" onClick={() => setMode("orbit")} className="min-h-9 rounded-thumb px-2.5 text-primary transition-colors hover:bg-muted">
                Salir
              </button>
            </div>
          ) : null}
        </div>

        {/* Ficha de lo elegido: sobre el modelo en pantallas anchas y debajo en las estrechas. */}
        {active && (chosenCircuit || chosenPoint) ? (
          <section
            aria-label="Ficha de lo elegido"
            data-label-block
            className={cn(
              "border-b border-border bg-card p-4 md:absolute md:top-3 md:left-3 md:z-20 md:max-h-[calc(100%-4.5rem)] md:w-[21.5rem] md:overflow-y-auto md:rounded-control md:border md:shadow-raised",
              expanded && "max-md:max-h-[42%] max-md:shrink-0 max-md:overflow-y-auto",
            )}
          >
            <div className="mb-2.5 flex items-start justify-between gap-3">
              <h3 className="flex min-w-0 items-start gap-2 text-lg leading-tight font-bold text-foreground">
                {chosenCircuit ? (
                  <>
                    <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: circuitColor(chosenCircuit.code) }} />
                    <span>
                      {chosenCircuit.id}
                      <span className="block text-sm font-normal text-muted-foreground">
                        {chosenCircuit.name} · {building.floors.filter((floor) => chosenCircuit.floorKeys.includes(floor.key)).map((floor) => floor.name).join(", ")}
                      </span>
                    </span>
                  </>
                ) : chosenPoint && pointFloor ? (
                  <>
                    {chosenSymbol ? <SymbolIcon symbol={chosenSymbol} className="mt-px size-6" /> : null}
                    <span>
                      {POINT_KIND_NAMES[chosenPoint.kind]}
                      <span className="block text-sm font-normal text-muted-foreground">{pointFloor.name}</span>
                    </span>
                  </>
                ) : null}
              </h3>
              <button type="button" aria-label="Cerrar la ficha" onClick={() => onSelect(null)} className="-mt-1.5 -mr-1.5 grid size-9 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                <X aria-hidden className="size-5" />
              </button>
            </div>
            {chosenCircuit ? <CircuitSheet circuit={chosenCircuit} marginPercent={building.options.plan.marginPercent} /> : null}
            {chosenPoint && pointFloor ? <PointSheet point={chosenPoint} circuits={pointFloor.analysis.circuits.filter((circuit) => circuit.panelId === chosenPoint.id).length} /> : null}
            {chosenPoint && pointFloor && model === "telecom" && rtvLevels ? <OutletLevelSheet levels={rtvLevels} floorKey={pointFloor.key} pointId={chosenPoint.id} /> : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="compact"
                onClick={() => {
                  apiRef.current?.closeUp(active);
                  // En el móvil la ficha va debajo del modelo: que se vea el modelo mientras se acerca.
                  stageRef.current?.scrollIntoView({ block: "nearest" });
                }}
              >
                <ScanSearch aria-hidden />
                Ver de cerca
              </Button>
              {pointCircuit && model === "electric" ? (
                <Button variant="outline" size="compact" onClick={() => onSelect({ kind: "circuit", id: pointCircuit.id, at: null, floorKey: selection?.floorKey })}>
                  Ver su circuito
                </Button>
              ) : null}
              {chosenPoint && pointFloor ? <WallLink building={building} floorKey={pointFloor.key} point={chosenPoint} /> : null}
            </div>
          </section>
        ) : unit ? (
          <section
            aria-label="Ficha de la unidad elegida"
            data-label-block
            className={cn(
              "border-b border-border bg-card p-4 md:absolute md:top-3 md:left-3 md:z-20 md:max-h-[calc(100%-4.5rem)] md:w-[21.5rem] md:overflow-y-auto md:rounded-control md:border md:shadow-raised",
              expanded && "max-md:max-h-[42%] max-md:shrink-0 max-md:overflow-y-auto",
            )}
          >
            <div className="mb-2.5 flex items-start justify-between gap-3">
              <h3 className="flex min-w-0 items-start gap-2 text-lg leading-tight font-bold text-foreground">
                <span aria-hidden className="mt-1 size-3 shrink-0 rounded-[3px]" style={{ backgroundColor: UNIT_TYPE_COLORS[unit.type] }} />
                <span>
                  {unit.name}
                  <span className="block text-sm font-normal text-muted-foreground">
                    {unitTypeLabel(unit)} · {unitFloorNames(unit, building)}
                  </span>
                </span>
              </h3>
              <button
                type="button"
                aria-label="Cerrar la ficha"
                onClick={() => onSelectUnit(null)}
                className="-mt-1.5 -mr-1.5 grid size-9 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X aria-hidden className="size-5" />
              </button>
            </div>
            {model === "electric" ? <ElectricSheet unit={unit} building={building} /> : <TelecomSheet unit={unit} building={building} levels={rtvLevels} />}
          </section>
        ) : null}
      </div>

      <div className={cn("p-4 sm:px-6", expanded && "max-h-[32%] overflow-y-auto max-sm:py-3")}>
        {!canUse3D ? <p className="mb-3 text-sm text-muted-foreground">Este navegador no puede dibujar en 3D: se muestra la vista en planta.</p> : null}
        <p className={cn("mb-3 text-sm leading-relaxed text-muted-foreground", expanded && "max-sm:hidden")}>
          {walking
            ? "Arrastra para mirar alrededor y toca el suelo para ir hasta ese sitio. Con teclado, las flechas o W, A, S y D. La rueda acerca la vista."
            : showing3D
              ? (
                <>
                  {/* Con ratón y con dedo se mueve distinto: cada uno ve su explicación. */}
                  <span className="pointer-coarse:hidden">Arrastra para girar alrededor de lo que tocas y usa la rueda o dos dedos para acercarte.</span>
                  <span className="hidden pointer-coarse:inline">
                    Con un dedo giras alrededor de lo que hay en el centro. Con dos dedos pellizca para acercarte, arrastra para mover la vista o tuércelos para girarla. Con doble toque vas hasta ese sitio.
                  </span>
                  {` Toca una vivienda, un local, un tubo o un mecanismo para ver sus datos.${several ? " Toca el nombre de una planta para verla sola; con «Separar plantas» se ve cada una por dentro." : ""}`}
                </>
              )
              : `Usa la rueda o dos dedos para acercarte y arrastra para moverte. Toca una vivienda, un local, una oficina, un tubo o un mecanismo para ver sus datos.${several ? " Toca el nombre de una planta para verla sola." : ""}`}
        </p>
        {symbolCounts.length > 0 ? (
          <>
            <p className={cn("label-instrument mb-2 text-muted-foreground", expanded && "max-sm:sr-only")}>{model === "electric" ? "Mecanismos" : "Tomas y registros"}</p>
            <SymbolLegend
              items={symbolCounts}
              hidden={hiddenSymbols}
              onToggle={toggleSymbolShown}
              label={model === "electric" ? "Mecanismos que se dibujan" : "Tomas y registros que se dibujan"}
              compact={expanded}
              className={cn("mb-4", expanded && "max-sm:mb-2")}
            />
          </>
        ) : null}
        {showing3D ? <p className={cn("label-instrument mb-2 text-muted-foreground", expanded && "max-sm:sr-only")}>{model === "electric" ? "Circuitos" : "Redes"}</p> : null}
        {showing3D ? (
          <ul className={cn("mb-3 flex flex-wrap gap-2", expanded && "max-sm:mb-0 max-sm:flex-nowrap max-sm:overflow-x-auto")} aria-label={model === "electric" ? "Circuitos que se dibujan" : "Redes que se dibujan"}>
            {model === "electric" ? (
              <>
                {codes.map((code) => (
                  <FilterChip key={code} label={code} color={circuitColor(code)} shown={!hidden.has(code)} onToggle={() => toggle(code)} onHighlight={highlightOf(code)} />
                ))}
                {building.links.lines.length > 0 ? (
                  <FilterChip label="Derivaciones" title="Derivaciones individuales" color={LINK_COLORS.individual} shown={!hidden.has("di")} onToggle={() => toggle("di")} onHighlight={highlightOf("di")} />
                ) : null}
                {building.links.general ? (
                  <FilterChip label="LGA" title="Línea general de alimentación" color={LINK_COLORS.general} shown={!hidden.has("lga")} onToggle={() => toggle("lga")} onHighlight={highlightOf("lga")} />
                ) : null}
              </>
            ) : (
              TELECOM_FILTERS.filter((item) => item.key !== "canalizaciones" || building.telecom.secondaryRegisters.length > 0 || building.telecom.riser).map((item) => (
                <FilterChip key={item.key} label={item.label} color={item.color} shown={!hidden.has(item.key)} onToggle={() => toggle(item.key)} onHighlight={highlightOf(item.key)} />
              ))
            )}
          </ul>
        ) : null}
        {/* A pantalla completa en el móvil la leyenda se quita: el sitio es para el modelo. */}
        <ul className={cn("flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-muted-foreground", expanded && "max-sm:hidden")} aria-label="Leyenda del modelo">
          {types.map((type) => (
            <LegendSwatch key={type} color={UNIT_TYPE_COLORS[type]} label={UNIT_TYPE_NAMES[type]} square />
          ))}
          {model === "electric" ? (
            showing3D ? null : (
              <>
                <li className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="h-1.5 w-5 rounded-full" style={{ background: "linear-gradient(90deg, #e11d48, #16a34a, #2563eb, #ea580c)" }} />
                  Circuitos (un color por tipo)
                </li>
                {building.links.lines.length > 0 ? <LegendSwatch color={LINK_COLORS.individual} label="Derivaciones individuales" /> : null}
                {building.links.general ? <LegendSwatch color={LINK_COLORS.general} label="Línea general de alimentación" /> : null}
              </>
            )
          ) : (
            <>
              {showing3D ? null : (
                <>
                  <LegendSwatch color={TELECOM_COLORS.utp} label="Pares trenzados" />
                  <LegendSwatch color={TELECOM_COLORS.coax} label="Coaxial" />
                  <LegendSwatch color={TELECOM_COLORS.fiber} label="Fibra óptica" />
                </>
              )}
              {!showing3D && building.telecom.secondaryRegisters.length > 0 ? <LegendSwatch color={TELECOM_COLORS.secondary} label="Canalización secundaria" /> : null}
              {building.telecom.riser ? <LegendSwatch color={TELECOM_COLORS.principal} label={building.telecom.network?.entry ? "Canalización principal y de enlace" : "Canalización principal"} /> : null}
            </>
          )}
        </ul>
      </div>
    </Card>
  );
}
