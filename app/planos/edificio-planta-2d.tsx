"use client";

// Vista en planta del edificio: las plantas elegidas una junto a otra, con el
// suelo de cada vivienda, local u oficina de su color y uno de los dos
// modelos: los circuitos con las derivaciones individuales, o la red de
// telecomunicaciones. Se acerca con la rueda o con dos dedos, se mueve
// arrastrando y, como en el 3D, tocar una unidad la elige. Aquí no se calcula
// ningún metro: se dibuja lo que ha salido de la medición (/lib/planos).

import { memo, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { formatNumber } from "@/lib/formato";
import type { Segment } from "@/lib/planos/aplanar";
import type { PointKind } from "@/lib/planos/clasificar";
import type { BuildingAnalysis, BuildingFloor } from "@/lib/planos/edificio";
import { cellIndexAt } from "@/lib/planos/escena";
import { cableOfService, type TelecomCable } from "@/lib/planos/teleco";
import { UNIT_TYPE_NAMES, type UnitType } from "@/lib/planos/unidades";
import { circuitColor, LINK_COLORS, pointColor, TELECOM_COLORS, UNIT_TYPE_COLORS } from "./colores";
import type { BuildingModelKind, BuildingViewerApi } from "./edificio-visor-3d";
import { watchWheelGestures } from "./gesto-rueda";

interface BuildingPlan2DProps {
  building: BuildingAnalysis;
  /** Plantas que se enseñan (claves), en cualquier combinación. */
  floorKeys: ReadonlyArray<string>;
  model: BuildingModelKind;
  /** Unidad resaltada (clave), o `null`. */
  selectedUnit: string | null;
  onSelectUnit: (key: string | null) => void;
  apiRef: RefObject<BuildingViewerApi | null>;
  /** Píxeles que tapa por la izquierda la ficha de la unidad elegida (0 si no tapa nada). */
  coverLeft?: number;
}

// Criterios de la vista (no son datos de la medición).
/** Aire alrededor de cada planta, en metros. */
const PAD_M = 0.6;
/** Separación entre plantas, en metros. */
const GAP_M = 1.4;
/** Píxeles de la imagen del suelo de cada planta en su lado más largo. */
const TINT_PX = 512;
/** Cuánto color lleva el suelo de cada unidad: normal, la elegida y las demás cuando hay una elegida. */
const TINT_ALPHA = { normal: 0.34, chosen: 0.72, others: 0.1 };
const MAX_SCALE_PX_M = 500;
const TAP_MOVE_PX = 7;
const TAP_TIME_MS = 450;
const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_ZOOM = 2.2;
/** Parte de la unidad elegida que tiene que verse para no mover la hoja. */
const REVEAL_VISIBLE_SHARE = 0.85;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const easeInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const short = (value: number): string => String(Math.round(value * 1e4) / 1e4);

interface Frame {
  cx: number;
  cy: number;
  zoom: number;
}

interface Size {
  width: number;
  height: number;
}

/** Sitio de cada planta en la hoja. */
interface Placed {
  floor: BuildingFloor;
  /** Recuadro de su dibujo, en coordenadas de la planta. */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** Esquina superior izquierda de su casilla en la hoja, en metros. */
  left: number;
  top: number;
  /** Alto que se deja encima para el título. */
  titleM: number;
}

interface Sheet {
  placed: Placed[];
  width: number;
  height: number;
  /** Ancho y alto de cada casilla. */
  cellWidth: number;
  cellHeight: number;
}

/** Coloca las plantas en filas y columnas de modo que se vean lo más grandes posible en una vista de esa proporción (ancho / alto). */
function layoutSheet(floors: BuildingFloor[], aspect: number | null): Sheet | null {
  const boxes = floors.map((floor) => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const segment of floor.analysis.geometry.walls) {
      minX = Math.min(minX, segment.a.x, segment.b.x);
      maxX = Math.max(maxX, segment.a.x, segment.b.x);
      minY = Math.min(minY, segment.a.y, segment.b.y);
      maxY = Math.max(maxY, segment.a.y, segment.b.y);
    }
    return Number.isFinite(minX) ? { floor, minX, minY, maxX, maxY } : null;
  });
  const usable = boxes.filter((box): box is NonNullable<typeof box> => box !== null);
  if (usable.length === 0) return null;
  const drawWidth = Math.max(...usable.map((box) => box.maxX - box.minX));
  const drawHeight = Math.max(...usable.map((box) => box.maxY - box.minY));
  const titleM = Math.max(0.9, Math.max(drawWidth, drawHeight) * 0.07);
  const cellWidth = drawWidth + 2 * PAD_M;
  const cellHeight = drawHeight + 2 * PAD_M + titleM;
  const ratio = aspect ?? 1.6;
  let best = { columns: 1, fit: -Infinity };
  for (let columns = 1; columns <= usable.length; columns++) {
    const rows = Math.ceil(usable.length / columns);
    const width = columns * cellWidth + (columns - 1) * GAP_M;
    const height = rows * cellHeight + (rows - 1) * GAP_M;
    const fit = Math.min(ratio / width, 1 / height);
    if (fit > best.fit + 1e-12) best = { columns, fit };
  }
  const columns = best.columns;
  const rows = Math.ceil(usable.length / columns);
  const placed = usable.map((box, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return { ...box, left: column * (cellWidth + GAP_M), top: row * (cellHeight + GAP_M), titleM };
  });
  return { placed, width: columns * cellWidth + (columns - 1) * GAP_M, height: rows * cellHeight + (rows - 1) * GAP_M, cellWidth, cellHeight };
}

