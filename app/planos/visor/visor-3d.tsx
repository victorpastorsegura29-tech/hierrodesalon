"use client";

// Lienzo del visor 3D dentro de la página. El motor (uno solo para toda la
// página) se monta aquí y se queda con su escena aunque cambien las plantas,
// el modelo, el tema o lo elegido: esta pieza solo le pasa los cambios.

import { useEffect, useRef, type RefObject } from "react";
import type { BuildingAnalysis } from "@/lib/planos/edificio";
import type { BuildingModelKind, ModelSelection, ViewerApi, ViewMode } from "../visor-tipos";
import type { ChannelFilterBy } from "./canales";
import { MeasurePanel, StageTools } from "./herramientas";
import { getEngine, type VisorDom, type VisorEvents, type VisorProps } from "./motor";
import { SituationMap } from "./plano-situacion-vista";

export interface Visor3DProps {
  preview?: boolean;
  building: BuildingAnalysis;
  /** Plantas que se enseñan (claves), en cualquier combinación. */
  floorKeys: readonly string[];
  model: BuildingModelKind;
  separated: boolean;
  /** Filtros apagados: circuitos (vivienda), tipos de circuito (edificio) o redes (telecomunicaciones). */
  hidden: ReadonlySet<string>;
  filterBy: ChannelFilterBy;
  /** Filtro resaltado desde la leyenda. */
  highlight: string | null;
  /** Tipos de mecanismo ocultos desde la leyenda de mecanismos. */
  hiddenSymbols: ReadonlySet<string>;
  selection: ModelSelection | null;
  onSelect: (selection: ModelSelection | null) => void;
  selectedUnit: string | null;
  onSelectUnit: (key: string | null) => void;
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
  /** Se ha tocado el rótulo de una planta: verla sola. */
  onIsolateFloor: (key: string) => void;
  /** Píxeles que tapa la ficha por la izquierda. */
  coverLeft: number;
  apiRef: RefObject<ViewerApi | null>;
  onUnavailable: () => void;
  /** Texto para los lectores de pantalla. */
  label: string;
}

function visorProps(props: Visor3DProps): VisorProps {
  return {
    building: props.building,
    preview: props.preview,
    floorKeys: props.floorKeys,
    model: props.model,
    separated: props.separated,
    hidden: props.hidden,
    filterBy: props.filterBy,
    highlight: props.highlight,
    hiddenSymbols: props.hiddenSymbols,
    selection: props.selection,
    selectedUnit: props.selectedUnit,
    mode: props.mode,
    coverLeft: props.coverLeft,
  };
}


export default function Visor3D(props: Visor3DProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const scaleBarRef = useRef<HTMLDivElement>(null);
  const scaleTextRef = useRef<HTMLSpanElement>(null);
  const placeRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const furnitureNoteRef = useRef<HTMLParagraphElement>(null);
  const mounted = useRef(false);

  // Lo último que ha pedido la página, para los avisos del motor.
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  const { apiRef } = props;
  useEffect(() => {
    const root = rootRef.current;
    const host = hostRef.current;
    if (!root || !host) return;
    const engine = getEngine();
    const dom: VisorDom = { root, host, scaleBar: scaleBarRef.current, scaleText: scaleTextRef.current, place: placeRef.current, tip: tipRef.current, furnitureNote: furnitureNoteRef.current };
    const events: VisorEvents = {
      onSelect: (selection) => latest.current.onSelect(selection),
      onSelectUnit: (key) => latest.current.onSelectUnit(key),
      onModeChange: (mode) => latest.current.onModeChange(mode),
      onIsolateFloor: (key) => latest.current.onIsolateFloor(key),
      onUnavailable: () => latest.current.onUnavailable(),
    };
    if (!engine.mount(dom, visorProps(latest.current), events)) {
      latest.current.onUnavailable();
      return;
    }
    mounted.current = true;
    apiRef.current = {
      zoomBy: (factor) => engine.zoomBy(factor),
      reset: () => engine.reset(),
      closeUp: (selection) => engine.closeUp(selection),
    };
    return () => {
      mounted.current = false;
      apiRef.current = null;
      engine.unmount(dom);
    };
  }, [apiRef]);

  const { building, floorKeys, model, separated, hidden, filterBy, highlight, hiddenSymbols, selection, selectedUnit, mode, coverLeft, preview } = props;
  useEffect(() => {
    if (!mounted.current) return;
    const engine = getEngine();
    const events: VisorEvents = {
      onSelect: (value) => latest.current.onSelect(value),
      onSelectUnit: (key) => latest.current.onSelectUnit(key),
      onModeChange: (value) => latest.current.onModeChange(value),
      onIsolateFloor: (key) => latest.current.onIsolateFloor(key),
      onUnavailable: () => latest.current.onUnavailable(),
    };
    engine.update({ building, floorKeys, model, separated, hidden, filterBy, highlight, hiddenSymbols, selection, selectedUnit, mode, coverLeft, preview }, events);
  }, [building, floorKeys, model, separated, hidden, filterBy, highlight, hiddenSymbols, selection, selectedUnit, mode, coverLeft, preview]);

  return (
    <div
      ref={rootRef}
      className="relative h-full w-full touch-none overflow-hidden outline-none [container-type:size] transition-colors duration-500 select-none data-[night=true]:bg-display focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      data-ready="false"
      tabIndex={0}
      role="application"
      aria-label={props.label}
    >
      <div ref={hostRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      {/* Escala: cuánto mide en la realidad lo que se está viendo. */}
      <div data-label-block className="pointer-events-none absolute bottom-3 left-3 z-[2] flex max-w-[calc(100%-5.25rem)] flex-col items-start gap-1">
        {preview ? null : <MeasurePanel />}
        <div ref={placeRef} className="rounded-control bg-card/90 px-2.5 py-1 text-sm font-medium text-foreground shadow-card" style={{ display: "none" }} />
        <div className="flex items-end gap-2 rounded-control bg-card/85 px-2 py-1 shadow-card">
          <div ref={scaleBarRef} className="h-1.5 border-x-2 border-b-2 border-foreground" style={{ width: 0 }} />
          <span ref={scaleTextRef} className="font-mono text-xs leading-none font-medium text-foreground" />
        </div>
        {/* En la portada el piso entero es de ejemplo: el aviso sobra */}
        {preview ? null : (
          <p ref={furnitureNoteRef} className="rounded-control bg-card/85 px-2 py-1 text-xs leading-none text-muted-foreground shadow-card" style={{ display: "none" }}>
            Muebles de ejemplo: no salen del plano
          </p>
        )}
      </div>
      {preview ? null : <StageTools view={{ building, floorKeys, model, hidden, filterBy, hiddenSymbols, selection }} />}
      {preview ? null : <SituationMap building={building} floorKeys={floorKeys} />}
      {/* Ficha breve de lo que hay bajo el cursor. */}
      <div ref={tipRef} className="pointer-events-none absolute top-0 left-0 z-[3] max-w-64 rounded-control bg-foreground px-2.5 py-1.5 text-background shadow-raised" style={{ display: "none" }}>
        <p className="text-sm leading-snug font-semibold" />
        <p className="text-xs leading-snug opacity-80" />
      </div>
    </div>
  );
}
