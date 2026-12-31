"use client";

// Vista en planta: muros, estancias, puntos y el recorrido de cada circuito.
// Se mueve como el modelo 3D (arrastrar, rueda, dos dedos, doble toque,
// teclado e inercia: `visor/plano-movimiento.ts`), lleva los mismos rótulos y
// lo que se elige aquí queda elegido en el 3D. Aquí no se calcula ningún
// metro: se dibuja lo que ha salido de la medición (/lib/planos).

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { PlanAnalysis } from "@/lib/planos/analizar";
import { POINT_KIND_NAMES } from "@/lib/planos/clasificar";
import { circuitColor } from "./colores";
import { GLYPH_STROKE, SYMBOLS, symbolLayers, symbolOfPoint } from "./simbolos-mecanismos";
import { viewStore } from "./visor/estado";
import { paintPlanOverlay, PlanMotion, type PlanFrame } from "./visor/plano-movimiento";
import { SelectionRing } from "./anillo-seleccion";
import { LabelLayer, roomLabelText, type LabelSpec } from "./visor/rotulos";
import type { ModelSelection, ViewerApi } from "./visor-tipos";

interface PlanView2DProps {
  analysis: PlanAnalysis;
  /** Clave de la planta, para abrir la misma zona que la vista Planta del 3D. */
  floorKey: string;
  /** Circuitos que no se dibujan. */
  hidden: ReadonlySet<string>;
  /** Tipos de mecanismo que no se dibujan (claves de `SYMBOLS`). */
  hiddenSymbols: ReadonlySet<string>;
  /** Circuito o punto elegido. */
  selection: ModelSelection | null;
  onSelect: (selection: ModelSelection | null) => void;
  /** Circuito que se resalta desde la leyenda, sin elegirlo. */
  highlight: string | null;
  /** Aquí deja la vista sus órdenes (acercar, recolocar, ver de cerca). */
  apiRef: RefObject<ViewerApi | null>;
  /** Al corregir a mano: un toque en el plano dice dónde va un punto (en metros de la medición). */
  onPlace?: ((position: { x: number; y: number }) => void) | null;
}

interface Extent {
  minX: number;
  maxY: number;
  width: number;
  height: number;
}

interface Size {
  width: number;
  height: number;
}

// Criterios de la vista (no son datos de la medición).
/** Margen en blanco alrededor de la planta, en metros. */
const PAD_M = 0.4;
/** Aumento máximo: píxeles que ocupa un metro. */
const MAX_SCALE_PX_M = 700;
/** Ancho de la zona que se enseña al ver de cerca un punto, en metros. */
const CLOSE_UP_SPAN_M = 3.2;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
/** Número con cuatro decimales como mucho, para que los trazados no pesen. */
const short = (value: number): string => String(Math.round(value * 1e4) / 1e4);

/** Píxeles por metro con los que la planta entera cabe en la vista. */
function fitScale(extent: Extent, size: Size): number {
  return Math.min(size.width / extent.width, size.height / extent.height);
}

function maxZoom(extent: Extent, size: Size): number {
  return Math.max(4, MAX_SCALE_PX_M / fitScale(extent, size));
}

/** Lo que se puede apartar el plano más allá de sus bordes: el ancho de los botones y su margen. */
const SLACK_PX = 64;

/**
 * Deja el encuadre dentro de lo permitido: ni más lejos que la planta entera ni
 * fuera de ella, salvo lo justo para sacar un mecanismo de debajo de un botón.
 */
function clampFrame(frame: PlanFrame, extent: Extent, size: Size): PlanFrame {
  const zoom = clamp(frame.zoom, 1, maxZoom(extent, size));
  const scale = fitScale(extent, size) * zoom;
  const halfWidth = size.width / scale / 2;
  const halfHeight = size.height / scale / 2;
  const slack = SLACK_PX / scale;
  const within = (value: number, half: number, total: number): number =>
    half * 2 >= total ? clamp(value, total / 2 - slack, total / 2 + slack) : clamp(value, half - slack, total - half + slack);
  return { cx: within(frame.cx, halfWidth, extent.width), cy: within(frame.cy, halfHeight, extent.height), zoom };
}

/** Circuito o punto que hay debajo de un elemento del dibujo. */
function targetOf(element: Element | null): { circuit: string | null; point: number | null } {
  const marked = element?.closest<SVGElement>("[data-circuit], [data-point]");
  const point = marked?.dataset.point;
  return { circuit: marked?.dataset.circuit ?? marked?.dataset.owner ?? null, point: point === undefined ? null : Number(point) };
}