function fitScale(sheet: Sheet, size: Size): number {
  return Math.min(size.width / sheet.width, size.height / sheet.height);
}

/**
 * Deja el encuadre dentro de lo razonable: la hoja centrada si cabe y, si no,
 * sin dejar hueco a los lados. Con la ficha de una unidad abierta a la
 * izquierda (`coverLeft`, en píxeles) también se puede correr la hoja hasta
 * dejarla a su lado, para que no quede nada debajo de la ficha.
 */
function clampFrame(frame: Frame, sheet: Sheet, size: Size, coverLeft = 0): Frame {
  const zoom = clamp(frame.zoom, 1, Math.max(4, MAX_SCALE_PX_M / fitScale(sheet, size)));
  const scale = fitScale(sheet, size) * zoom;
  const halfWidth = size.width / scale / 2;
  const halfHeight = size.height / scale / 2;
  const cover = clamp(coverLeft, 0, size.width / 2) / scale;
  let cx: number;
  if (sheet.width <= halfWidth * 2 - cover) cx = clamp(frame.cx, sheet.width / 2 - cover / 2, sheet.width / 2);
  else if (sheet.width <= halfWidth * 2) cx = clamp(frame.cx, halfWidth - cover, sheet.width / 2);
  else cx = clamp(frame.cx, halfWidth - cover, sheet.width - halfWidth);
  return {
    cx,
    cy: halfHeight * 2 >= sheet.height ? sheet.height / 2 : clamp(frame.cy, halfHeight, sheet.height - halfHeight),
    zoom,
  };
}

