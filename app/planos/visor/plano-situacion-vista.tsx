"use client";

// Plano de situación al recorrer por dentro: un plano pequeño con dónde se está
// y hacia dónde se mira. Con el ratón se toca una estancia y se va a ella; con
// el dedo, el primer toque lo agranda (en pequeño no se acierta) y el segundo
// elige la estancia.

import { useCallback, useId, useMemo, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";
import { Maximize2, X } from "lucide-react";
import type { BuildingAnalysis } from "@/lib/planos/edificio";
import { formatNumber } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { viewStore } from "./estado";
import { getEngine } from "./motor";
import { fitName, SIGHT_CONE_M, type FloorPlanMap, type MapRoom } from "./plano-situacion";

/** Lo que mide como mucho el plano pequeño, en móvil y en ordenador. */
const SMALL = { width: 116, height: 104 };
const WIDE = { width: 184, height: 156 };
/** Aire alrededor de la planta, en metros. */
const PAD_M = 0.35;
/** Letra de los nombres en el plano grande, en píxeles. */
const NAME_PX = 11.5;

const fit = (ratio: number, box: { width: number; height: number }) => (ratio > box.width / box.height ? { width: box.width, height: Math.round(box.width / ratio) } : { width: Math.round(box.height * ratio), height: box.height });

const isTouch = (event: MouseEvent | KeyboardEvent): boolean => "pointerType" in event.nativeEvent && event.nativeEvent.pointerType === "touch";

export function SituationMap({ building, floorKeys }: { building: BuildingAnalysis; floorKeys: readonly string[] }) {
  const { walkFloor, walkRoom } = useSyncExternalStore(viewStore.subscribe, viewStore.get, viewStore.get);
  const [open, setOpen] = useState(false);
  // Planta que se mira en el plano grande: la que se recorre, salvo que se elija otra.
  const [picked, setPicked] = useState<string | null>(null);
  const floorKey = open && picked && floorKeys.includes(picked) ? picked : walkFloor;
  const plan = useMemo(() => (floorKey && building.floors.some((floor) => floor.key === floorKey) ? getEngine().planMapOf(floorKey) : null), [building, floorKey]);
  const close = useCallback(() => {
    setOpen(false);
    setPicked(null);
  }, []);

  if (!plan || !floorKey) return null;
  const go = (room: MapRoom) => {
    getEngine().goToRoom(floorKey, room.id);
    close();
  };
  const ratio = (plan.width + 2 * PAD_M) / (plan.height + 2 * PAD_M);

  if (!open) {
    const [small, wide] = [fit(ratio, SMALL), fit(ratio, WIDE)];
    const size = { "--small-w": `${small.width}px`, "--small-h": `${small.height}px`, "--wide-w": `${wide.width}px`, "--wide-h": `${wide.height}px` } as CSSProperties;
    return (
      <div data-visor-ui data-label-block style={size} className="absolute top-[4.25rem] left-3 z-10 rounded-control border border-border bg-card/95 p-1 shadow-card md:top-3 md:right-[4.125rem] md:left-auto">
        {/* En un visor bajo se queda en la mitad de arriba: la de abajo es para lo que se está viendo. */}
        <PlanDrawing plan={plan} here={walkRoom} onRoom={(room, event) => (isTouch(event) ? setOpen(true) : go(room))} onEmpty={() => setOpen(true)} style={{ aspectRatio: ratio }} className="block h-[min(var(--small-h),50cqh-7.75rem)] w-auto max-w-[var(--small-w)] md:h-[var(--wide-h)] md:max-w-[var(--wide-w)]" />
        <button
          type="button"
          aria-label="Agrandar el plano para elegir estancia"
          title="Agrandar el plano"
          onClick={() => setOpen(true)}
          className="absolute -right-2 -bottom-2 grid size-7 place-items-center rounded-full border border-border bg-card text-foreground shadow-card transition-colors hover:bg-muted"
        >
          <Maximize2 aria-hidden className="size-3.5" />
        </button>
      </div>
    );
  }

  const floors = building.floors.filter((floor) => floorKeys.includes(floor.key));
  return (
    <section
      data-visor-ui
      data-label-block
      aria-label="Elegir estancia"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        close();
      }}
      className="absolute inset-x-3 top-3 z-20 mx-auto flex max-h-[calc(100%-1.5rem)] max-w-[26rem] flex-col rounded-control border border-border bg-card shadow-raised"
    >
      <div className="flex items-center justify-between gap-2 py-1 pr-1 pl-3">
        <p className="text-sm font-semibold text-foreground">Toca una estancia para ir</p>
        <button type="button" autoFocus aria-label="Cerrar el plano" onClick={close} className="grid size-11 shrink-0 place-items-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
          <X aria-hidden className="size-5" />
        </button>
      </div>
      {floors.length > 1 ? (
        <div role="group" aria-label="Planta" className="flex shrink-0 gap-1.5 overflow-x-auto px-3 pb-2">
          {floors.map((floor) => (
            <button
              key={floor.key}
              type="button"
              aria-pressed={floor.key === floorKey}
              onClick={() => setPicked(floor.key)}
              className={cn("min-h-9 shrink-0 rounded-control border px-2.5 text-sm font-medium whitespace-nowrap transition-colors", floor.key === floorKey ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card text-foreground hover:bg-muted")}
            >
              {floor.name}
            </button>
          ))}
        </div>
      ) : null}
      <PlanDrawing plan={plan} here={floorKey === walkFloor ? walkRoom : -1} onRoom={go} named style={{ aspectRatio: ratio }} className="mx-2 mb-2 block min-h-0 w-[calc(100%-1rem)]" />
    </section>
  );
}

interface PlanDrawingProps {
  plan: FloorPlanMap;
  /** Estancia en la que se está (-1: en otra planta). */
  here: number;
  onRoom: (room: MapRoom, event: MouseEvent | KeyboardEvent) => void;
  /** Se ha tocado un muro o el borde. */
  onEmpty?: () => void;
  /** Con los nombres de las estancias. */
  named?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** El dibujo: muros, estancias que se pueden tocar y «estás aquí». */
function PlanDrawing({ plan, here, onRoom, onEmpty, named, className, style }: PlanDrawingProps) {
  const shade = useId();
  const [width, height] = [plan.width + 2 * PAD_M, plan.height + 2 * PAD_M];
  /** Píxeles por metro del dibujo, para que la letra mida siempre lo mismo. */
  const [scale, setScale] = useState(0);
  const board = useCallback(
    (element: SVGSVGElement | null) => {
      if (!element || !named) return;
      const observer = new ResizeObserver(([entry]) => setScale(Math.min(entry.contentRect.width / width, entry.contentRect.height / height)));
      observer.observe(element);
      return () => observer.disconnect();
    },
    [named, width, height],
  );
  const marker = useCallback((element: SVGGElement | null) => {
    viewStore.setHere(element);
    if (element) getEngine().invalidate();
  }, []);
  return (
    <svg
      ref={board}
      viewBox={`${plan.left - PAD_M} ${plan.top - PAD_M} ${width} ${height}`}
      role="group"
      aria-label="Plano de situación"
      style={style}
      className={className}
      onClick={(event) => {
        if (!(event.target as Element).closest("[role=button]")) onEmpty?.();
      }}
    >
      <defs>
        <radialGradient id={shade} gradientUnits="userSpaceOnUse" cx="0" cy="0" r={SIGHT_CONE_M}>
          <stop offset="0.1" stopOpacity="0.55" className="[stop-color:var(--primary-text)]" />
          <stop offset="1" stopOpacity="0" className="[stop-color:var(--primary-text)]" />
        </radialGradient>
      </defs>
      <path d={plan.outline} fillRule="evenodd" className="fill-foreground/75" />
      <path d={plan.free} fillRule="evenodd" className="fill-card" />
      {plan.rooms.map((room) => (
        <path
          key={room.id}
          d={room.path}
          fillRule="evenodd"
          role="button"
          tabIndex={0}
          aria-label={`Ir a ${room.name}, ${formatNumber(room.areaM2, 1)} metros cuadrados`}
          aria-current={room.id === here ? "location" : undefined}
          onClick={(event) => onRoom(room, event)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            onRoom(room, event);
          }}
          className={cn("cursor-pointer outline-none transition-[fill] duration-150 hover:fill-accent/45 focus-visible:fill-accent/60", room.id === here ? "fill-accent/25" : "fill-foreground/6")}
        >
          <title>{room.name}</title>
        </path>
      ))}
      {named && scale > 0
        ? plan.rooms.map((room) => {
            const lines = fitName(room.name, room.widthM * scale - 4, room.heightM * scale - 2, NAME_PX);
            const size = NAME_PX / scale;
            return lines ? (
              <text key={room.id} aria-hidden textAnchor="middle" fontSize={size} className="pointer-events-none fill-foreground font-medium">
                {lines.map((line, row) => (
                  <tspan key={row} x={room.x} y={room.y + (row - (lines.length - 1) / 2) * size * 1.1 + size * 0.35}>
                    {line}
                  </tspan>
                ))}
              </text>
            ) : null;
          })
        : null}
      {here >= 0 ? (
        <g ref={marker} className="pointer-events-none">
          <path fill={`url(#${shade})`} />
          <circle r={0.42} className="fill-card" />
          <circle r={0.28} className="fill-primary-text" />
        </g>
      ) : null}
    </svg>
  );
}
