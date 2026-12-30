"use client";

// Piezas que comparten las dos tarjetas del modelo (vivienda y edificio):
// botones sobre el modelo, fichas del circuito y del punto elegidos, la
// pantalla completa y lo que tapa la ficha cuando va encima del modelo.

import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { Camera } from "lucide-react";
import { StatusLight } from "@/components/calculadora/status-light";
import { buttonVariants } from "@/components/ui/button";
import { formatNumber } from "@/lib/formato";
import { SINGLE_PHASE_CONDUCTOR_IDENTIFICATION } from "@/lib/normativa/conductores";
import { pointWallLink } from "@/lib/pared/desde-plano";
import type { PlanCircuit, PlanPoint } from "@/lib/planos/analizar";
import type { BuildingAnalysis } from "@/lib/planos/edificio";
import { CONDUCTOR_DRAW_COLORS, PROTECTION_STRIPE_COLOR } from "./colores";

/** Lo que acerca o aleja cada pulsación de los botones. */
export const BUTTON_ZOOM = 1.7;
/** Fondo del lienzo del modelo (--stage: papel en claro, pantalla en oscuro). */
export const STAGE_BACKGROUND = "var(--stage)";
/** Rejilla de las fichas: el dato no se parte en dos líneas; si falta sitio, se parte el nombre. */
export const SHEET_GRID = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-sm";

const section = (value: number): string => formatNumber(value, value % 1 === 0 ? 0 : 1);

/** Botón cuadrado que va encima del modelo. */
export function StageButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode }) {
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

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium whitespace-nowrap text-foreground">{children}</dd>
    </>
  );
}

/** Ficha del circuito elegido: lo que lleva su tubo y lo que mide. */
/** Datos de un circuito. Sin `measures` (el plan no incluye la medición) no salen los metros ni la caída de tensión. */
export function CircuitSheet({ circuit, marginPercent, measures = true }: { circuit: PlanCircuit; marginPercent: number; measures?: boolean }) {
  const margin = formatNumber(marginPercent, 0);
  return (
    <>
      <dl className={SHEET_GRID}>
        <Row label="Tubo">
          Ø {circuit.conduitMm} mm{measures ? ` · ${formatNumber(circuit.conduitM, 1)} m` : ""}
        </Row>
        <Row label="Conductores">
          {circuit.conductors} × {section(circuit.sectionMm2)} mm²
        </Row>
        <Row label="Automático">{circuit.breakerA} A</Row>
        <Row label="Puntos">{circuit.pointIds.length}</Row>
        {measures ? (
          <>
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
          </>
        ) : null}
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
export function PointSheet({ point, circuits, measures = true }: { point: PlanPoint; circuits: number; measures?: boolean }) {
  return (
    <dl className={SHEET_GRID}>
      <Row label="Estancia">{point.roomName || "Fuera de las estancias"}</Row>
      <Row label="Altura de montaje">{formatNumber(point.heightM, 2)} m</Row>
      {point.kind === "panel" ? (
        <Row label="Circuitos que salen">{circuits}</Row>
      ) : point.kind === "telecom" ? null : (
        <>
          <Row label="Circuito">{point.circuitId ?? "No se cablea"}</Row>
          {measures && point.lengthM !== null ? <Row label="Tubo desde el cuadro">{formatNumber(point.lengthM, 1)} m</Row> : null}
        </>
      )}
    </dl>
  );
}

/** Ver ese punto sobre una foto de la pared, a su tamaño. Se abre aparte: al salir de esta página se pierde el plano. */
export function WallLink({ building, floorKey, point }: { building: BuildingAnalysis; floorKey: string; point: PlanPoint }) {
  const link = useMemo(() => pointWallLink(building, floorKey, point), [building, floorKey, point]);
  if (!link) return null;
  return (
    <a href={link} target="_blank" className={buttonVariants({ variant: "outline", size: "compact" })}>
      <Camera aria-hidden />
      Ver en la pared
    </a>
  );
}

/** A pantalla completa la página de debajo no se mueve, y Escape vuelve a la página. */
export function useFullscreen(expanded: boolean, onExit: () => void) {
  useEffect(() => {
    if (!expanded) return;
    const page = document.documentElement;
    const before = page.style.overflow;
    page.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      page.style.overflow = before;
      window.removeEventListener("keydown", onKey);
    };
  }, [expanded, onExit]);
}

// En pantallas medianas y grandes la ficha va encima del modelo, arriba a la
// izquierda (md:left-3 y md:w-[21.5rem]): lo que tapa, con su margen, es lo
// que los visores dejan libre a la izquierda.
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

/** Lo que tapa una ficha abierta por la izquierda del modelo. */
export function useSheetCover(open: boolean): number {
  const cover = useSyncExternalStore(subscribeSheetBeside, sheetCoverPx, () => 0);
  return open ? cover : 0;
}
