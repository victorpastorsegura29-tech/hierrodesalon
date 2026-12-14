"use client";

// Tarjeta del modelo de la instalación: el visor 3D o la vista en planta, sus
// botones (recorrer por dentro, pantalla completa, acercar), la ficha de lo
// que se ha elegido y la leyenda de circuitos. Todos los datos que enseña
// salen de la medición (/lib/planos): aquí no se calcula nada.

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Box, Footprints, Map as MapIcon, Maximize2, Minimize2, Minus, Plus, RotateCcw, ScanSearch, X } from "lucide-react";
import { StatusLight } from "@/components/calculadora/status-light";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatNumber } from "@/lib/formato";
import { SINGLE_PHASE_CONDUCTOR_IDENTIFICATION } from "@/lib/normativa/conductores";
import type { PlanAnalysis, PlanCircuit, PlanPoint } from "@/lib/planos/analizar";
import { POINT_KIND_NAMES } from "@/lib/planos/clasificar";
import { cn } from "@/lib/utils";
import { circuitColor, CONDUCTOR_DRAW_COLORS, PROTECTION_STRIPE_COLOR } from "./colores";
import { PlanView2D } from "./plan-view-2d";
import type { ModelSelection, ViewerApi, ViewMode } from "./visor-tipos";

// El visor 3D pesa (three.js) y solo funciona en el navegador: se carga aparte.
const PlanViewer3D = dynamic(() => import("./plan-viewer-3d"), {
  ssr: false,
  loading: () => <p className="grid h-full place-items-center text-sm text-muted-foreground">Cargando el visor 3D…</p>,
});

interface PlanModelProps {
  analysis: PlanAnalysis;
  /** Circuitos que no se dibujan. */
  hidden: ReadonlySet<string>;
  onToggleCircuit: (id: string) => void;
  /** Circuito o punto elegido (también se elige desde la tabla de circuitos). */
  selection: ModelSelection | null;
  onSelect: (selection: ModelSelection | null) => void;
  /** Para poder llevar la página hasta la tarjeta. */
  id?: string;
}

/** Lo que acerca o aleja cada pulsación de los botones. */
const BUTTON_ZOOM = 1.7;
/** Fondo del modelo: más claro arriba, como un plató. Usa los colores del tema. */
const STAGE_BACKGROUND = "radial-gradient(120% 85% at 50% 0%, var(--card) 0%, var(--muted) 100%)";

const section = (value: number): string => formatNumber(value, value % 1 === 0 ? 0 : 1);

/** Botón redondo que va encima del modelo. */
function StageButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      className="grid size-11 place-items-center text-foreground transition-colors hover:bg-muted active:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground [&_svg]:size-5"
    >
      {children}
    </button>
  );
}

/** Rejilla de las fichas: el dato no se parte en dos líneas; si falta sitio, se parte el nombre. */
const SHEET_GRID = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium whitespace-nowrap text-foreground">{children}</dd>
    </>
  );
}

