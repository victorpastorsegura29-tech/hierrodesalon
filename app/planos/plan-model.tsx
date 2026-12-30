"use client";

// Tarjeta del modelo de la instalación: el visor 3D o la vista en planta, sus
// botones (recorrer por dentro, pantalla completa, acercar), la ficha de lo
// que se ha elegido y la leyenda de circuitos. Todos los datos que enseña
// salen de la medición (/lib/planos): aquí no se calcula nada.

import dynamic from "next/dynamic";
import { useCallback, useMemo, useRef, useState } from "react";
import { Box, Footprints, Map as MapIcon, Maximize2, MapPinPlus, Minimize2, Minus, Plus, RotateCcw, ScanSearch, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatNumber } from "@/lib/formato";
import type { BuildingAnalysis } from "@/lib/planos/edificio";
import { POINT_KIND_NAMES, type PointKind } from "@/lib/planos/clasificar";
import { cn } from "@/lib/utils";
import { useStageTheme } from "./visor/tema-lienzo";
import { circuitColor } from "./colores";
import { EDITABLE_KINDS, PointEditor, type PlanEditor } from "./corregir";
import { BUTTON_ZOOM, CircuitSheet, PointSheet, STAGE_BACKGROUND, StageButton, useFullscreen, useSheetCover, WallLink } from "./fichas";
import { PageArrows } from "./flechas-pagina";
import { SymbolIcon, SymbolLegend, toggleSymbol } from "./leyenda-mecanismos";
import { PlanView2D } from "./plan-view-2d";
import { countSymbols, symbolOfPoint } from "./simbolos-mecanismos";
import { OrientationCube, ToolsToggle, ViewToolbar } from "./visor/barra-vistas";
import type { ModelSelection, ViewerApi, ViewMode } from "./visor-tipos";

// El visor 3D pesa (three.js) y solo funciona en el navegador: se carga aparte.
const Visor3D = dynamic(() => import("./visor/visor-3d"), {
  ssr: false,
  loading: () => <p className="grid h-full place-items-center text-sm text-muted-foreground">Cargando el visor 3D…</p>,
});
// Este archivo se pide en cuanto hay un plano: el visor se va cargando mientras se analiza (el del edificio es el mismo).
if (typeof window !== "undefined") import("./visor/visor-3d").catch(() => undefined);

interface PlanModelProps {
  /** Medición de una vivienda suelta (un edificio de una planta). */
  building: BuildingAnalysis;
  /** Circuitos que no se dibujan. */
  hidden: ReadonlySet<string>;
  onToggleCircuit: (id: string) => void;
  /** Circuito o punto elegido (también se elige desde la tabla de circuitos). */
  selection: ModelSelection | null;
  onSelect: (selection: ModelSelection | null) => void;
  /** Para poder llevar la página hasta la tarjeta. */
  id?: string;
  /** Para corregir a mano los puntos (si no se da, solo se mira). */
  editor?: PlanEditor;
  /** `false`: el plan no incluye los metros ni la caída de tensión, y no se enseñan. */
  measures?: boolean;
}

/** Punto que se está colocando a mano: uno nuevo o uno que se mueve. */
type Placing = { mode: "add"; kind: PointKind } | { mode: "move"; key: string; name: string };

const NO_UNIT = () => {};
const VIEWER_LABEL = "Modelo 3D de la planta con el recorrido de los circuitos. Flechas para girar o caminar, más y menos para acercar o alejar, 1 a 7 para cambiar de vista.";

