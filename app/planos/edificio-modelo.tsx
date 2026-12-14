"use client";

// Tarjeta del modelo del edificio: el 3D (plantas apiladas o separadas) o la
// planta (las plantas una junto a otra), sus botones, la ficha de la unidad
// elegida y la leyenda del modelo que se está viendo (electricidad o
// telecomunicaciones). Todo lo que enseña sale de la medición (/lib/planos).

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Box, Layers, Map as MapIcon, Maximize2, Minimize2, Minus, Plus, RotateCcw, X } from "lucide-react";
import { StatusLight } from "@/components/calculadora/status-light";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatNumber } from "@/lib/formato";
import type { BuildingAnalysis, BuildingUnit } from "@/lib/planos/edificio";
import { TELECOM_SERVICE_NAMES } from "@/lib/planos/simbolos-edificio";
import { TELECOM_CABLE_NAMES } from "@/lib/planos/teleco";
import { UNIT_TYPE_NAMES, type UnitType } from "@/lib/planos/unidades";
import { cn } from "@/lib/utils";
import { LINK_COLORS, TELECOM_COLORS, UNIT_TYPE_COLORS } from "./colores";
import { BuildingPlan2D } from "./edificio-planta-2d";
import type { BuildingModelKind, BuildingViewerApi } from "./edificio-visor-3d";

