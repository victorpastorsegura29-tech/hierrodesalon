"use client";

// Vista en planta: muros, estancias, puntos y el recorrido de cada circuito.
// Se acerca con la rueda o con dos dedos, se mueve arrastrando y se puede
// elegir un circuito o un punto, igual que en el modelo 3D. Aquí no se calcula
// ningún metro: se dibuja lo que ha salido de la medición (/lib/planos).

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { PlanAnalysis } from "@/lib/planos/analizar";
import { POINT_KIND_NAMES } from "@/lib/planos/clasificar";
import { formatNumber } from "@/lib/formato";
import { circuitColor, pointColor } from "./colores";
import { watchWheelGestures } from "./gesto-rueda";
import type { ModelSelection, ViewerApi } from "./visor-tipos";

interface PlanView2DProps {
  analysis: PlanAnalysis;
  /** Circuitos que no se dibujan. */
  hidden: ReadonlySet<string>;
  /** Circuito o punto elegido. */
  selection: ModelSelection | null;
  onSelect: (selection: ModelSelection | null) => void;
  /** Circuito que se resalta desde la leyenda, sin elegirlo. */
  highlight: string | null;
  /** Aquí deja la vista sus órdenes (acercar, recolocar, ver de cerca). */
  apiRef: RefObject<ViewerApi | null>;
}