/** Recuadro de una unidad en la hoja (todas sus partes en las plantas que se ven), o `null`. */
function unitBoxOnSheet(sheet: Sheet, building: BuildingAnalysis, unitKey: string): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const unit = building.units.find((item) => item.key === unitKey);
  if (!unit) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const placed of sheet.placed) {
    const { x, y } = toSheet(placed);
    for (const part of unit.parts) {
      if (part.floorKey !== placed.floor.key) continue;
      for (const id of part.rooms) {
        const room = placed.floor.analysis.floor.rooms[id - 1];
        if (!room) continue;
        minX = Math.min(minX, x(room.min.x));
        maxX = Math.max(maxX, x(room.max.x));
        minY = Math.min(minY, y(room.max.y));
        maxY = Math.max(maxY, y(room.min.y));
      }
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

/** Paso de coordenadas de la planta a la hoja. */
function toSheet(placed: Placed) {
  return {
    x: (value: number) => placed.left + PAD_M + (value - placed.minX),
    y: (value: number) => placed.top + placed.titleM + PAD_M + (placed.maxY - value),
  };
}

/** Componentes de un color «#rrggbb». */
function rgbOf(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** Imagen del suelo de una planta con cada unidad de su color (transparente fuera de las estancias). */
function tintImage(floor: BuildingFloor, typeOf: ReadonlyMap<string, UnitType>, selected: string | null): string | null {
  const { grid, roomIds } = floor.analysis.floor;
  const step = Math.max(1, Math.ceil(Math.max(grid.nx, grid.ny) / TINT_PX));
  const width = Math.ceil(grid.nx / step);
  const height = Math.ceil(grid.ny / step);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  const image = context.createImageData(width, height);
  const colors = new Map((Object.keys(UNIT_TYPE_COLORS) as UnitType[]).map((type) => [type, rgbOf(UNIT_TYPE_COLORS[type])]));
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const room = roomIds[Math.min(grid.ny - 1, py * step) * grid.nx + Math.min(grid.nx - 1, px * step)];
      if (room <= 0) continue;
      const unit = floor.roomUnits[room];
      const [r, g, b] = colors.get(typeOf.get(unit) ?? "common")!;
      const alpha = selected === null ? TINT_ALPHA.normal : unit === selected ? TINT_ALPHA.chosen : TINT_ALPHA.others;
      const offset = ((height - 1 - py) * width + px) * 4;
      image.data[offset] = r;
      image.data[offset + 1] = g;
      image.data[offset + 2] = b;
      image.data[offset + 3] = Math.round(alpha * 255);
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

/** Trazado de unos tramos de la planta, ya en la hoja. */
function pathOf(segments: ReadonlyArray<Segment>, placed: Placed): string {
  const { x, y } = toSheet(placed);
  return segments.map((segment) => `M${short(x(segment.a.x))} ${short(y(segment.a.y))}L${short(x(segment.b.x))} ${short(y(segment.b.y))}`).join("");
}

/** Puntos como trazos de longitud cero: con la punta redonda se ven como un círculo del mismo tamaño a cualquier aumento. */
function dotsOf(points: ReadonlyArray<{ x: number; y: number }>, placed: Placed): string {
  const { x, y } = toSheet(placed);
  return points.map((point) => `M${short(x(point.x))} ${short(y(point.y))}h0`).join("");
}

interface Stroke {
  key: string;
  d: string;
  color: string;
  widthPx: number;
  /** Unidad a la que pertenece (para atenuar las demás al elegir una), o `null` si es de todo el edificio. */
  unitKey: string | null;
  square?: boolean;
}

/** Lo que se dibuja de cada planta con su modelo. No cambia al mover la vista. */
function floorStrokes(building: BuildingAnalysis, placed: Placed, model: BuildingModelKind): Stroke[] {
  const floor = placed.floor;
  const strokes: Stroke[] = [];
  if (model === "electric") {
    const unitOfCircuit = new Map(building.circuits.map((circuit) => [circuit.id, circuit.unitKey]));
    for (const circuit of floor.analysis.circuits) {
      strokes.push({ key: `c-${circuit.id}`, d: pathOf(circuit.segments, placed), color: circuitColor(circuit.code), widthPx: 2.2, unitKey: unitOfCircuit.get(circuit.id) ?? null });
    }
    const individual = building.links.lines.flatMap((line) => line.parts.filter((part) => part.floorKey === floor.key).flatMap((part) => part.segments));
    if (individual.length > 0) strokes.push({ key: "di", d: pathOf(individual, placed), color: LINK_COLORS.individual, widthPx: 3, unitKey: null });
    const general = building.links.general?.parts.filter((part) => part.floorKey === floor.key).flatMap((part) => part.segments) ?? [];
    if (general.length > 0) strokes.push({ key: "lga", d: pathOf(general, placed), color: LINK_COLORS.general, widthPx: 4.2, unitKey: null });
    // Puntos eléctricos, por color.
    const byColor = new Map<string, Array<{ x: number; y: number }>>();
    for (const point of floor.analysis.points) {
      if (point.kind === "telecom" || point.kind === "ignored" || point.kind === "panel") continue;
      const color = pointColor(point.kind as PointKind);
      byColor.set(color, [...(byColor.get(color) ?? []), point.position]);
    }
    for (const [color, points] of byColor) strokes.push({ key: `p-${color}`, d: dotsOf(points, placed), color, widthPx: 5.5, unitKey: null });
    const panels = floor.analysis.points.filter((point) => point.kind === "panel").map((point) => point.position);
    if (panels.length > 0) strokes.push({ key: "panels", d: dotsOf(panels, placed), color: pointColor("panel"), widthPx: 9, unitKey: null, square: true });
    const boxes = [
      ...building.links.meters.filter((meters) => meters.floorKey === floor.key).map((meters) => meters.position),
      ...(building.links.cgp?.floorKey === floor.key ? [building.links.cgp.position] : []),
    ];
    if (boxes.length > 0) strokes.push({ key: "boxes", d: dotsOf(boxes, placed), color: LINK_COLORS.general, widthPx: 12, unitKey: null, square: true });
  } else {
    const byCable = new Map<TelecomCable | "other", Segment[]>();
    const outletsByCable = new Map<TelecomCable | "other", Array<{ x: number; y: number }>>();
    const secondary: Segment[] = [];
    const paus: Array<{ x: number; y: number }> = [];
    for (const unit of building.telecom.units) {
      const unitStrokes = new Map<TelecomCable | "other", Segment[]>();
      for (const outlet of unit.outlets) {
        if (outlet.floorKey !== floor.key) continue;
        const cable = outlet.services.map((service) => cableOfService(service)).find((value) => value !== null) ?? "other";
        unitStrokes.set(cable, [...(unitStrokes.get(cable) ?? []), ...outlet.segments]);
        outletsByCable.set(cable, [...(outletsByCable.get(cable) ?? []), outlet.position]);
      }
      for (const [cable, segments] of unitStrokes) {
        strokes.push({ key: `t-${unit.unitKey}-${cable}`, d: pathOf(segments, placed), color: TELECOM_COLORS[cable], widthPx: 1.8, unitKey: unit.unitKey });
        byCable.set(cable, [...(byCable.get(cable) ?? []), ...segments]);
      }
      if (unit.secondary?.floorKey === floor.key) secondary.push(...unit.secondary.segments);
      if (unit.pau?.floorKey === floor.key) paus.push(unit.pau.position);
    }
    if (secondary.length > 0) strokes.push({ key: "secondary", d: pathOf(secondary, placed), color: TELECOM_COLORS.secondary, widthPx: 3, unitKey: null });
    for (const [cable, points] of outletsByCable) strokes.push({ key: `o-${cable}`, d: dotsOf(points, placed), color: TELECOM_COLORS[cable], widthPx: 6, unitKey: null });
    if (paus.length > 0) strokes.push({ key: "paus", d: dotsOf(paus, placed), color: TELECOM_COLORS.pau, widthPx: 9, unitKey: null, square: true });
    const registers = building.telecom.secondaryRegisters.filter((register) => register.floorKey === floor.key).map((register) => register.position);
    if (registers.length > 0) strokes.push({ key: "registers", d: dotsOf(registers, placed), color: TELECOM_COLORS.secondary, widthPx: 10, unitKey: null, square: true });
    const riser = building.telecom.riser?.floors.filter((item) => item.floorKey === floor.key).map((item) => item.position) ?? [];
    if (riser.length > 0) strokes.push({ key: "riser", d: dotsOf(riser, placed), color: TELECOM_COLORS.principal, widthPx: 12, unitKey: null });
    const enclosures = building.telecom.enclosures.filter((enclosure) => enclosure.floorKey === floor.key).map((enclosure) => enclosure.position);
    if (enclosures.length > 0) strokes.push({ key: "enclosures", d: dotsOf(enclosures, placed), color: TELECOM_COLORS.principal, widthPx: 14, unitKey: null, square: true });
  }
  return strokes;
}

interface FloorsProps {
  building: BuildingAnalysis;
  sheet: Sheet;
  model: BuildingModelKind;
  selectedUnit: string | null;
  tints: ReadonlyMap<string, string | null>;
}

/** Las plantas dibujadas: no se vuelven a pintar al mover la vista, solo al cambiar lo que enseñan. */
const Floors = memo(function Floors({ building, sheet, model, selectedUnit, tints }: FloorsProps) {
  const drawn = useMemo(
    () =>
      sheet.placed.map((placed) => ({
        placed,
        walls: pathOf(placed.floor.analysis.geometry.walls, placed),
        openings: pathOf([...placed.floor.analysis.geometry.openings, ...placed.floor.analysis.geometry.doorLeaves], placed),
        strokes: floorStrokes(building, placed, model),
      })),
    [building, sheet, model],
  );
  return (
    <>
      {drawn.map(({ placed, walls, openings, strokes }) => {
        const { grid } = placed.floor.analysis.floor;
        const { x, y } = toSheet(placed);
        const tint = tints.get(placed.floor.key);
        return (
          <g key={placed.floor.key} data-floor={placed.floor.key}>
            <rect
              x={placed.left}
              y={placed.top + placed.titleM}
              width={sheet.cellWidth}
              height={sheet.cellHeight - placed.titleM}
              rx={0.25}
              fill="var(--card)"
              stroke="var(--border)"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
            {tint ? (
              <image href={tint} x={x(grid.originX)} y={y(grid.originY + grid.ny * grid.cell)} width={grid.nx * grid.cell} height={grid.ny * grid.cell} preserveAspectRatio="none" />
            ) : null}
            <path d={walls} fill="none" stroke="var(--foreground)" strokeWidth={1.5} strokeLinecap="round" opacity={0.85} vectorEffect="non-scaling-stroke" />
            <path d={openings} fill="none" stroke="var(--muted-foreground)" strokeWidth={1} opacity={0.65} vectorEffect="non-scaling-stroke" />
            {strokes.map((stroke) => (
              <path
                key={stroke.key}
                d={stroke.d}
                fill="none"
                stroke={stroke.color}
                strokeWidth={stroke.widthPx}
                strokeLinecap={stroke.square ? "square" : "round"}
                strokeLinejoin="round"
                opacity={selectedUnit && stroke.unitKey && stroke.unitKey !== selectedUnit ? 0.18 : 0.95}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
        );
      })}
    </>
  );
});

/** Estancia más grande de cada unidad en cada planta: donde va su rótulo. */
function unitSpots(building: BuildingAnalysis, sheet: Sheet) {
  const unitByKey = new Map(building.units.map((unit) => [unit.key, unit]));
  return sheet.placed.flatMap((placed) => {
    const { x, y } = toSheet(placed);
    return placed.floor.unitKeys.flatMap((unitKey) => {
      const unit = unitByKey.get(unitKey);
      if (!unit) return [];
      const rooms = unit.parts.filter((part) => part.floorKey === placed.floor.key).flatMap((part) => part.rooms);
      const biggest = rooms.map((id) => placed.floor.analysis.floor.rooms[id - 1]).sort((a, b) => b.areaM2 - a.areaM2)[0];
      if (!biggest) return [];
      return [{ key: `${placed.floor.key}-${unit.key}`, unitKey: unit.key, name: unit.name, x: x(biggest.center.x), y: y(biggest.center.y), widthM: biggest.max.x - biggest.min.x }];
    });
  });
}

export function BuildingPlan2D({ building, floorKeys, model, selectedUnit, onSelectUnit, apiRef, coverLeft = 0 }: BuildingPlan2DProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const revealRef = useRef<((unitKey: string) => void) | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);

  const keysText = floorKeys.join("|");
  const floors = useMemo(() => {
    const chosen = new Set(keysText.split("|"));
    return building.floors.filter((floor) => chosen.has(floor.key));
  }, [building, keysText]);
  // Filas y columnas: solo cambian si cambia mucho la forma de la vista (no en cada píxel).
  const aspect = size ? 2 ** (Math.round(Math.log2(size.width / size.height) * 4) / 4) : null;
  const sheet = useMemo(() => layoutSheet(floors, aspect), [floors, aspect]);
  const typeOf = useMemo(() => new Map(building.units.map((unit) => [unit.key, unit.type])), [building]);
  const tints = useMemo(() => {
    const map = new Map<string, string | null>();
    if (typeof document === "undefined") return map;
    for (const floor of floors) map.set(floor.key, tintImage(floor, typeOf, selectedUnit));
    return map;
  }, [floors, typeOf, selectedUnit]);
  const spots = useMemo(() => (sheet ? unitSpots(building, sheet) : []), [building, sheet]);

  // Otras plantas u otra forma de colocarlas: se enseñan enteras.
  const [shownFor, setShownFor] = useState(sheet);
  if (shownFor !== sheet) {
    setShownFor(sheet);
    setFrame(null);
  }

  const current: Frame | null = sheet ? (frame && size ? clampFrame(frame, sheet, size, coverLeft) : { cx: sheet.width / 2, cy: sheet.height / 2, zoom: 1 }) : null;
  const latest = useRef({ frame: current, size, sheet, building, selectedUnit, onSelectUnit, coverLeft });
  useEffect(() => {
    latest.current = { frame: current, size, sheet, building, selectedUnit, onSelectUnit, coverLeft };
  });
  const hasSheet = sheet !== null;
  const sized = size !== null;

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !hasSheet) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frameRequest = 0;
    let animation = 0;
    let pending: Frame | null = null;
    const observer = new ResizeObserver(() => {
      if (root.clientWidth > 0 && root.clientHeight > 0) setSize({ width: root.clientWidth, height: root.clientHeight });
    });
    observer.observe(root);

    const context = () => {
      const { frame: now, size: box, sheet: area } = latest.current;
      return now && box && area ? { now, box, area, fit: fitScale(area, box) } : null;
    };
    const commit = (next: Frame) => {
      const state = context();
      if (!state) return;
      pending = clampFrame(next, state.area, state.box, latest.current.coverLeft);
      latest.current.frame = pending;
      if (!frameRequest) {
        frameRequest = requestAnimationFrame(() => {
          frameRequest = 0;
          if (pending) setFrame(pending);
          pending = null;
        });
      }
    };
    const zoomAt = (clientX: number, clientY: number, factor: number, from: Frame): Frame => {
      const state = context();
      if (!state) return from;
      const zoom = clamp(from.zoom * factor, 1, Math.max(4, MAX_SCALE_PX_M / state.fit));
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
    const animateTo = (target: Frame, duration: number) => {
      stopAnimation();
      const state = context();
      if (!state) return;
      const from = state.now;
      const goal = clampFrame(target, state.area, state.box, latest.current.coverLeft);
      if (reducedMotion || duration <= 0) {
        commit(goal);
        return;
      }
      const start = performance.now();
      const step = (time: number) => {
        const t = Math.min(1, (time - start) / duration);
        const k = easeInOut(t);
        const zoom = from.zoom * Math.pow(goal.zoom / from.zoom, k);
        const share = Math.abs(goal.zoom - from.zoom) < 1e-6 ? k : (1 / from.zoom - 1 / zoom) / (1 / from.zoom - 1 / goal.zoom);
        commit({ cx: from.cx + (goal.cx - from.cx) * share, cy: from.cy + (goal.cy - from.cy) * share, zoom });
        animation = t < 1 ? requestAnimationFrame(step) : 0;
      };
      animation = requestAnimationFrame(step);
    };
    const centerOf = () => {
      const bounds = root.getBoundingClientRect();
      return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
    };

    /** Unidad que hay en un sitio de la pantalla. */
    const unitAt = (clientX: number, clientY: number): { unitKey: string; floor: BuildingFloor } | null => {
      const state = context();
      if (!state) return null;
      const bounds = root.getBoundingClientRect();
      const scale = state.fit * state.now.zoom;
      const sx = state.now.cx + (clientX - bounds.left - bounds.width / 2) / scale;
      const sy = state.now.cy + (clientY - bounds.top - bounds.height / 2) / scale;
      for (const placed of state.area.placed) {
        if (sx < placed.left || sx > placed.left + state.area.cellWidth || sy < placed.top || sy > placed.top + state.area.cellHeight) continue;
        const x = sx - placed.left - PAD_M + placed.minX;
        const y = placed.maxY - (sy - placed.top - placed.titleM - PAD_M);
        const cell = cellIndexAt(placed.floor.analysis.floor, x, y);
        const room = cell >= 0 ? placed.floor.analysis.floor.roomIds[cell] : 0;
        const unitKey = room > 0 ? placed.floor.roomUnits[room] : undefined;
        return unitKey ? { unitKey, floor: placed.floor } : null;
      }
      return null;
    };
    const showTip = (found: { unitKey: string; floor: BuildingFloor } | null, clientX: number, clientY: number) => {
      const tip = tipRef.current;
      if (!tip) return;
      const unit = found ? latest.current.building.units.find((item) => item.key === found.unitKey) : undefined;
      root.dataset.hover = unit?.key ?? "";
      if (!unit || !found) {
        tip.style.display = "none";
        return;
      }
      (tip.firstElementChild as HTMLElement).textContent = unit.name;
      (tip.lastElementChild as HTMLElement).textContent = `${UNIT_TYPE_NAMES[unit.type]} · ${found.floor.name}${unit.type === "common" ? "" : ` · ${formatNumber(unit.areaM2, 1)} m²`}`;
      tip.style.display = "";
      const box = root.getBoundingClientRect();
      const x = Math.min(box.width - tip.offsetWidth - 8, Math.max(8, clientX - box.left + 14));
      const y = Math.min(box.height - tip.offsetHeight - 8, Math.max(8, clientY - box.top + 16));
      tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    };

    /** Si la unidad elegida queda tapada por la ficha o fuera de la vista, se mueve la hoja hasta verla. */
    revealRef.current = (unitKey) => {
      const state = context();
      if (!state) return;
      const box = unitBoxOnSheet(state.area, latest.current.building, unitKey);
      if (!box) return;
      const scale = state.fit * state.now.zoom;
      const cover = clamp(latest.current.coverLeft, 0, state.box.width / 2) / scale;
      const halfWidth = state.box.width / scale / 2;
      const halfHeight = state.box.height / scale / 2;
      const view = { minX: state.now.cx - halfWidth + cover, maxX: state.now.cx + halfWidth, minY: state.now.cy - halfHeight, maxY: state.now.cy + halfHeight };
      const overlapX = Math.max(0, Math.min(box.maxX, view.maxX) - Math.max(box.minX, view.minX));
      const overlapY = Math.max(0, Math.min(box.maxY, view.maxY) - Math.max(box.minY, view.minY));
      const area = Math.max(1e-6, (box.maxX - box.minX) * (box.maxY - box.minY));
      if ((overlapX * overlapY) / area >= REVEAL_VISIBLE_SHARE) return;
      const tallEnough = overlapY >= Math.min(box.maxY - box.minY, view.maxY - view.minY) * REVEAL_VISIBLE_SHARE;
      animateTo({ cx: (box.minX + box.maxX) / 2 - cover / 2, cy: tallEnough ? state.now.cy : (box.minY + box.maxY) / 2, zoom: state.now.zoom }, 420);
    };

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
    };

    const pointers = new Map<number, { x: number; y: number }>();
    let drag: { id: number; x: number; y: number; from: Frame; moved: boolean; time: number } | null = null;
    let pinch: { gap: number; x: number; y: number; from: Frame } | null = null;
    let lastTap: { x: number; y: number; time: number } | null = null;
    const wheelGestures = watchWheelGestures(root);

    const onWheel = (event: WheelEvent) => {
      const state = context();
      if (!state || wheelGestures.belongsToPage()) return;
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
    let hoverFrame = 0;
    const onPointerMove = (event: PointerEvent) => {
      const state = context();
      if (!state) return;
      if (!pointers.has(event.pointerId)) {
        if (event.pointerType !== "mouse") return;
        const { clientX, clientY } = event;
        if (hoverFrame) cancelAnimationFrame(hoverFrame);
        hoverFrame = requestAnimationFrame(() => {
          hoverFrame = 0;
          showTip(unitAt(clientX, clientY), clientX, clientY);
        });
        return;
      }
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch && pointers.size === 2) {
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
          showTip(null, 0, 0);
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
        animateTo(zoomAt(clientX, clientY, DOUBLE_TAP_ZOOM, state.now), 280);
        return;
      }
      const found = unitAt(clientX, clientY);
      latest.current.onSelectUnit(found && found.unitKey !== latest.current.selectedUnit ? found.unitKey : null);
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!pointers.delete(event.pointerId)) return;
      if (pointers.size < 2) pinch = null;
      const state = context();
      if (pointers.size === 1 && state) {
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
    const onPointerLeave = () => showTip(null, 0, 0);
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
      else if (key === "Escape" && latest.current.selectedUnit) {
        event.stopPropagation();
        latest.current.onSelectUnit(null);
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
      if (hoverFrame) cancelAnimationFrame(hoverFrame);
      apiRef.current = null;
      revealRef.current = null;
      root.removeEventListener("wheel", onWheel);
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerup", onPointerUp);
      root.removeEventListener("pointercancel", onPointerUp);
      root.removeEventListener("pointerleave", onPointerLeave);
      root.removeEventListener("keydown", onKeyDown);
      wheelGestures.dispose();
    };
  }, [apiRef, hasSheet]);

  // Al elegir una unidad (aquí, en la lista o en el 3D), que no quede debajo de su ficha.
  useEffect(() => {
    if (selectedUnit && sized) revealRef.current?.(selectedUnit);
  }, [selectedUnit, coverLeft, sheet, sized]);

  if (!sheet || !current) {
    return <p className="grid h-full place-items-center px-4 text-center text-sm text-muted-foreground">Estas plantas no tienen muros que dibujar.</p>;
  }

  const scale = size ? fitScale(sheet, size) * current.zoom : null;
  const halfWidth = size && scale ? size.width / scale / 2 : sheet.width / 2;
  const halfHeight = size && scale ? size.height / scale / 2 : sheet.height / 2;
  const viewBox = size ? `${short(current.cx - halfWidth)} ${short(current.cy - halfHeight)} ${short(halfWidth * 2)} ${short(halfHeight * 2)}` : `0 0 ${short(sheet.width)} ${short(sheet.height)}`;
  const pixel = scale ? 1 / scale : 0.02;
  const titleSize = Math.min(14 * pixel, sheet.placed[0].titleM * 0.6);
  const labelSize = 11.5 * pixel;

  return (
    <div
      ref={rootRef}
      className="relative h-full w-full cursor-grab touch-none overflow-hidden outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[dragging=true]:cursor-grabbing"
      tabIndex={0}
      role="group"
      aria-label="Plantas del edificio en planta. Rueda o dos dedos para acercar, arrastrar para mover y más o menos en el teclado. Toca una vivienda o un local para ver sus datos."
      data-zoom={current.zoom.toFixed(2)}
      data-floors={sheet.placed.length}
      data-selected={selectedUnit ?? ""}
    >
      <svg viewBox={viewBox} role="img" aria-label="Plantas del edificio una junto a otra" className="block h-full w-full" preserveAspectRatio="xMidYMid meet">
        <Floors building={building} sheet={sheet} model={model} selectedUnit={selectedUnit} tints={tints} />
        <g fill="var(--foreground)" stroke="var(--card)" strokeLinejoin="round" paintOrder="stroke" pointerEvents="none">
          {sheet.placed.map((placed) => (
            <text key={placed.floor.key} x={placed.left + 0.05} y={placed.top + placed.titleM * 0.72} fontSize={titleSize} fontWeight={700} strokeWidth={titleSize * 0.2}>
              {placed.floor.repeat > 1 ? `${placed.floor.name} ×${placed.floor.repeat}` : placed.floor.name}
            </text>
          ))}
          {spots.map((spot) => {
            // Solo si el rótulo cabe en su estancia: si no, estorba más que ayuda.
            const fits = scale !== null && spot.widthM * scale >= Math.min(spot.name.length, 18) * 11.5 * 0.56;
            if (!fits) return null;
            const dimmed = selectedUnit !== null && spot.unitKey !== selectedUnit;
            return (
              <text key={spot.key} x={spot.x} y={spot.y} fontSize={labelSize} fontWeight={600} textAnchor="middle" strokeWidth={labelSize * 0.24} opacity={dimmed ? 0.45 : 1}>
                {spot.name}
              </text>
            );
          })}
        </g>
      </svg>
      <div ref={tipRef} className="pointer-events-none absolute top-0 left-0 max-w-64 rounded-control bg-foreground px-2.5 py-1.5 text-background shadow-raised" style={{ display: "none" }}>
        <p className="text-sm leading-snug font-semibold" />
        <p className="text-xs leading-snug opacity-80" />
      </div>
    </div>
  );
}