// El visor 3D pesa (three.js) y solo funciona en el navegador: se carga aparte.
const BuildingViewer3D = dynamic(() => import("./edificio-visor-3d"), {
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
  /** Para poder llevar la página hasta la tarjeta. */
  id?: string;
}

const BUTTON_ZOOM = 1.7;
const STAGE_BACKGROUND = "radial-gradient(120% 85% at 50% 0%, var(--card) 0%, var(--muted) 100%)";
const SHEET_GRID = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm";

const section = (value: number): string => formatNumber(value, value % 1 === 0 ? 0 : 1);

// En pantallas medianas y grandes la ficha de la unidad va encima del modelo,
// arriba a la izquierda (md:left-3 y md:w-[21.5rem]): lo que tapa, con su
// margen, es lo que los visores dejan libre a la izquierda.
const SHEET_BESIDE_QUERY = "(min-width: 48rem)";
const SHEET_COVER_REM = 0.75 + 21.5 + 0.75;

function subscribeSheetBeside(onChange: () => void): () => void {
  const query = window.matchMedia(SHEET_BESIDE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Píxeles que tapa la ficha por la izquierda cuando va encima del modelo (0 en móvil, donde va debajo). */
function sheetCoverPx(): number {
  if (!window.matchMedia(SHEET_BESIDE_QUERY).matches) return 0;
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return Math.round(SHEET_COVER_REM * rem);
}

function StageButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-11 place-items-center text-foreground transition-colors hover:bg-muted active:bg-muted [&_svg]:size-5">
      {children}
    </button>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium whitespace-nowrap text-foreground">{children}</dd>
    </>
  );
}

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

/** Ficha de telecomunicaciones de una unidad: su PAU, sus tomas y lo que falta. */
function TelecomSheet({ unit, building }: { unit: BuildingUnit; building: BuildingAnalysis }) {
  const model = building.telecom.units.find((item) => item.unitKey === unit.key);
  if (!model) return <p className="text-sm text-muted-foreground">Las zonas comunes no tienen red interior de usuario.</p>;
  const registers = (Object.keys(model.registers) as Array<keyof typeof model.registers>).filter((service) => model.registers[service] > 0);
  return (
    <dl className={SHEET_GRID}>
      <Row label="PAU">{model.pau ? (model.pau.source === "drawn" ? "Dibujado" : "Supuesto") : "No hay"}</Row>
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

function LegendSwatch({ color, label, square }: { color: string; label: string; square?: boolean }) {
  return (
    <li className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("shrink-0", square ? "size-3 rounded-[3px]" : "h-1.5 w-5 rounded-full")} style={{ backgroundColor: color }} />
      {label}
    </li>
  );
}

export function BuildingModel({ building, floorKeys, model, selectedUnit, onSelectUnit, id }: BuildingModelProps) {
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [canUse3D, setCanUse3D] = useState(true);
  const [separated, setSeparated] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const apiRef = useRef<BuildingViewerApi | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const showing3D = view === "3d" && canUse3D;
  const several = floorKeys.length > 1;

  useEffect(() => {
    if (!expanded) return;
    const page = document.documentElement;
    const before = page.style.overflow;
    page.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      page.style.overflow = before;
      window.removeEventListener("keydown", onKey);
    };
  }, [expanded]);

  const unit = selectedUnit ? building.units.find((item) => item.key === selectedUnit) : undefined;
  const sheetCover = useSyncExternalStore(subscribeSheetBeside, sheetCoverPx, () => 0);
  const coverLeft = unit ? sheetCover : 0;
  const types = (Object.keys(UNIT_TYPE_COLORS) as UnitType[]).filter((type) => building.units.some((item) => item.type === type && item.parts.some((part) => floorKeys.includes(part.floorKey))));
  const title = model === "electric" ? "Modelo eléctrico del edificio" : "Modelo de telecomunicaciones del edificio";

  return (
    <Card id={id} className={cn("overflow-hidden", expanded && "fixed inset-0 z-[45] flex flex-col rounded-none border-0")} data-expanded={expanded}>
      <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-4 sm:px-6", expanded && "max-sm:py-2")}>
        <h2 className={cn("label-instrument text-muted-foreground", expanded && "max-sm:sr-only")}>{title}</h2>
        <div className="flex flex-wrap gap-2">
          {canUse3D ? (
            <>
              <Button variant={showing3D ? "primary" : "outline"} size="compact" aria-pressed={showing3D} onClick={() => setView("3d")}>
                <Box aria-hidden />
                3D
              </Button>
              <Button variant={showing3D ? "outline" : "primary"} size="compact" aria-pressed={!showing3D} onClick={() => setView("2d")}>
                <MapIcon aria-hidden />
                Planta
              </Button>
            </>
          ) : null}
          {showing3D && several ? (
            <Button variant={separated ? "primary" : "outline"} size="compact" aria-pressed={separated} onClick={() => setSeparated((value) => !value)}>
              <Layers aria-hidden />
              Separar plantas
            </Button>
          ) : null}
        </div>
      </div>

      <div className={cn("relative", expanded && "flex min-h-0 flex-1 flex-col")}>
        <div ref={stageRef} className={cn("relative border-y border-border", expanded ? "min-h-0 flex-1" : "h-[24rem] sm:h-[34rem]")} style={{ background: STAGE_BACKGROUND }}>
          {showing3D ? (
            <BuildingViewer3D
              building={building}
              floorKeys={floorKeys}
              separated={separated}
              model={model}
              selectedUnit={selectedUnit}
              onSelectUnit={onSelectUnit}
              apiRef={apiRef}
              coverLeft={coverLeft}
              onUnavailable={() => setCanUse3D(false)}
            />
          ) : (
            <BuildingPlan2D
              building={building}
              floorKeys={floorKeys}
              model={model}
              selectedUnit={selectedUnit}
              onSelectUnit={onSelectUnit}
              apiRef={apiRef}
              coverLeft={coverLeft}
            />
          )}

          <div className="absolute top-3 right-3 flex flex-col overflow-hidden rounded-control border border-border bg-card shadow-card">
            <StageButton label={expanded ? "Salir de pantalla completa" : "Pantalla completa"} onClick={() => setExpanded((value) => !value)}>
              {expanded ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
            </StageButton>
            <span aria-hidden className="h-px bg-border" />
            <StageButton label="Recolocar" onClick={() => apiRef.current?.reset()}>
              <RotateCcw aria-hidden />
            </StageButton>
          </div>
          <div className="absolute right-3 bottom-3 flex flex-col overflow-hidden rounded-control border border-border bg-card shadow-card">
            <StageButton label="Acercar" onClick={() => apiRef.current?.zoomBy(BUTTON_ZOOM)}>
              <Plus aria-hidden />
            </StageButton>
            <span aria-hidden className="h-px bg-border" />
            <StageButton label="Alejar" onClick={() => apiRef.current?.zoomBy(1 / BUTTON_ZOOM)}>
              <Minus aria-hidden />
            </StageButton>
          </div>
        </div>

        {unit ? (
          <section
            aria-label="Ficha de la unidad elegida"
            className={cn(
              "border-b border-border bg-card p-4 md:absolute md:top-3 md:left-3 md:max-h-[calc(100%-4.5rem)] md:w-[21.5rem] md:overflow-y-auto md:rounded-control md:border md:shadow-raised",
              expanded && "max-md:max-h-[42%] max-md:shrink-0 max-md:overflow-y-auto",
            )}
          >
            <div className="mb-2.5 flex items-start justify-between gap-3">
              <h3 className="flex min-w-0 items-start gap-2 text-[0.9375rem] leading-snug font-semibold text-foreground">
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
            {model === "electric" ? <ElectricSheet unit={unit} building={building} /> : <TelecomSheet unit={unit} building={building} />}
          </section>
        ) : null}
      </div>

      <div className={cn("p-4 sm:px-6", expanded && "max-h-[32%] overflow-y-auto max-sm:py-3")}>
        {!canUse3D ? <p className="mb-3 text-sm text-muted-foreground">Este navegador no puede dibujar en 3D: se muestra la vista en planta.</p> : null}
        <p className={cn("mb-3 text-sm leading-relaxed text-muted-foreground", expanded && "max-sm:hidden")}>
          {showing3D
            ? `Arrastra para girar y usa la rueda o dos dedos para acercarte. Toca una vivienda, un local o una oficina para ver sus datos.${several ? " Con «Separar plantas» se ve cada planta por dentro." : ""}`
            : "Usa la rueda o dos dedos para acercarte y arrastra para moverte. Toca una vivienda, un local o una oficina para ver sus datos."}
        </p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-muted-foreground" aria-label="Leyenda del modelo">
          {types.map((type) => (
            <LegendSwatch key={type} color={UNIT_TYPE_COLORS[type]} label={UNIT_TYPE_NAMES[type]} square />
          ))}
          {model === "electric" ? (
            <>
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden className="h-1.5 w-5 rounded-full" style={{ background: "linear-gradient(90deg, #e11d48, #16a34a, #2563eb, #ea580c)" }} />
                Circuitos (un color por tipo)
              </li>
              {building.links.lines.length > 0 ? <LegendSwatch color={LINK_COLORS.individual} label="Derivaciones individuales" /> : null}
              {building.links.general ? <LegendSwatch color={LINK_COLORS.general} label="Línea general de alimentación" /> : null}
            </>
          ) : (
            <>
              <LegendSwatch color={TELECOM_COLORS.utp} label="Pares trenzados" />
              <LegendSwatch color={TELECOM_COLORS.coax} label="Coaxial" />
              <LegendSwatch color={TELECOM_COLORS.fiber} label="Fibra óptica" />
              <LegendSwatch color={TELECOM_COLORS.pau} label="PAU" square />
              {building.telecom.secondaryRegisters.length > 0 ? <LegendSwatch color={TELECOM_COLORS.secondary} label="Canalización secundaria" /> : null}
              {building.telecom.riser ? <LegendSwatch color={TELECOM_COLORS.principal} label="Canalización principal y recintos" /> : null}
            </>
          )}
        </ul>
      </div>
    </Card>
  );
}