/** Ficha del circuito elegido: lo que lleva su tubo y lo que mide. */
function CircuitSheet({ circuit, marginPercent }: { circuit: PlanCircuit; marginPercent: number }) {
  const margin = formatNumber(marginPercent, 0);
  return (
    <>
      <dl className={SHEET_GRID}>
        <Row label="Tubo">
          Ø {circuit.conduitMm} mm · {formatNumber(circuit.conduitM, 1)} m
        </Row>
        <Row label="Conductores">
          {circuit.conductors} × {section(circuit.sectionMm2)} mm²
        </Row>
        <Row label="Automático">{circuit.breakerA} A</Row>
        <Row label="Puntos">{circuit.pointIds.length}</Row>
        <Row label="Tubo con margen">
          {formatNumber(circuit.conduitOrderM, 1)} m <span className="font-normal text-muted-foreground">(+{margin} %)</span>
        </Row>
        <Row label="Conductor con margen">
          {formatNumber(circuit.cableOrderM, 1)} m <span className="font-normal text-muted-foreground">(+{margin} %)</span>
        </Row>
        {/* Ocupa las dos columnas para que el semáforo no estreche la de los nombres. */}
        <div className="col-span-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <dt className="text-muted-foreground">Caída de tensión</dt>
          <dd className="inline-flex items-center gap-2 font-medium whitespace-nowrap text-foreground">
            {formatNumber(circuit.dropPercent, 2)} %
            <StatusLight status={circuit.status} size="sm" />
          </dd>
        </div>
      </dl>
      <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-2.5 text-xs text-muted-foreground" aria-label="Conductores que lleva el tubo">
        {SINGLE_PHASE_CONDUCTOR_IDENTIFICATION.map((conductor) => (
          <li key={conductor.role} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className="h-2.5 w-5 rounded-full"
              style={{
                background:
                  conductor.role === "protection"
                    ? `repeating-linear-gradient(90deg, ${CONDUCTOR_DRAW_COLORS.protection} 0 5px, ${PROTECTION_STRIPE_COLOR} 5px 10px)`
                    : CONDUCTOR_DRAW_COLORS[conductor.role],
              }}
            />
            {conductor.name}: {conductor.colorName}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Ficha del punto elegido: qué es, dónde está y de qué circuito cuelga. */
function PointSheet({ point, circuits }: { point: PlanPoint; circuits: number }) {
  return (
    <dl className={SHEET_GRID}>
      <Row label="Estancia">{point.roomName || "Fuera de las estancias"}</Row>
      <Row label="Altura de montaje">{formatNumber(point.heightM, 2)} m</Row>
      {point.kind === "panel" ? (
        <Row label="Circuitos que salen">{circuits}</Row>
      ) : (
        <>
          <Row label="Circuito">{point.circuitId ?? "No se cablea"}</Row>
          {point.lengthM !== null ? <Row label="Tubo desde el cuadro">{formatNumber(point.lengthM, 1)} m</Row> : null}
        </>
      )}
    </dl>
  );
}

export function PlanModel({ analysis, hidden, onToggleCircuit, selection, onSelect, id }: PlanModelProps) {
  const [view, setView] = useState<"3d" | "2d">("3d");
  const [canUse3D, setCanUse3D] = useState(true);
  const [mode, setMode] = useState<ViewMode>("orbit");
  // Circuito sobre el que está el cursor en la leyenda.
  const [highlight, setHighlight] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const apiRef = useRef<ViewerApi | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const showing3D = view === "3d" && canUse3D;
  const walking = showing3D && mode === "walk";

  // A pantalla completa la página de debajo no se mueve, y Escape vuelve a la página.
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

  // Lo elegido solo vale si sigue existiendo en la medición de ahora.
  const chosenCircuit = selection?.kind === "circuit" ? analysis.circuits.find((circuit) => circuit.id === selection.id) : undefined;
  const chosenPoint = selection?.kind === "point" ? analysis.points.find((point) => point.id === selection.id) : undefined;
  const active = chosenCircuit || chosenPoint ? selection : null;
  const pointCircuit = chosenPoint?.circuitId ? analysis.circuits.find((circuit) => circuit.id === chosenPoint.circuitId) : undefined;

  const toggle = (circuitId: string) => {
    // Al ocultar el circuito elegido, su ficha se cierra.
    const owner = chosenCircuit?.id ?? chosenPoint?.circuitId ?? null;
    if (!hidden.has(circuitId) && owner === circuitId) onSelect(null);
    onToggleCircuit(circuitId);
  };

  return (
    <Card id={id} className={cn("overflow-hidden", expanded && "fixed inset-0 z-[45] flex flex-col rounded-none border-0")} data-expanded={expanded}>
      {/* A pantalla completa en pantallas estrechas, la cabecera se queda en los botones para dejar sitio al modelo. */}
      <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-4 sm:px-6", expanded && "max-sm:py-2")}>
        <h2 className={cn("label-instrument text-muted-foreground", expanded && "max-sm:sr-only")}>Modelo de la instalación</h2>
        <div className="flex flex-wrap gap-2">
          {canUse3D ? (
            <>
              <Button variant={showing3D ? "primary" : "outline"} size="compact" aria-pressed={showing3D} onClick={() => setView("3d")}>
                <Box aria-hidden />
                3D
              </Button>
              <Button
                variant={showing3D ? "outline" : "primary"}
                size="compact"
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
          {showing3D ? (
            <Button variant={walking ? "primary" : "outline"} size="compact" aria-pressed={walking} onClick={() => setMode(walking ? "orbit" : "walk")}>
              <Footprints aria-hidden />
              Recorrer por dentro
            </Button>
          ) : null}
        </div>
      </div>

      <div className={cn("relative", expanded && "flex min-h-0 flex-1 flex-col")}>
        <div ref={stageRef} className={cn("relative border-y border-border", expanded ? "min-h-0 flex-1" : "h-[22rem] sm:h-[32rem]")} style={{ background: STAGE_BACKGROUND }}>
          {showing3D ? (
            <PlanViewer3D
              analysis={analysis}
              hidden={hidden}
              mode={mode}
              onModeChange={setMode}
              selection={active}
              onSelect={onSelect}
              highlight={highlight}
              apiRef={apiRef}
              onUnavailable={() => setCanUse3D(false)}
            />
          ) : (
            <PlanView2D analysis={analysis} hidden={hidden} selection={active} onSelect={onSelect} highlight={highlight} apiRef={apiRef} />
          )}

          {/* Botones encima del modelo. */}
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
          {walking ? (
            <div className="absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-control border border-border bg-card py-1 pr-1 pl-3 text-sm font-medium whitespace-nowrap text-foreground shadow-card">
              Recorrido interior
              <button type="button" onClick={() => setMode("orbit")} className="min-h-9 rounded-[7px] px-2.5 text-primary transition-colors hover:bg-muted">
                Salir
              </button>
            </div>
          ) : null}
        </div>

        {/* Ficha de lo elegido: sobre el modelo en pantallas anchas y debajo en las estrechas. */}
        {active && (chosenCircuit || chosenPoint) ? (
          <section
            aria-label="Ficha de lo elegido"
            className={cn(
              "border-b border-border bg-card p-4 md:absolute md:top-3 md:left-3 md:max-h-[calc(100%-4.5rem)] md:w-[21.5rem] md:overflow-y-auto md:rounded-control md:border md:shadow-raised",
              // A pantalla completa, debajo del modelo, no puede comérselo: se desliza dentro de su sitio.
              expanded && "max-md:max-h-[42%] max-md:shrink-0 max-md:overflow-y-auto",
            )}
          >
            <div className="mb-2.5 flex items-start justify-between gap-3">
              <h3 className="flex min-w-0 items-start gap-2 text-[0.9375rem] leading-snug font-semibold text-foreground">
                {chosenCircuit ? (
                  <>
                    <span aria-hidden className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ backgroundColor: circuitColor(chosenCircuit.code) }} />
                    <span>
                      {chosenCircuit.id}
                      <span className="block text-sm font-normal text-muted-foreground">{chosenCircuit.name}</span>
                    </span>
                  </>
                ) : chosenPoint ? (
                  <span>{POINT_KIND_NAMES[chosenPoint.kind]}</span>
                ) : null}
              </h3>
              <button type="button" aria-label="Cerrar la ficha" onClick={() => onSelect(null)} className="-mt-1.5 -mr-1.5 grid size-9 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                <X aria-hidden className="size-5" />
              </button>
            </div>
            {chosenCircuit ? <CircuitSheet circuit={chosenCircuit} marginPercent={analysis.options.marginPercent} /> : null}
            {chosenPoint ? <PointSheet point={chosenPoint} circuits={analysis.circuits.filter((circuit) => circuit.panelId === chosenPoint.id).length} /> : null}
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
              ? "Arrastra para girar y usa la rueda o dos dedos para acercarte: de cerca se ven los conductores dentro de cada tubo. Toca un tubo o un mecanismo para ver sus datos."
              : "Usa la rueda o dos dedos para acercarte y arrastra para moverte por el plano. Toca un circuito o un punto para ver sus datos."}
        </p>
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
                    <span className="font-mono text-xs text-muted-foreground">{formatNumber(circuit.conduitM, 1)} m</span>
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