/** Vista en planta: muros, estancias, puntos y el recorrido de cada circuito. */
export function PlanView2D({ analysis, floorKey, hidden, hiddenSymbols, selection, onSelect, highlight, apiRef, onPlace = null }: PlanView2DProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const barTextRef = useRef<HTMLSpanElement>(null);
  const motionRef = useRef<PlanMotion | null>(null);
  const labelsRef = useRef<LabelLayer | null>(null);
  /** Zona que dejó la vista Planta del 3D, a la espera de saber el tamaño de la vista. */
  const linkRef = useRef<ReturnType<typeof viewStore.takePlanLink>>(null);
  const [size, setSize] = useState<Size | null>(null);
  // `null` = la planta entera.
  const [frame, setFrame] = useState<PlanFrame | null>(null);
  // Circuito que hay bajo el cursor.
  const [hover, setHover] = useState<string | null>(null);

  const extent = useMemo<Extent | null>(() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const segment of [...analysis.geometry.walls, ...analysis.geometry.openings]) {
      minX = Math.min(minX, segment.a.x, segment.b.x);
      maxX = Math.max(maxX, segment.a.x, segment.b.x);
      minY = Math.min(minY, segment.a.y, segment.b.y);
      maxY = Math.max(maxY, segment.a.y, segment.b.y);
    }
    if (!Number.isFinite(minX)) return null;
    return { minX, maxY, width: maxX - minX + 2 * PAD_M, height: maxY - minY + 2 * PAD_M };
  }, [analysis]);
  const hasPlan = extent !== null;

  // Trazados que no cambian al acercar: su grosor se da en píxeles.
  const drawing = useMemo(() => {
    if (!extent) return null;
    // En el SVG la Y crece hacia abajo: se da la vuelta al plano.
    const x = (value: number): number => value - extent.minX + PAD_M;
    const y = (value: number): number => extent.maxY - value + PAD_M;
    const path = (segments: ReadonlyArray<{ a: { x: number; y: number }; b: { x: number; y: number } }>): string =>
      segments.map((segment) => `M${short(x(segment.a.x))} ${short(y(segment.a.y))}L${short(x(segment.b.x))} ${short(y(segment.b.y))}`).join("");
    const labels: LabelSpec[] = analysis.rooms.map((room) => ({ id: `room:${room.id}`, kind: "room", ...roomLabelText(room), x: x(room.center.x), y: 0, z: y(room.center.y), floorIndex: 0 }));
    return {
      walls: path(analysis.geometry.walls),
      openings: path([...analysis.geometry.openings, ...analysis.geometry.doorLeaves]),
      circuits: analysis.circuits.map((circuit) => ({ id: circuit.id, name: circuit.name, color: circuitColor(circuit.code), d: path(circuit.segments) })),
      points: analysis.points.map((point) => ({ ...point, symbol: symbolOfPoint(point.kind, point.wet), x: x(point.position.x), y: y(point.position.y) })),
      labels,
    };
  }, [analysis, extent]);

  const home: PlanFrame | null = extent ? { cx: extent.width / 2, cy: extent.height / 2, zoom: 1 } : null;
  const current: PlanFrame | null = extent && home ? (frame && size ? clampFrame(frame, extent, size) : home) : null;

  // Lo último de todo, para que los gestos no tengan que volver a engancharse.
  const latest = useRef({ frame: current, size, extent, analysis, selection, onSelect, floorKey, onPlace });
  // Antes que los demás efectos de después de pintar, para que vean lo de ahora.
  useLayoutEffect(() => {
    latest.current = { frame: current, size, extent, analysis, selection, onSelect, floorKey, onPlace };
  });

  // Un plano nuevo se enseña entero.
  const [shownFor, setShownFor] = useState(analysis.geometry);
  if (shownFor !== analysis.geometry) {
    setShownFor(analysis.geometry);
    setFrame(null);
  }

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !hasPlan) return;
    const labels = new LabelLayer();
    labelsRef.current = labels;
    root.appendChild(labels.element);
    const observer = new ResizeObserver(() => {
      if (root.clientWidth > 0 && root.clientHeight > 0) setSize({ width: root.clientWidth, height: root.clientHeight });
    });
    observer.observe(root);

    const scaleOf = (): number | null => {
      const { size: box, extent: area } = latest.current;
      return box && area ? fitScale(area, box) : null;
    };
    const paint = (now: PlanFrame) => {
      const { size: box } = latest.current;
      const fit = scaleOf();
      if (!box || !fit) return;
      paintPlanOverlay({ labels, bar: barRef.current, text: barTextRef.current }, { width: box.width, height: box.height, scale: fit * now.zoom, frame: now }, undefined, undefined, true);
    };
    /** Sitio del plano (en metros de la medición) que hay en un punto de la pantalla. */
    const planAt = (clientX: number, clientY: number): { x: number; y: number } | null => {
      const area = latest.current.extent;
      const spot = motion.toSheet(clientX, clientY);
      return area && spot ? { x: spot.x + area.minX - PAD_M, y: area.maxY + PAD_M - spot.y } : null;
    };
    /** Elige lo que hay en ese sitio; con un toque en el vacío, suelta lo elegido. */
    const choose = (clientX: number, clientY: number, double: boolean) => {
      // Colocando un punto a mano, el toque dice dónde va.
      const place = latest.current.onPlace;
      if (place) {
        const spot = planAt(clientX, clientY);
        if (spot) place(spot);
        return;
      }
      const target = targetOf(document.elementFromPoint(clientX, clientY));
      const current = latest.current;
      if (target.point !== null) current.onSelect({ kind: "point", id: target.point });
      else if (target.circuit !== null) {
        // Sitio del plano que se ha tocado, para que «Ver de cerca» vaya ahí.
        const spot = planAt(clientX, clientY);
        const { options } = current.analysis;
        current.onSelect({ kind: "circuit", id: target.circuit, at: spot ? { ...spot, h: options.routeLevel === "ceiling" ? options.ceilingHeightM : 0 } : null });
      } else if (!double && current.selection) current.onSelect(null);
    };

    const motion = new PlanMotion(root, {
      surface: () => svgRef.current,
      fitScale: scaleOf,
      clamp: (next) => {
        const { size: box, extent: area } = latest.current;
        return box && area ? clampFrame(next, area, box) : next;
      },
      home: () => {
        const area = latest.current.extent;
        return area ? { cx: area.width / 2, cy: area.height / 2, zoom: 1 } : { cx: 0, cy: 0, zoom: 1 };
      },
      onMove: paint,
      onSettle: (next) => setFrame(next),
      onTap: (clientX, clientY) => choose(clientX, clientY, false),
      onDoubleTap: (clientX, clientY) => choose(clientX, clientY, true),
      onHover: (clientX, clientY) => setHover(targetOf(document.elementFromPoint(clientX, clientY)).circuit),
      onLeave: () => setHover(null),
      onEscape: () => {
        if (!latest.current.selection) return false;
        latest.current.onSelect(null);
        return true;
      },
    });
    motionRef.current = motion;
    if (latest.current.frame) motion.sync(latest.current.frame);
    // Si se viene de la vista Planta del 3D, la misma zona con el mismo zoom.
    const link = viewStore.takePlanLink();
    linkRef.current = link && link.floorKey === latest.current.floorKey ? link : null;

    apiRef.current = {
      zoomBy: (factor) => motion.zoomBy(factor),
      reset: () => motion.reset(),
      closeUp: (target) => {
        const { size: box, extent: area, analysis: plan } = latest.current;
        const fit = scaleOf();
        if (!box || !area || !fit) return;
        const toX = (value: number): number => value - area.minX + PAD_M;
        const toY = (value: number): number => area.maxY - value + PAD_M;
        /** Encuadre que enseña una zona del dibujo con algo de aire alrededor. */
        const around = (left: number, right: number, top: number, bottom: number): PlanFrame => {
          const width = Math.max(right - left, 0.5) + 1.2;
          const height = Math.max(bottom - top, 0.5) + 1.2;
          return { cx: (left + right) / 2, cy: (top + bottom) / 2, zoom: Math.min(box.width / width, box.height / height) / fit };
        };
        const half = CLOSE_UP_SPAN_M / 2 - 0.6;
        if (target.kind === "point") {
          const point = plan.points.find((item) => item.id === target.id);
          if (point) motion.animateTo(around(toX(point.position.x) - half, toX(point.position.x) + half, toY(point.position.y) - half, toY(point.position.y) + half), 520);
          return;
        }
        const circuit = plan.circuits.find((item) => item.id === target.id);
        if (!circuit || circuit.segments.length === 0) return;
        if (target.at) {
          motion.animateTo(around(toX(target.at.x) - half, toX(target.at.x) + half, toY(target.at.y) - half, toY(target.at.y) + half), 520);
          return;
        }
        let left = Infinity;
        let right = -Infinity;
        let top = Infinity;
        let bottom = -Infinity;
        for (const segment of circuit.segments) {
          left = Math.min(left, toX(segment.a.x), toX(segment.b.x));
          right = Math.max(right, toX(segment.a.x), toX(segment.b.x));
          top = Math.min(top, toY(segment.a.y), toY(segment.b.y));
          bottom = Math.max(bottom, toY(segment.a.y), toY(segment.b.y));
        }
        motion.animateTo(around(left, right, top, bottom), 520);
      },
    };

    return () => {
      // La vista Planta del 3D abrirá la misma zona con el mismo zoom. Si la
      // zona que dejó el 3D no se llegó a usar (la vista se quita antes de
      // saber su tamaño), se deja para la próxima vez.
      const pending = linkRef.current;
      linkRef.current = null;
      const now = motion.current();
      const { size: box, extent: area, floorKey: key } = latest.current;
      const fit = scaleOf();
      if (pending) viewStore.leavePlanLink(pending);
      else if (now && box && area && fit) viewStore.leavePlanLink({ floorKey: key, x: now.cx + area.minX - PAD_M, y: area.maxY + PAD_M - now.cy, metersPerPixel: 1 / (fit * now.zoom) });
      observer.disconnect();
      motion.dispose();
      motionRef.current = null;
      labels.element.remove();
      labelsRef.current = null;
      apiRef.current = null;
    };
  }, [apiRef, hasPlan]);

  // Después de pintar: el movimiento sabe qué encuadre tiene el dibujo y los rótulos se recolocan.
  useLayoutEffect(() => {
    const motion = motionRef.current;
    const root = rootRef.current;
    if (!motion || !root || !current || !size || !extent) return;
    // Rótulos: los mismos que en el 3D (los que ya están se reutilizan).
    labelsRef.current?.setLabels(drawing?.labels ?? []);
    motion.sync(current);
    const link = linkRef.current;
    if (link) {
      linkRef.current = null;
      const fit = fitScale(extent, size);
      root.dataset.planLink = link.floorKey;
      motion.jumpTo({ cx: link.x - extent.minX + PAD_M, cy: extent.maxY + PAD_M - link.y, zoom: 1 / (link.metersPerPixel * fit) });
      return;
    }
    const live = motion.current() ?? current;
    paintPlanOverlay({ labels: labelsRef.current, bar: barRef.current, text: barTextRef.current }, { width: size.width, height: size.height, scale: fitScale(extent, size) * live.zoom, frame: live });
  });

  if (!extent || !drawing || !current) return null;

  // Píxeles por metro del dibujo pintado (antes de saber el tamaño de la vista, una escala de referencia).
  const scale = size ? fitScale(extent, size) * current.zoom : null;
  const halfWidth = size && scale ? size.width / scale / 2 : extent.width / 2;
  const halfHeight = size && scale ? size.height / scale / 2 : extent.height / 2;
  const viewBox = size ? `${short(current.cx - halfWidth)} ${short(current.cy - halfHeight)} ${short(halfWidth * 2)} ${short(halfHeight * 2)}` : `0 0 ${short(extent.width)} ${short(extent.height)}`;
  /** Metros del dibujo que ocupa un píxel. */
  const pixel = scale ? 1 / scale : 0.015;

  // Tamaños que no crecen sin fin al acercar: los símbolos se quedan entre unos píxeles y otros.
  const dot = clamp(0.13, 5.5 * pixel, 9 * pixel);

  const chosenCircuit = selection?.kind === "circuit" ? selection.id : selection?.kind === "point" ? (analysis.points.find((point) => point.id === selection.id)?.circuitId ?? null) : null;
  const soft = hover ?? highlight;
  const chosenPoint = selection?.kind === "point" ? drawing.points.find((point) => point.id === selection.id) : undefined;
  // Mecanismos que se ven: ni de un circuito oculto ni de un tipo oculto en la leyenda.
  const shownPoints = drawing.points.filter((point) => point.symbol !== null && !hiddenSymbols.has(point.symbol) && !(point.circuitId && hidden.has(point.circuitId)));
  // Un trazado por tipo de símbolo (y por si está atenuado), no un grupo por punto.
  const layers = symbolLayers(
    shownPoints.map((point) => ({ symbol: point.symbol!, x: point.x, y: point.y, dim: chosenCircuit !== null && point.kind !== "panel" && point.circuitId !== chosenCircuit })),
    dot,
  );

  return (
    <div
      ref={rootRef}
      data-plan-2d
      className="group/plano relative h-full w-full cursor-grab data-[placing=true]:cursor-crosshair touch-none overflow-hidden outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[dragging=true]:cursor-grabbing"
      tabIndex={0}
      role="group"
      aria-label="Vista en planta. Rueda o dos dedos para acercar, arrastrar para mover y más o menos en el teclado."
      data-zoom={current.zoom.toFixed(2)}
      data-placing={onPlace ? "true" : undefined}
      data-selected={selection ? (selection.kind === "circuit" ? selection.id : `punto-${selection.id}`) : ""}
    >
      <svg ref={svgRef} viewBox={viewBox} role="img" aria-label="Plano en planta con el recorrido de los circuitos" className="block h-full w-full" preserveAspectRatio="xMidYMid meet">
        <path d={drawing.walls} fill="none" stroke="var(--foreground)" strokeWidth={1.7} strokeLinecap="round" opacity={0.85} vectorEffect="non-scaling-stroke" />
        <path d={drawing.openings} fill="none" stroke="var(--muted-foreground)" strokeWidth={1.1} opacity={0.7} vectorEffect="non-scaling-stroke" />
        {drawing.circuits.map((circuit) => {
          if (hidden.has(circuit.id)) return null;
          const strong = chosenCircuit === circuit.id;
          const light = soft === circuit.id;
          return (
            <g key={circuit.id}>
              <path
                d={circuit.d}
                fill="none"
                stroke={circuit.color}
                strokeWidth={strong || light ? 4.2 : 2.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={strong || light ? 1 : chosenCircuit ? 0.2 : soft ? 0.45 : 0.92}
                vectorEffect="non-scaling-stroke"
              />
              {/* Zona ancha e invisible para acertar con el dedo. */}
              <path d={circuit.d} fill="none" stroke="transparent" strokeWidth={16} strokeLinecap="round" pointerEvents="stroke" vectorEffect="non-scaling-stroke" className="cursor-pointer" data-circuit={circuit.id}>
                <title>{`${circuit.id} · ${circuit.name}`}</title>
              </path>
            </g>
          );
        })}
        {layers.map((layer) => {
          const spec = SYMBOLS[layer.symbol];
          return (
            <g key={`${layer.symbol}-${layer.dim ? "apagado" : "encendido"}`} opacity={layer.dim ? 0.3 : 1} pointerEvents="none" data-symbol={layer.symbol}>
              <path d={layer.outline} fill="var(--card)" />
              <path d={layer.shape} fill={spec.fill} />
              {layer.stroke ? <path d={layer.stroke} fill="none" stroke={spec.ink} strokeWidth={GLYPH_STROKE * dot} strokeLinecap="round" strokeLinejoin="round" /> : null}
              {layer.fill ? <path d={layer.fill} fill={spec.ink} /> : null}
            </g>
          );
        })}
        {shownPoints.map((point) => (
          <g key={point.id}>
            {/* Lo corregido a mano lleva un aro discontinuo. */}
            {point.edited ? (
              <circle cx={point.x} cy={point.y} r={dot * 1.75} fill="none" stroke="var(--primary)" strokeWidth={1.6} strokeDasharray="3 2" vectorEffect="non-scaling-stroke" pointerEvents="none" data-edited={point.edited} />
            ) : null}
            {/* Zona invisible para acertar con el dedo. */}
            <circle cx={point.x} cy={point.y} r={Math.max(dot * 1.3, 11 * pixel)} fill="transparent" className="cursor-pointer" data-point={point.id} data-owner={point.circuitId ?? undefined}>
              <title>{[POINT_KIND_NAMES[point.kind], point.roomName, point.circuitId].filter(Boolean).join(" · ")}</title>
            </circle>
          </g>
        ))}
        {chosenPoint ? <SelectionRing x={chosenPoint.x} y={chosenPoint.y} r={dot * 1.35 + 4 * pixel} /> : null}
      </svg>
      {/* Escala: cuánto mide en la realidad lo que se está viendo (la recoloca el movimiento). */}
      <div data-label-block className="pointer-events-none absolute bottom-3 left-3 z-[1] flex items-end gap-2 rounded-control bg-card/85 px-2 py-1 shadow-card" style={{ display: size ? undefined : "none" }}>
        <div ref={barRef} className="h-1.5 border-x-2 border-b-2 border-foreground" />
        <span ref={barTextRef} className="font-mono text-xs leading-none font-medium text-foreground" />
      </div>
    </div>
  );
}