export function PlanModel({ building, hidden, onToggleCircuit, selection, onSelect, id, editor, measures = true }: PlanModelProps) {
  const analysis = building.floors[0].analysis;
  // Una vivienda suelta es un edificio de una planta.
  const floorKeys = useMemo(() => building.floors.map((floor) => floor.key), [building]);
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [canUse3D, setCanUse3D] = useState(true);
  const [mode, setMode] = useState<ViewMode>("orbit");
  // Circuito sobre el que está el cursor en la leyenda.
  const [highlight, setHighlight] = useState<string | null>(null);
  // Tipos de mecanismo ocultos desde la leyenda de mecanismos.
  const [hiddenSymbols, setHiddenSymbols] = useState<ReadonlySet<string>>(() => new Set());
  const symbolCounts = useMemo(() => countSymbols(analysis.points.map((point) => symbolOfPoint(point.kind, point.wet))), [analysis]);
  const [expanded, setExpanded] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const extra = toolsOpen ? "contents" : "max-sm:hidden sm:contents";
  const [placing, setPlacing] = useState<Placing | null>(null);
  // Tipo de punto que se añade (se recuerda el último).
  const [addKind, setAddKind] = useState<PointKind>("socket");
  const apiRef = useRef<ViewerApi | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const showing3D = view === "3d" && canUse3D;
  const walking = showing3D && mode === "walk";

  const exitFullscreen = useCallback(() => setExpanded(false), []);
  useFullscreen(expanded, exitFullscreen);
  useStageTheme(stageRef, showing3D);

  // Lo elegido solo vale si sigue existiendo en la medición de ahora.
  const chosenCircuit = selection?.kind === "circuit" ? analysis.circuits.find((circuit) => circuit.id === selection.id) : undefined;
  const chosenPoint = selection?.kind === "point" ? analysis.points.find((point) => point.id === selection.id) : undefined;
  const active = chosenCircuit || chosenPoint ? selection : null;
  const pointCircuit = chosenPoint?.circuitId ? analysis.circuits.find((circuit) => circuit.id === chosenPoint.circuitId) : undefined;
  const coverLeft = useSheetCover(Boolean(active));

  /** Coloca a mano (en la planta 2D, que es donde se acierta con el sitio). */
  const startPlacing = (next: Placing) => {
    setPlacing(next);
    setView("2d");
    setMode("orbit");
    stageRef.current?.scrollIntoView({ block: "nearest" });
  };
  const place = (position: { x: number; y: number }) => {
    if (!editor || !placing) return;
    if (placing.mode === "add") editor.addPoint(placing.kind, position);
    else {
      const point = analysis.points.find((item) => item.editKey === placing.key);
      if (point) editor.editPoint(point, { position });
    }
    setPlacing(null);
  };

  const toggle = (circuitId: string) => {
    // Al ocultar el circuito elegido, su ficha se cierra.
    const owner = chosenCircuit?.id ?? chosenPoint?.circuitId ?? null;
    if (!hidden.has(circuitId) && owner === circuitId) onSelect(null);
    onToggleCircuit(circuitId);
  };

  return (
    <Card id={id} className={cn("overflow-hidden", expanded && "fixed inset-0 z-[45] flex flex-col rounded-none border-0")} data-expanded={expanded}>
      {/* A pantalla completa en pantallas estrechas, la cabecera se queda en los botones para dejar sitio al modelo. */}
      <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-2 sm:px-6 sm:py-4", expanded && "max-sm:py-2")}>
        <h2 className={cn("panel-title", "max-sm:sr-only")}>Modelo de la instalación</h2>
        <div className="flex flex-wrap gap-1.5 max-sm:w-full sm:gap-2">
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
          {editor ? (
            <Button
              variant={placing?.mode === "add" ? "primary" : "outline"}
              size="compact"
              aria-pressed={placing?.mode === "add"}
              onClick={() => (placing?.mode === "add" ? setPlacing(null) : startPlacing({ mode: "add", kind: addKind }))}
            >
              <MapPinPlus aria-hidden />
              Añadir punto
            </Button>
          ) : null}
          {showing3D ? (
            <Button variant={walking ? "primary" : "outline"} size="compact" aria-pressed={walking} aria-label="Recorrer por dentro" onClick={() => setMode(walking ? "orbit" : "walk")}>
              <Footprints aria-hidden />
              {/* En el móvil, más corto: así cabe en la fila de 3D y Planta y queda más sitio para el modelo. */}
              Recorrer<span className="max-sm:hidden"> por dentro</span>
            </Button>
          ) : null}
          </div>
        </div>
      </div>
      {showing3D ? <ViewToolbar className={cn("px-2 pb-2 sm:px-6 sm:pb-3", !toolsOpen && "max-sm:hidden")} /> : null}

      <div className={cn("relative", expanded && "flex min-h-0 flex-1 flex-col")}>
        <div ref={stageRef} className={cn("relative border-y border-border", expanded ? "min-h-0 flex-1" : "h-[max(22rem,min(62svh,32rem))] sm:h-[32rem]")} style={{ background: STAGE_BACKGROUND }}>
          {showing3D ? (
            <Visor3D
              building={building}
              floorKeys={floorKeys}
              model="electric"
              separated={false}
              hidden={hidden}
              filterBy="circuit"
              highlight={highlight}
              hiddenSymbols={hiddenSymbols}
              selection={active}
              onSelect={onSelect}
              selectedUnit={null}
              onSelectUnit={NO_UNIT}
              mode={mode}
              onModeChange={setMode}
              onIsolateFloor={NO_UNIT}
              coverLeft={coverLeft}
              apiRef={apiRef}
              onUnavailable={() => setCanUse3D(false)}
              label={VIEWER_LABEL}
            />
          ) : (
            <PlanView2D
              analysis={analysis}
              floorKey={building.floors[0].key}
              hidden={hidden}
              hiddenSymbols={hiddenSymbols}
              selection={active}
              onSelect={onSelect}
              highlight={highlight}
              apiRef={apiRef}
              onPlace={placing && !showing3D ? place : null}
            />
          )}

          {/* Botones encima del modelo. */}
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
          {placing && !showing3D ? (
            <div
              data-label-block
              role="status"
              className="absolute bottom-3 left-1/2 z-30 flex w-max max-w-[calc(100%-7.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-control border border-primary/40 bg-card py-1.5 pr-1.5 pl-3 text-sm font-medium text-foreground shadow-raised"
            >
              {placing.mode === "add" ? (
                <>
                  <label className="sr-only" htmlFor="tipo-punto-nuevo">
                    Tipo de punto que se añade
                  </label>
                  <select
                    id="tipo-punto-nuevo"
                    value={placing.kind}
                    onChange={(event) => {
                      const kind = event.target.value as PointKind;
                      setAddKind(kind);
                      setPlacing({ mode: "add", kind });
                    }}
                    className="h-9 max-w-[13rem] rounded-thumb border border-input bg-card px-2 text-sm font-medium text-foreground"
                  >
                    {EDITABLE_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {POINT_KIND_NAMES[kind]}
                      </option>
                    ))}
                  </select>
                  <span>toca el plano donde va</span>
                </>
              ) : (
                <span>Toca el plano donde va «{placing.name}»</span>
              )}
              <button type="button" onClick={() => setPlacing(null)} className="min-h-9 rounded-thumb px-2.5 text-primary transition-colors hover:bg-muted">
                Cancelar
              </button>
            </div>
          ) : null}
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
        {/* Mientras se coloca un punto la ficha no tapa la planta: vuelve al soltarlo. */}
        {active && (chosenCircuit || chosenPoint) && !(placing && !showing3D) ? (
          <section
            aria-label="Ficha de lo elegido"
            data-label-block
            className={cn(
              "border-b border-border bg-card p-4 md:absolute md:top-3 md:left-3 md:z-20 md:max-h-[calc(100%-4.5rem)] md:w-[21.5rem] md:overflow-y-auto md:rounded-control md:border md:shadow-raised",
              // A pantalla completa, debajo del modelo, no puede comérselo: se desliza dentro de su sitio.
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
                      <span className="block text-sm font-normal text-muted-foreground">{chosenCircuit.name}</span>
                    </span>
                  </>
                ) : chosenPoint ? (
                  <>
                    {(() => {
                      const symbol = symbolOfPoint(chosenPoint.kind, chosenPoint.wet);
                      return symbol ? <SymbolIcon symbol={symbol} className="mt-px size-6" /> : null;
                    })()}
                    <span>{POINT_KIND_NAMES[chosenPoint.kind]}</span>
                  </>
                ) : null}
              </h3>
              <button type="button" aria-label="Cerrar la ficha" onClick={() => onSelect(null)} className="-mt-1.5 -mr-1.5 grid size-9 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                <X aria-hidden className="size-5" />
              </button>
            </div>
            {chosenCircuit ? <CircuitSheet circuit={chosenCircuit} marginPercent={analysis.options.marginPercent} measures={measures} /> : null}
            {chosenPoint ? <PointSheet point={chosenPoint} circuits={analysis.circuits.filter((circuit) => circuit.panelId === chosenPoint.id).length} measures={measures} /> : null}
            {chosenPoint && editor ? (
              <PointEditor
                point={chosenPoint}
                editor={editor}
                onMove={() => startPlacing({ mode: "move", key: chosenPoint.editKey, name: POINT_KIND_NAMES[chosenPoint.kind] })}
              />
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="compact"
                onClick={() => {
                  apiRef.current?.closeUp(active);
                  // En el móvil la ficha va debajo del modelo: que se vea el modelo mientras la cámara se acerca.
                  stageRef.current?.scrollIntoView({ block: "nearest" });
                }}
              >
                <ScanSearch aria-hidden />
                Ver de cerca
              </Button>
              {pointCircuit ? (
                <Button variant="outline" size="compact" onClick={() => onSelect({ kind: "circuit", id: pointCircuit.id, at: null })}>
                  Ver su circuito
                </Button>
              ) : null}
              {chosenPoint ? <WallLink building={building} floorKey={building.floors[0].key} point={chosenPoint} /> : null}
            </div>
          </section>
        ) : null}
      </div>

      {/* A pantalla completa manda el modelo: en pantallas estrechas se quita la ayuda y la leyenda va en una fila que se desliza. */}
      <div className={cn("p-4 sm:px-6", expanded && "max-h-[32%] overflow-y-auto max-sm:py-3")}>
        {!canUse3D ? <p className="mb-3 text-sm text-muted-foreground">Este navegador no puede dibujar en 3D: se muestra la vista en planta.</p> : null}
        <p className={cn("mb-3 text-sm leading-relaxed text-muted-foreground", expanded && "max-sm:hidden")}>
          {walking
            ? "Arrastra para mirar alrededor y toca el suelo para ir hasta ese sitio. Con teclado, las flechas o W, A, S y D. La rueda acerca la vista."
            : showing3D
              ? (
                <>
                  {/* Con ratón y con dedo se mueve distinto: cada uno ve su explicación. */}
                  <span className="pointer-coarse:hidden">
                    Arrastra para girar alrededor de lo que tocas y usa la rueda o dos dedos para acercarte: de cerca se ven los conductores dentro de cada tubo. Con el botón derecho, Mayús o dos dedos se mueve la vista; con doble toque se va hasta ese sitio. Toca un tubo o un mecanismo para ver sus datos.
                  </span>
                  <span className="hidden pointer-coarse:inline">
                    Con un dedo giras alrededor de lo que hay en el centro. Con dos dedos pellizca para acercarte, arrastra para mover la vista o tuércelos para girarla. Con doble toque vas hasta ese sitio: de cerca se ven los conductores dentro de cada tubo. Toca un tubo o un mecanismo para ver sus datos.
                  </span>
                </>
              )
              : "Usa la rueda o dos dedos para acercarte y arrastra para moverte por el plano. Toca un circuito o un punto para ver sus datos."}
        </p>
        {symbolCounts.length > 0 ? (
          <>
            <p className={cn("label-instrument mb-2 text-muted-foreground", expanded && "max-sm:sr-only")}>Mecanismos</p>
            <SymbolLegend items={symbolCounts} hidden={hiddenSymbols} onToggle={(symbol) => {
                // Al ocultar el tipo del mecanismo elegido, su ficha se cierra.
                if (!hiddenSymbols.has(symbol) && chosenPoint && symbolOfPoint(chosenPoint.kind, chosenPoint.wet) === symbol) onSelect(null);
                setHiddenSymbols((value) => toggleSymbol(value, symbol));
              }} compact={expanded} className="mb-4" />
          </>
        ) : null}
        {analysis.circuits.length > 0 ? <p className={cn("label-instrument mb-2 text-muted-foreground", expanded && "max-sm:sr-only")}>Circuitos</p> : null}
        {analysis.circuits.length > 0 ? (
          <ul className={cn("flex flex-wrap gap-2", expanded && "max-sm:flex-nowrap max-sm:overflow-x-auto")} aria-label="Circuitos que se dibujan">
            {analysis.circuits.map((circuit) => {
              const shown = !hidden.has(circuit.id);
              return (
                <li key={circuit.id}>
                  <button
                    type="button"
                    aria-pressed={shown}
                    onClick={() => toggle(circuit.id)}
                    onPointerEnter={() => setHighlight(shown ? circuit.id : null)}
                    onPointerLeave={() => setHighlight(null)}
                    onFocus={() => setHighlight(shown ? circuit.id : null)}
                    onBlur={() => setHighlight(null)}
                    className={cn(
                      "inline-flex min-h-10 items-center gap-2 rounded-control border px-3 text-sm font-medium whitespace-nowrap transition-colors",
                      shown ? "border-input bg-card text-foreground hover:bg-muted" : "border-border bg-muted text-muted-foreground line-through",
                    )}
                  >
                    <span aria-hidden className="size-3 rounded-full" style={{ backgroundColor: shown ? circuitColor(circuit.code) : "transparent", border: `2px solid ${circuitColor(circuit.code)}` }} />
                    {circuit.id}
                    {measures ? <span className="font-mono text-xs text-muted-foreground">{formatNumber(circuit.conduitOrderM, 1)} m</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </Card>
  );
}