/** Encuadre: centro en metros del dibujo y aumento (1 = la planta entera). */
interface Frame {
  cx: number;
  cy: number;
  zoom: number;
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
/** Un toque es un clic si no se mueve más de esto ni dura más de esto. */
const TAP_MOVE_PX = 7;
const TAP_TIME_MS = 450;
const DOUBLE_TAP_MS = 320;
/** Lo que acerca un doble clic. */
const DOUBLE_TAP_ZOOM = 2.2;
/** Ancho de la zona que se enseña al ver de cerca un punto, en metros. */
const CLOSE_UP_SPAN_M = 3.2;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/** Número con cuatro decimales como mucho, para que los trazados no pesen. */
const short = (value: number): string => String(Math.round(value * 1e4) / 1e4);

/** Píxeles por metro con los que la planta entera cabe en la vista. */
function fitScale(extent: Extent, size: Size): number {
  return Math.min(size.width / extent.width, size.height / extent.height);
}

function maxZoom(extent: Extent, size: Size): number {
  return Math.max(4, MAX_SCALE_PX_M / fitScale(extent, size));
}

/** Deja el encuadre dentro de lo permitido: ni más lejos que la planta entera ni fuera de ella. */
function clampFrame(frame: Frame, extent: Extent, size: Size): Frame {
  const zoom = clamp(frame.zoom, 1, maxZoom(extent, size));
  const scale = fitScale(extent, size) * zoom;
  const halfWidth = size.width / scale / 2;
  const halfHeight = size.height / scale / 2;
  return {
    cx: halfWidth * 2 >= extent.width ? extent.width / 2 : clamp(frame.cx, halfWidth, extent.width - halfWidth),
    cy: halfHeight * 2 >= extent.height ? extent.height / 2 : clamp(frame.cy, halfHeight, extent.height - halfHeight),
    zoom,
  };
}

/** Texto corto de una longitud: metros o centímetros. */
function lengthLabel(meters: number): string {
  return meters >= 1 ? `${formatNumber(meters, 0)} m` : `${formatNumber(meters * 100, 0)} cm`;
}

/** Vista en planta: muros, estancias, puntos y el recorrido de cada circuito. */
export function PlanView2D({ analysis, hidden, selection, onSelect, highlight, apiRef }: PlanView2DProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  // `null` = la planta entera.
  const [frame, setFrame] = useState<Frame | null>(null);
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
    return {
      walls: path(analysis.geometry.walls),
      openings: path([...analysis.geometry.openings, ...analysis.geometry.doorLeaves]),
      circuits: analysis.circuits.map((circuit) => {
        let left = Infinity;
        let right = -Infinity;
        let top = Infinity;
        let bottom = -Infinity;
        for (const segment of circuit.segments) {
          left = Math.min(left, x(segment.a.x), x(segment.b.x));
          right = Math.max(right, x(segment.a.x), x(segment.b.x));
          top = Math.min(top, y(segment.a.y), y(segment.b.y));
          bottom = Math.max(bottom, y(segment.a.y), y(segment.b.y));
        }
        return { id: circuit.id, name: circuit.name, color: circuitColor(circuit.code), d: path(circuit.segments), box: { left, right, top, bottom } };
      }),
      points: analysis.points.map((point) => ({ ...point, x: x(point.position.x), y: y(point.position.y) })),
    };
  }, [analysis, extent]);

  const current: Frame | null = extent ? (frame && size ? clampFrame(frame, extent, size) : { cx: extent.width / 2, cy: extent.height / 2, zoom: 1 }) : null;

  // Lo último de todo, para que los gestos no tengan que volver a engancharse.
  const latest = useRef({ frame: current, size, extent, analysis, selection, onSelect });
  useEffect(() => {
    latest.current = { frame: current, size, extent, analysis, selection, onSelect };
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
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frameRequest = 0;
    let animation = 0;
    let pending: Frame | null = null;

    const observer = new ResizeObserver(() => {
      if (root.clientWidth > 0 && root.clientHeight > 0) setSize({ width: root.clientWidth, height: root.clientHeight });
    });
    observer.observe(root);

    /** Lo que hace falta para mover el encuadre, o `null` si la vista aún no tiene tamaño. */
    const context = () => {
      const { frame: now, size: box, extent: area } = latest.current;
      return now && box && area ? { now, box, area, fit: fitScale(area, box) } : null;
    };
    /** Pide pintar un encuadre: como mucho uno por fotograma. */
    const commit = (next: Frame) => {
      const state = context();
      if (!state) return;
      pending = clampFrame(next, state.area, state.box);
      latest.current.frame = pending;
      if (!frameRequest) {
        frameRequest = requestAnimationFrame(() => {
          frameRequest = 0;
          if (pending) setFrame(pending);
          pending = null;
        });
      }
    };
    /** Encuadre que resulta de acercar sin que se mueva el punto que hay bajo el cursor. */
    const zoomAt = (clientX: number, clientY: number, factor: number, from: Frame): Frame => {
      const state = context();
      if (!state) return from;
      const zoom = clamp(from.zoom * factor, 1, maxZoom(state.area, state.box));
      const bounds = root.getBoundingClientRect();
      const px = clientX - bounds.left - bounds.width / 2;
      const py = clientY - bounds.top - bounds.height / 2;
      const before = state.fit * from.zoom;
      const after = state.fit * zoom;
      return { cx: from.cx + px / before - px / after, cy: from.cy + py / before - py / after, zoom };
    };
    const stopAnimation = () => {
      if (animation) cancelAnimationFrame(animation);
      animation = 0;
    };
    /** Lleva el encuadre a otro con un movimiento suave. */
    const animateTo = (target: Frame, duration: number) => {
      stopAnimation();
      const state = context();
      if (!state) return;
      const from = state.now;
      const goal = clampFrame(target, state.area, state.box);
      if (reducedMotion || duration <= 0) {
        commit(goal);
        return;
      }
      const start = performance.now();
      const step = (time: number) => {
        const t = Math.min(1, (time - start) / duration);
        const k = easeInOut(t);
        // El aumento cambia en proporción y el centro lo sigue: así el movimiento se ve uniforme.
        const zoom = from.zoom * Math.pow(goal.zoom / from.zoom, k);
        const share = Math.abs(goal.zoom - from.zoom) < 1e-6 ? k : (1 / from.zoom - 1 / zoom) / (1 / from.zoom - 1 / goal.zoom);
        commit({ cx: from.cx + (goal.cx - from.cx) * share, cy: from.cy + (goal.cy - from.cy) * share, zoom });
        animation = t < 1 ? requestAnimationFrame(step) : 0;
      };
      animation = requestAnimationFrame(step);
    };
    const centerOf = (): { x: number; y: number } => {
      const bounds = root.getBoundingClientRect();
      return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
    };

    // ----- Órdenes de la página -----
    apiRef.current = {
      zoomBy: (factor) => {
        const state = context();
        if (!state) return;
        const center = centerOf();
        animateTo(zoomAt(center.x, center.y, factor, state.now), 220);
      },
      reset: () => {
        const state = context();
        if (state) animateTo({ cx: state.area.width / 2, cy: state.area.height / 2, zoom: 1 }, 380);
      },
      closeUp: (target) => {
        const state = context();
        if (!state) return;
        const { area, box, fit } = state;
        const toX = (value: number): number => value - area.minX + PAD_M;
        const toY = (value: number): number => area.maxY - value + PAD_M;
        /** Encuadre que enseña una zona del dibujo con algo de aire alrededor. */
        const around = (left: number, right: number, top: number, bottom: number): Frame => {
          const width = Math.max(right - left, 0.5) + 1.2;
          const height = Math.max(bottom - top, 0.5) + 1.2;
          return { cx: (left + right) / 2, cy: (top + bottom) / 2, zoom: Math.min(box.width / width, box.height / height) / fit };
        };
        if (target.kind === "point") {
          const point = latest.current.analysis.points.find((item) => item.id === target.id);
          if (!point) return;
          const half = CLOSE_UP_SPAN_M / 2 - 0.6;
          animateTo(around(toX(point.position.x) - half, toX(point.position.x) + half, toY(point.position.y) - half, toY(point.position.y) + half), 520);
          return;
        }
        const circuit = latest.current.analysis.circuits.find((item) => item.id === target.id);
        if (!circuit || circuit.segments.length === 0) return;
        if (target.at) {
          const half = CLOSE_UP_SPAN_M / 2 - 0.6;
          animateTo(around(toX(target.at.x) - half, toX(target.at.x) + half, toY(target.at.y) - half, toY(target.at.y) + half), 520);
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
        animateTo(around(left, right, top, bottom), 520);
      },
    };

    // ----- Ratón, dedos y teclado -----
    const pointers = new Map<number, { x: number; y: number }>();
    let drag: { id: number; x: number; y: number; from: Frame; moved: boolean; time: number } | null = null;
    let pinch: { gap: number; x: number; y: number; from: Frame } | null = null;
    let lastTap: { x: number; y: number; time: number } | null = null;
    const wheelGestures = watchWheelGestures(root);

    const onWheel = (event: WheelEvent) => {
      const state = context();
      // Si el giro de rueda empezó bajando por la página, sigue siendo de la página.
      if (!state || wheelGestures.belongsToPage()) return;
      // Con la planta entera a la vista, alejar más es seguir bajando por la página.
      if (event.deltaY > 0 && state.now.zoom <= 1.0001) {
        wheelGestures.handToPage();
        return;
      }
      event.preventDefault();
      stopAnimation();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      commit(zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * unit * (event.ctrlKey ? 0.01 : 0.0016)), state.now));
    };

    const onPointerDown = (event: PointerEvent) => {
      const state = context();
      if (!state || (event.pointerType === "mouse" && event.button !== 0)) return;
      stopAnimation();
      root.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 1) {
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY, from: state.now, moved: false, time: performance.now() };
      } else if (pointers.size === 2) {
        const [first, second] = [...pointers.values()];
        drag = null;
        pinch = { gap: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)), x: (first.x + second.x) / 2, y: (first.y + second.y) / 2, from: state.now };
      }
    };
    const targetOf = (element: Element | null): { circuit: string | null; point: number | null } => {
      const marked = element?.closest<SVGElement>("[data-circuit], [data-point]");
      const point = marked?.dataset.point;
      return { circuit: marked?.dataset.circuit ?? marked?.dataset.owner ?? null, point: point === undefined ? null : Number(point) };
    };
    const onPointerMove = (event: PointerEvent) => {
      const state = context();
      if (!state) return;
      if (!pointers.has(event.pointerId)) {
        // Solo el ratón pasa por encima sin pulsar.
        if (event.pointerType === "mouse") setHover(targetOf(event.target as Element).circuit);
        return;
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch && pointers.size === 2) {
        // Dos dedos: su separación acerca y su punto medio arrastra.
        const [first, second] = [...pointers.values()];
        const middle = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
        const zoomed = zoomAt(pinch.x, pinch.y, Math.hypot(first.x - second.x, first.y - second.y) / pinch.gap, pinch.from);
        const scale = state.fit * zoomed.zoom;
        commit({ ...zoomed, cx: zoomed.cx - (middle.x - pinch.x) / scale, cy: zoomed.cy - (middle.y - pinch.y) / scale });
      } else if (drag && drag.id === event.pointerId) {
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) > TAP_MOVE_PX) {
          drag.moved = true;
          root.dataset.dragging = "true";
        }
        if (drag.moved) {
          const scale = state.fit * drag.from.zoom;
          commit({ ...drag.from, cx: drag.from.cx - dx / scale, cy: drag.from.cy - dy / scale });
        }
      }
    };
    const onTap = (clientX: number, clientY: number) => {
      const state = context();
      if (!state) return;
      const time = performance.now();
      const double = lastTap !== null && time - lastTap.time < DOUBLE_TAP_MS && Math.hypot(lastTap.x - clientX, lastTap.y - clientY) < 28;
      lastTap = double ? null : { x: clientX, y: clientY, time };
      if (double) {
        // Doble clic: acercarse a ese sitio.
        animateTo(zoomAt(clientX, clientY, DOUBLE_TAP_ZOOM, state.now), 280);
        return;
      }
      const target = targetOf(document.elementFromPoint(clientX, clientY));
      if (target.point !== null) latest.current.onSelect({ kind: "point", id: target.point });
      else if (target.circuit !== null) {
        // Sitio del plano que se ha tocado, para que «Ver de cerca» vaya ahí.
        const bounds = root.getBoundingClientRect();
        const scale = state.fit * state.now.zoom;
        const x = state.now.cx + (clientX - bounds.left - bounds.width / 2) / scale + state.area.minX - PAD_M;
        const y = state.area.maxY + PAD_M - (state.now.cy + (clientY - bounds.top - bounds.height / 2) / scale);
        const { options } = latest.current.analysis;
        latest.current.onSelect({ kind: "circuit", id: target.circuit, at: { x, y, h: options.routeLevel === "ceiling" ? options.ceilingHeightM : 0 } });
      } else if (latest.current.selection) latest.current.onSelect(null);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!pointers.delete(event.pointerId)) return;
      if (pointers.size < 2) pinch = null;
      const state = context();
      if (pointers.size === 1 && state) {
        // Queda un dedo: sigue arrastrando desde donde está.
        const [[id, rest]] = [...pointers.entries()];
        drag = { id, x: rest.x, y: rest.y, from: state.now, moved: true, time: 0 };
        return;
      }
      const started = drag;
      drag = null;
      delete root.dataset.dragging;
      if (!started || started.id !== event.pointerId || event.type === "pointercancel") return;
      if (started.moved || performance.now() - started.time > TAP_TIME_MS) return;
      onTap(event.clientX, event.clientY);
    };
    const onPointerLeave = () => setHover(null);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const state = context();
      if (!state) return;
      const { key } = event;
      const center = centerOf();
      const stride = 70 / (state.fit * state.now.zoom);
      if (key === "+" || key === "=") animateTo(zoomAt(center.x, center.y, 1.5, state.now), 200);
      else if (key === "-") animateTo(zoomAt(center.x, center.y, 1 / 1.5, state.now), 200);
      else if (key === "0" || key === "Home") animateTo({ cx: state.area.width / 2, cy: state.area.height / 2, zoom: 1 }, 300);
      else if (key === "ArrowLeft") commit({ ...state.now, cx: state.now.cx - stride });
      else if (key === "ArrowRight") commit({ ...state.now, cx: state.now.cx + stride });
      else if (key === "ArrowUp") commit({ ...state.now, cy: state.now.cy - stride });
      else if (key === "ArrowDown") commit({ ...state.now, cy: state.now.cy + stride });
      else if (key === "Escape" && latest.current.selection) {
        // La tecla ya ha servido: que no cierre además la pantalla completa.
        event.stopPropagation();
        latest.current.onSelect(null);
        return;
      } else return;
      event.preventDefault();
    };

    root.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("pointerdown", onPointerDown);
    root.addEventListener("pointermove", onPointerMove);
    root.addEventListener("pointerup", onPointerUp);
    root.addEventListener("pointercancel", onPointerUp);
    root.addEventListener("pointerleave", onPointerLeave);
    root.addEventListener("keydown", onKeyDown);

    return () => {
      observer.disconnect();
      stopAnimation();
      if (frameRequest) cancelAnimationFrame(frameRequest);
      apiRef.current = null;
      root.removeEventListener("wheel", onWheel);
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerup", onPointerUp);
      root.removeEventListener("pointercancel", onPointerUp);
      root.removeEventListener("pointerleave", onPointerLeave);
      root.removeEventListener("keydown", onKeyDown);
      wheelGestures.dispose();
    };
  }, [apiRef, hasPlan]);

  if (!extent || !drawing || !current) return null;

  // Píxeles por metro en este momento (antes de saber el tamaño de la vista, una escala de referencia).
  const scale = size ? fitScale(extent, size) * current.zoom : null;
  const halfWidth = size && scale ? size.width / scale / 2 : extent.width / 2;
  const halfHeight = size && scale ? size.height / scale / 2 : extent.height / 2;
  const viewBox = size ? `${short(current.cx - halfWidth)} ${short(current.cy - halfHeight)} ${short(halfWidth * 2)} ${short(halfHeight * 2)}` : `0 0 ${short(extent.width)} ${short(extent.height)}`;
  /** Metros del dibujo que ocupa un píxel. */
  const pixel = scale ? 1 / scale : 0.015;

  // Tamaños que no crecen sin fin al acercar: los puntos y las letras se quedan en unos píxeles.
  const dot = clamp(0.09, 3 * pixel, 6.5 * pixel);
  const text = Math.min(12.5 * pixel, 0.3);

  const chosenCircuit = selection?.kind === "circuit" ? selection.id : selection?.kind === "point" ? (analysis.points.find((point) => point.id === selection.id)?.circuitId ?? null) : null;
  const soft = hover ?? highlight;
  const chosenPoint = selection?.kind === "point" ? drawing.points.find((point) => point.id === selection.id) : undefined;

  // Sitio del rótulo de cada estancia: su centro, o un poco más abajo o más
  // arriba si ahí taparía un punto de luz o un mecanismo.
  const { grid, roomIds } = analysis.floor;
  const roomAt = (px: number, py: number): number => {
    const ix = Math.floor((px - grid.originX) / grid.cell);
    const iy = Math.floor((py - grid.originY) / grid.cell);
    return ix >= 0 && iy >= 0 && ix < grid.nx && iy < grid.ny ? roomIds[iy * grid.nx + ix] : 0;
  };
  const labelSpot = (room: PlanAnalysis["rooms"][number]) => {
    const labelHalfWidth = Math.max(room.name.length, 8) * text * 0.3 + dot;
    const labelHalfHeight = text * 1.4 + dot;
    for (const shift of [0, -1, 1, -2, 2, -3, 3]) {
      const spot = { x: room.center.x, y: room.center.y + shift * labelHalfHeight * 1.2 };
      if (roomAt(spot.x, spot.y) !== room.id) continue;
      const covers = analysis.points.some((point) => Math.abs(point.position.x - spot.x) < labelHalfWidth && Math.abs(point.position.y - spot.y) < labelHalfHeight);
      if (!covers) return spot;
    }
    return room.center;
  };
  const x = (value: number): number => value - extent.minX + PAD_M;
  const y = (value: number): number => extent.maxY - value + PAD_M;

  // Escala: la mayor medida «redonda» que cabe en unos 120 px.
  const limit = pixel * 120;
  const power = Math.pow(10, Math.floor(Math.log10(limit)));
  const nice = [5, 2, 1].map((digit) => digit * power).find((value) => value <= limit) ?? power;

  return (
    <div
      ref={rootRef}
      className="group/plano relative h-full w-full cursor-grab touch-none overflow-hidden outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[dragging=true]:cursor-grabbing"
      tabIndex={0}
      role="group"
      aria-label="Vista en planta. Rueda o dos dedos para acercar, arrastrar para mover y más o menos en el teclado."
      data-zoom={current.zoom.toFixed(2)}
      data-selected={selection ? (selection.kind === "circuit" ? selection.id : `punto-${selection.id}`) : ""}
    >
      <svg viewBox={viewBox} role="img" aria-label="Plano en planta con el recorrido de los circuitos" className="block h-full w-full" preserveAspectRatio="xMidYMid meet">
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
        {drawing.points.map((point) => {
          if (point.circuitId && hidden.has(point.circuitId)) return null;
          const dimmed = chosenCircuit !== null && point.kind !== "panel" && point.circuitId !== chosenCircuit;
          return (
            <g key={point.id} opacity={dimmed ? 0.3 : 1}>
              {point.kind === "panel" ? (
                <rect x={point.x - dot * 1.55} y={point.y - dot * 1.55} width={dot * 3.1} height={dot * 3.1} rx={dot * 0.45} fill={pointColor(point.kind)} stroke="var(--card)" strokeWidth={dot * 0.33} />
              ) : (
                <circle cx={point.x} cy={point.y} r={dot} fill={pointColor(point.kind)} stroke="var(--card)" strokeWidth={dot * 0.28} />
              )}
              <circle cx={point.x} cy={point.y} r={Math.max(dot * 1.6, 11 * pixel)} fill="transparent" className="cursor-pointer" data-point={point.id} data-owner={point.circuitId ?? undefined}>
                <title>{[POINT_KIND_NAMES[point.kind], point.roomName, point.circuitId].filter(Boolean).join(" · ")}</title>
              </circle>
            </g>
          );
        })}
        {chosenPoint ? <circle cx={chosenPoint.x} cy={chosenPoint.y} r={dot + 5 * pixel} fill="none" stroke="var(--primary)" strokeWidth={2.5} vectorEffect="non-scaling-stroke" pointerEvents="none" /> : null}
        {/* Un borde del color del fondo alrededor de las letras, para que se lean encima de las líneas. */}
        <g fill="var(--foreground)" fontSize={text} textAnchor="middle" fontWeight={600} stroke="var(--card)" strokeWidth={text * 0.22} strokeLinejoin="round" paintOrder="stroke" pointerEvents="none">
          {analysis.rooms.map((room) => {
            const spot = labelSpot(room);
            return (
              <text key={room.id} x={x(spot.x)} y={y(spot.y) - text * 0.15}>
                {room.name}
                <tspan x={x(spot.x)} dy={text * 1.25} fontWeight={400} fill="var(--muted-foreground)">
                  {formatNumber(room.areaM2, 2)} m²
                </tspan>
              </text>
            );
          })}
        </g>
      </svg>
      {/* Escala: cuánto mide en la realidad lo que se está viendo. */}
      {scale ? (
        <div className="pointer-events-none absolute bottom-3 left-3 flex items-end gap-2 rounded-control bg-card/85 px-2 py-1 shadow-card">
          <div className="h-1.5 border-x-2 border-b-2 border-foreground" style={{ width: Math.round(nice * scale) }} />
          <span className="font-mono text-xs leading-none font-medium text-foreground">{lengthLabel(nice)}</span>
        </div>
      ) : null}
    </div>
  );
}
