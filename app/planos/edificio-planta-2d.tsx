"use client";

// Vista en planta del edificio: las plantas elegidas una junto a otra, con el
// suelo de cada vivienda, local u oficina de su color y uno de los dos
// modelos: los circuitos con las derivaciones individuales, o la red de
// telecomunicaciones. Se mueve como el 3D (arrastrar, rueda, dos dedos, doble
// toque, teclado e inercia: `visor/plano-movimiento.ts`), lleva los mismos
// rótulos y lo que se elige (una unidad, un circuito o un mecanismo) es lo
// mismo que en el 3D. Aquí no se calcula ningún metro: se dibuja lo que ha
// salido de la medición (/lib/planos).

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { formatNumber } from "@/lib/formato";
import type { Segment } from "@/lib/planos/aplanar";
import { POINT_KIND_NAMES } from "@/lib/planos/clasificar";
import type { BuildingAnalysis, BuildingFloor } from "@/lib/planos/edificio";
import { cellIndexAt } from "@/lib/planos/escena";
import type { Point2 } from "@/lib/planos/dxf";
import { cableOfService, type TelecomCable } from "@/lib/planos/teleco";
import { networkDrawing } from "@/lib/planos/teleco-dibujo";
import { sameRoom } from "@/lib/planos/teleco-red";
import { UNIT_TYPE_NAMES, type UnitType } from "@/lib/planos/unidades";
import { circuitColor, LINK_COLORS, TELECOM_COLORS, UNIT_TYPE_COLORS } from "./colores";
import { countSymbols, GLYPH_STROKE, SYMBOLS, symbolLayers, symbolOfOutlet, symbolOfPoint, type SymbolKey } from "./simbolos-mecanismos";
import { viewStore } from "./visor/estado";
import { paintPlanOverlay, PlanMotion, type PlanFrame } from "./visor/plano-movimiento";
import { floorLabelText, LabelLayer, unitLabelRoom, unitLabelText, type LabelSpec } from "./visor/rotulos";
import type { BuildingModelKind, ModelSelection, ViewerApi } from "./visor-tipos";
import { SelectionRing } from "./anillo-seleccion";

interface BuildingPlan2DProps {
  building: BuildingAnalysis;
  /** Plantas que se enseñan (claves), en cualquier combinación. */
  floorKeys: ReadonlyArray<string>;
  model: BuildingModelKind;
  /** Unidad resaltada (clave), o `null`. */
  selectedUnit: string | null;
  onSelectUnit: (key: string | null) => void;
  /** Circuito o mecanismo elegido (el mismo que en el 3D). */
  selection: ModelSelection | null;
  onSelect: (selection: ModelSelection | null) => void;
  /** Tocar el nombre de una planta la deja sola (como en el 3D). */
  onIsolateFloor: (key: string) => void;
  apiRef: RefObject<ViewerApi | null>;
  /** Píxeles que tapa por la izquierda la ficha de la unidad elegida (0 si no tapa nada). */
  coverLeft?: number;
  /** Tipos de mecanismo que no se dibujan (claves de `SYMBOLS`). */
  hiddenSymbols: ReadonlySet<string>;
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
/** Parte de la unidad elegida que tiene que verse para no mover la hoja. */
const REVEAL_VISIBLE_SHARE = 0.85;
/** Margen para acertar con un tubo o un mecanismo: con el ratón y con el dedo, en píxeles. */
const HIT_MOUSE_PX = 7;
const HIT_TOUCH_PX = 20;
/** Lo que resalta el aro del mecanismo elegido, en píxeles. */
const RING_PX = 11;
/** Lo que se aparta un símbolo del que tiene al lado (el derivador de su registro, el distribuidor de su PAU), en «radios» de símbolo. */
const SYMBOL_STEP = 2.3;
/** Aire que se deja alrededor de lo que queda fuera de la planta (la arqueta de entrada), en metros. */
const OUTSIDE_PAD_M = 0.5;
/** A esta distancia o menos, dos piezas se dibujan en el mismo sitio y sus símbolos se pisarían. */
const SAME_SPOT_M = 0.8;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const short = (value: number): string => String(Math.round(value * 1e4) / 1e4);

type Frame = PlanFrame;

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

/** Lo que el modelo dibuja fuera de los muros de una planta (la arqueta de entrada de telecomunicaciones), por su clave. */
function outsidePoints(building: BuildingAnalysis, model: BuildingModelKind): ReadonlyMap<string, Point2[]> {
  const points = new Map<string, Point2[]>();
  const chamber = model === "telecom" ? networkDrawing(building.telecom)?.chamber : null;
  if (chamber) points.set(chamber.floorKey, [chamber.position]);
  return points;
}

/**
 * Coloca las plantas en filas y columnas de modo que se vean lo más grandes
 * posible en una vista de esa proporción (ancho / alto). El recuadro de cada
 * planta es el de sus muros y lo que el modelo dibuje fuera de ellos (`outside`).
 */
function layoutSheet(floors: BuildingFloor[], aspect: number | null, outside: ReadonlyMap<string, Point2[]>): Sheet | null {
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
    if (!Number.isFinite(minX)) return null;
    for (const point of outside.get(floor.key) ?? []) {
      minX = Math.min(minX, point.x - OUTSIDE_PAD_M);
      maxX = Math.max(maxX, point.x + OUTSIDE_PAD_M);
      minY = Math.min(minY, point.y - OUTSIDE_PAD_M);
      maxY = Math.max(maxY, point.y + OUTSIDE_PAD_M);
    }
    return { floor, minX, minY, maxX, maxY };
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
  } else {
    const secondary: Segment[] = [];
    for (const unit of building.telecom.units) {
      const unitStrokes = new Map<TelecomCable | "other", Segment[]>();
      for (const outlet of unit.outlets) {
        if (outlet.floorKey !== floor.key) continue;
        const cable = outlet.services.map((service) => cableOfService(service)).find((value) => value !== null) ?? "other";
        unitStrokes.set(cable, [...(unitStrokes.get(cable) ?? []), ...outlet.segments]);
      }
      for (const [cable, segments] of unitStrokes) {
        strokes.push({ key: `t-${unit.unitKey}-${cable}`, d: pathOf(segments, placed), color: TELECOM_COLORS[cable], widthPx: 1.8, unitKey: unit.unitKey });
      }
      if (unit.secondary?.floorKey === floor.key) secondary.push(...unit.secondary.segments);
    }
    if (secondary.length > 0) strokes.push({ key: "secondary", d: pathOf(secondary, placed), color: TELECOM_COLORS.secondary, widthPx: 3, unitKey: null });
    const network = building.telecom.network;
    if (network) {
      const { headend, origin, capture, entry } = network;
      // Canalización principal de cada recinto a la vertical (un recinto único, una sola vez) y entrada de los operadores desde la arqueta.
      const rooms = sameRoom(headend, origin) ? [headend] : [headend, origin];
      const principal = rooms.filter((room) => room.floorKey === floor.key).flatMap((room) => room.toRiser);
      if (entry?.floorKey === floor.key) principal.push({ a: entry.chamber, b: entry.facade }, ...entry.run);
      if (principal.length > 0) strokes.push({ key: "principal", d: pathOf(principal, placed), color: TELECOM_COLORS.principal, widthPx: 4.4, unitKey: null });
      // Cables de RTV de la red común: de las antenas a la cabecera y, desde ella, las bajantes hasta la vertical.
      const rtv = [...(capture.floorKey === floor.key ? capture.run : []), ...(headend.floorKey === floor.key ? headend.toRiser : [])];
      if (rtv.length > 0) strokes.push({ key: "rtv", d: pathOf(rtv, placed), color: TELECOM_COLORS.coax, widthPx: 2.4, unitKey: null });
    }
    // Paso de la canalización principal por la planta (no es un mecanismo: un punto gordo).
    const riser = building.telecom.riser?.floors.filter((item) => item.floorKey === floor.key).map((item) => item.position) ?? [];
    if (riser.length > 0) strokes.push({ key: "riser", d: dotsOf(riser, placed), color: TELECOM_COLORS.principal, widthPx: 12, unitKey: null });
  }
  return strokes;
}

/** Un mecanismo (o una pieza común) en la hoja, con su símbolo. */
interface SheetSymbol {
  symbol: SymbolKey;
  x: number;
  y: number;
  /** Circuito al que pertenece (para atenuar los de los demás al elegir uno). */
  circuitId: string | null;
  /** Lo que se aparta de su sitio para no pisar el símbolo de la pieza en la que va, en «radios» de símbolo (la Y, hacia abajo). */
  shift?: { x: number; y: number };
}

/**
 * Recorre los mecanismos y piezas comunes de una planta con su símbolo, en
 * metros de la planta. Lo usan la hoja (para dibujarlos) y la leyenda (para
 * contarlos), y coincide con lo que dibuja el 3D.
 */
function eachFloorSymbol(
  building: BuildingAnalysis,
  floor: BuildingFloor,
  model: BuildingModelKind,
  visit: (symbol: SymbolKey, position: { x: number; y: number }, circuitId: string | null, shift?: { x: number; y: number }) => void,
) {
  if (model === "electric") {
    for (const point of floor.analysis.points) {
      if (point.kind === "telecom" && !building.single) continue;
      const symbol = symbolOfPoint(point.kind, point.wet);
      if (symbol) visit(symbol, point.position, point.circuitId);
    }
    for (const meters of building.links.meters) if (meters.floorKey === floor.key && meters.copy === 0) visit("meters", meters.position, null);
    if (building.links.cgp?.floorKey === floor.key) visit("cgp", building.links.cgp.position, null);
    return;
  }
  const services = new Map<number, SymbolKey>();
  for (const unit of building.telecom.units) {
    for (const outlet of unit.outlets) if (outlet.floorKey === floor.key) services.set(outlet.pointId, symbolOfOutlet(outlet.services));
    if (unit.pau?.floorKey === floor.key) visit("pau", unit.pau.position, null);
  }
  for (const point of floor.analysis.points) if (point.kind === "telecom") visit(services.get(point.id) ?? "telecomOther", point.position, null);
  for (const register of building.telecom.secondaryRegisters) if (register.floorKey === floor.key) visit("register", register.position, null);
  for (const enclosure of building.telecom.enclosures) if (enclosure.floorKey === floor.key) visit("enclosure", enclosure.position, null);
  // Red común: cada pieza junto a la que la lleva (los derivadores a los lados de su registro y el distribuidor al lado de su PAU).
  const drawing = networkDrawing(building.telecom);
  if (!drawing) return;
  for (const tap of drawing.taps) if (tap.floorKey === floor.key) visit("tap", tap.position, null, { x: tap.trunk === 0 ? -SYMBOL_STEP : SYMBOL_STEP, y: tap.part * SYMBOL_STEP });
  for (const item of drawing.distributors) if (item.floorKey === floor.key) visit("distributor", item.position, null, { x: SYMBOL_STEP, y: 0 });
  if (drawing.mast.floorKey === floor.key) {
    // Si el mástil cae encima de un recinto o de un registro, su símbolo se sube para que se vean los dos.
    const taken = [...building.telecom.enclosures, ...building.telecom.secondaryRegisters].some(
      (item) => item.floorKey === floor.key && Math.hypot(item.position.x - drawing.mast.position.x, item.position.y - drawing.mast.position.y) < SAME_SPOT_M,
    );
    visit("antenna", drawing.mast.position, null, taken ? { x: 0, y: -SYMBOL_STEP } : undefined);
  }
  if (drawing.chamber?.floorKey === floor.key) visit("chamber", drawing.chamber.position, null);
}

/** Mecanismos y piezas comunes de cada planta con su símbolo, ya en la hoja. No cambian al mover la vista. */
function floorSymbols(building: BuildingAnalysis, placed: Placed, model: BuildingModelKind): SheetSymbol[] {
  const { x, y } = toSheet(placed);
  const items: SheetSymbol[] = [];
  eachFloorSymbol(building, placed.floor, model, (symbol, position, circuitId, shift) => items.push({ symbol, x: x(position.x), y: y(position.y), circuitId, shift }));
  return items;
}

/** Cuántos mecanismos de cada tipo se dibujan en las plantas elegidas (para la leyenda). */
export function buildingSymbolCounts(building: BuildingAnalysis, floorKeys: ReadonlyArray<string>, model: BuildingModelKind): Array<{ symbol: SymbolKey; count: number }> {
  const symbols: SymbolKey[] = [];
  for (const floor of building.floors) if (floorKeys.includes(floor.key)) eachFloorSymbol(building, floor, model, (symbol) => symbols.push(symbol));
  return countSymbols(symbols);
}

interface SymbolsProps {
  items: ReadonlyArray<SheetSymbol>;
  /** «Radio» de cada símbolo en metros de la hoja (cambia con el zoom, al soltar). */
  size: number;
  hiddenSymbols: ReadonlySet<string>;
  chosenCircuit: string | null;
}

/** Los símbolos de todas las plantas: un trazado por tipo, no un nodo por mecanismo. */
const Symbols = memo(function Symbols({ items, size, hiddenSymbols, chosenCircuit }: SymbolsProps) {
  const layers = useMemo(
    () =>
      symbolLayers(
        items
          .filter((item) => !hiddenSymbols.has(item.symbol))
          .map((item) => ({
            symbol: item.symbol,
            x: item.x + (item.shift?.x ?? 0) * size,
            y: item.y + (item.shift?.y ?? 0) * size,
            dim: chosenCircuit !== null && item.symbol !== "panel" && item.circuitId !== chosenCircuit,
          })),
        size,
      ),
    [items, size, hiddenSymbols, chosenCircuit],
  );
  return (
    <>
      {layers.map((layer) => {
        const spec = SYMBOLS[layer.symbol];
        return (
          <g key={`${layer.symbol}-${layer.dim ? "apagado" : "encendido"}`} opacity={layer.dim ? 0.3 : 1} pointerEvents="none" data-symbol={layer.symbol}>
            <path d={layer.outline} fill="var(--card)" />
            <path d={layer.shape} fill={spec.fill} />
            {layer.stroke ? <path d={layer.stroke} fill="none" stroke={spec.ink} strokeWidth={GLYPH_STROKE * size} strokeLinecap="round" strokeLinejoin="round" /> : null}
            {layer.fill ? <path d={layer.fill} fill={spec.ink} /> : null}
          </g>
        );
      })}
    </>
  );
});

interface FloorsProps {
  building: BuildingAnalysis;
  sheet: Sheet;
  model: BuildingModelKind;
  selectedUnit: string | null;
  /** Circuito elegido (se resalta y los demás se apagan), o `null`. */
  chosenCircuit: string | null;
  tints: ReadonlyMap<string, string | null>;
}

/** Las plantas dibujadas: no se vuelven a pintar al mover la vista, solo al cambiar lo que enseñan. */
const Floors = memo(function Floors({ building, sheet, model, selectedUnit, chosenCircuit, tints }: FloorsProps) {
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
            {strokes.map((stroke) => {
              const chosen = chosenCircuit !== null && stroke.key === `c-${chosenCircuit}`;
              const dimmed = (chosenCircuit !== null && stroke.key.startsWith("c-") && !chosen) || (selectedUnit !== null && stroke.unitKey !== null && stroke.unitKey !== selectedUnit);
              return (
                <path
                  key={stroke.key}
                  d={stroke.d}
                  fill="none"
                  stroke={stroke.color}
                  strokeWidth={chosen ? stroke.widthPx * 1.9 : stroke.widthPx}
                  strokeLinecap={stroke.square ? "square" : "round"}
                  strokeLinejoin="round"
                  opacity={chosen ? 1 : dimmed ? 0.18 : 0.95}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          </g>
        );
      })}
    </>
  );
});

/**
 * Rótulos de la hoja: el nombre de cada planta colgado del borde de arriba de
 * su casilla (así cabe entero también en la fila de arriba) y cada unidad en
 * su estancia más grande. Los mismos textos que en el 3D.
 */
function sheetLabels(building: BuildingAnalysis, sheet: Sheet, onIsolateFloor: (key: string) => void): LabelSpec[] {
  const unitByKey = new Map(building.units.map((unit) => [unit.key, unit]));
  return sheet.placed.flatMap((placed, floorIndex) => {
    const { x, y } = toSheet(placed);
    const floor = placed.floor;
    const units = floor.unitKeys.flatMap((unitKey): LabelSpec[] => {
      const unit = unitByKey.get(unitKey);
      const biggest = unit ? unitLabelRoom(unit, floor) : undefined;
      if (!unit || !biggest) return [];
      return [{ id: `unit:${floor.key}:${unit.key}`, kind: "unit", ...unitLabelText(unit, floor), x: x(biggest.center.x), y: 0, z: y(biggest.center.y), floorIndex }];
    });
    const title: LabelSpec = {
      id: `floor:${floor.key}`,
      kind: "floor",
      ...floorLabelText(floor),
      x: placed.left + sheet.cellWidth / 2,
      y: 0,
      z: placed.top,
      floorIndex,
      hang: true,
      onClick: sheet.placed.length > 1 ? () => onIsolateFloor(floor.key) : undefined,
      actionLabel: `Ver solo ${floor.name}`,
    };
    return [title, ...units];
  });
}

/** Distancia de un punto a un tramo. */
function distanceToSegment(px: number, py: number, segment: Segment): number {
  const dx = segment.b.x - segment.a.x;
  const dy = segment.b.y - segment.a.y;
  const length = dx * dx + dy * dy;
  const t = length < 1e-12 ? 0 : clamp(((px - segment.a.x) * dx + (py - segment.a.y) * dy) / length, 0, 1);
  return Math.hypot(px - (segment.a.x + dx * t), py - (segment.a.y + dy * t));
}

/** Lo que hay en un sitio de la hoja: un mecanismo, un tubo o una unidad. */
type Hit =
  | { kind: "point"; id: number; floor: BuildingFloor; name: string; detail: string }
  | { kind: "circuit"; id: string; floor: BuildingFloor; at: { x: number; y: number; h: number }; name: string; detail: string }
  | { kind: "unit"; unitKey: string; floor: BuildingFloor };

function hitOnSheet(building: BuildingAnalysis, sheet: Sheet, model: BuildingModelKind, sx: number, sy: number, toleranceM: number, hiddenSymbols: ReadonlySet<string>): Hit | null {
  for (const placed of sheet.placed) {
    if (sx < placed.left || sx > placed.left + sheet.cellWidth || sy < placed.top || sy > placed.top + sheet.cellHeight) continue;
    const floor = placed.floor;
    const x = sx - placed.left - PAD_M + placed.minX;
    const y = placed.maxY - (sy - placed.top - placed.titleM - PAD_M);
    // Mecanismos del modelo que se ve.
    let point: (typeof floor.analysis.points)[number] | null = null;
    let best = toleranceM;
    for (const item of floor.analysis.points) {
      if (item.kind === "ignored" || (model === "electric") === (item.kind === "telecom")) continue;
      // Los tipos ocultos en la leyenda no se pueden tocar (las tomas de teleco se ocultan por su servicio).
      const symbol = item.kind === "telecom" ? telecomSymbolOf(building, floor.key, item.id) : symbolOfPoint(item.kind, item.wet);
      if (symbol && hiddenSymbols.has(symbol)) continue;
      const gap = Math.hypot(item.position.x - x, item.position.y - y);
      if (gap <= best) {
        best = gap;
        point = item;
      }
    }
    if (point) return { kind: "point", id: point.id, floor, name: POINT_KIND_NAMES[point.kind], detail: [point.roomName, point.circuitId].filter(Boolean).join(" · ") };
    // Tubos de los circuitos (en teleco no se eligen, como en el 3D).
    if (model === "electric") {
      let circuit: (typeof floor.analysis.circuits)[number] | null = null;
      best = toleranceM;
      for (const item of floor.analysis.circuits) {
        for (const segment of item.segments) {
          const gap = distanceToSegment(x, y, segment);
          if (gap <= best) {
            best = gap;
            circuit = item;
          }
        }
      }
      if (circuit) {
        const { options } = floor.analysis;
        return { kind: "circuit", id: circuit.id, floor, at: { x, y, h: options.routeLevel === "ceiling" ? options.ceilingHeightM : 0 }, name: circuit.id, detail: circuit.name };
      }
    }
    const cell = cellIndexAt(floor.analysis.floor, x, y);
    const room = cell >= 0 ? floor.analysis.floor.roomIds[cell] : 0;
    const unitKey = room > 0 ? floor.roomUnits[room] : undefined;
    return unitKey ? { kind: "unit", unitKey, floor } : null;
  }
  return null;
}

/** Símbolo de una toma de teleco (por los servicios que tiene en el cálculo). */
export function telecomSymbolOf(building: BuildingAnalysis, floorKey: string, pointId: number): SymbolKey {
  for (const unit of building.telecom.units) {
    const outlet = unit.outlets.find((item) => item.floorKey === floorKey && item.pointId === pointId);
    if (outlet) return symbolOfOutlet(outlet.services);
  }
  return "telecomOther";
}

/** Sitio de un mecanismo en la hoja, o `null` si su planta no se ve. */
function pointOnSheet(sheet: Sheet, selection: ModelSelection | null): { x: number; y: number } | null {
  if (selection?.kind !== "point") return null;
  const placed = sheet.placed.find((item) => item.floor.key === selection.floorKey);
  const point = placed?.floor.analysis.points.find((item) => item.id === selection.id);
  if (!placed || !point) return null;
  const { x, y } = toSheet(placed);
  return { x: x(point.position.x), y: y(point.position.y) };
}


/** Sube el rótulo de la unidad elegida por encima de los demás (como en el 3D). */
function boostOf(selectedUnit: string | null): (spec: LabelSpec) => number {
  return (spec) => (spec.kind === "unit" && selectedUnit !== null && spec.id.endsWith(`:${selectedUnit}`) ? 200 : 0);
}

/** Vista en planta del edificio: las plantas elegidas una junto a otra. */
export function BuildingPlan2D({ building, floorKeys, model, selectedUnit, onSelectUnit, selection, onSelect, onIsolateFloor, apiRef, coverLeft = 0, hiddenSymbols }: BuildingPlan2DProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const barTextRef = useRef<HTMLSpanElement>(null);
  const motionRef = useRef<PlanMotion | null>(null);
  const labelsRef = useRef<LabelLayer | null>(null);
  /** Zona que dejó la vista Planta del 3D, a la espera de saber el tamaño de la vista. */
  const linkRef = useRef<ReturnType<typeof viewStore.takePlanLink>>(null);
  const revealRef = useRef<((unitKey: string) => void) | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  // `null` = todas las plantas a la vista.
  const [frame, setFrame] = useState<Frame | null>(null);

  const keysText = floorKeys.join("|");
  const floors = useMemo(() => {
    const chosen = new Set(keysText.split("|"));
    return building.floors.filter((floor) => chosen.has(floor.key));
  }, [building, keysText]);
  // Filas y columnas: solo cambian si cambia mucho la forma de la vista (no en cada píxel).
  const aspect = size ? 2 ** (Math.round(Math.log2(size.width / size.height) * 4) / 4) : null;
  const outside = useMemo(() => outsidePoints(building, model), [building, model]);
  const sheet = useMemo(() => layoutSheet(floors, aspect, outside), [floors, aspect, outside]);
  const typeOf = useMemo(() => new Map(building.units.map((unit) => [unit.key, unit.type])), [building]);
  const tints = useMemo(() => {
    const map = new Map<string, string | null>();
    if (typeof document === "undefined") return map;
    for (const floor of floors) map.set(floor.key, tintImage(floor, typeOf, selectedUnit));
    return map;
  }, [floors, typeOf, selectedUnit]);
  const labels = useMemo(() => (sheet ? sheetLabels(building, sheet, onIsolateFloor) : []), [building, sheet, onIsolateFloor]);
  const symbols = useMemo(() => (sheet ? sheet.placed.flatMap((placed) => floorSymbols(building, placed, model)) : []), [building, sheet, model]);

  // Otras plantas u otra forma de colocarlas: se enseñan enteras.
  const [shownFor, setShownFor] = useState(sheet);
  if (shownFor !== sheet) {
    setShownFor(sheet);
    setFrame(null);
  }

  const current: Frame | null = sheet ? (frame && size ? clampFrame(frame, sheet, size, coverLeft) : { cx: sheet.width / 2, cy: sheet.height / 2, zoom: 1 }) : null;
  // Lo último de todo, para que los gestos no tengan que volver a engancharse.
  const latest = useRef({ frame: current, size, sheet, building, model, selectedUnit, onSelectUnit, selection, onSelect, coverLeft, hiddenSymbols });
  useLayoutEffect(() => {
    latest.current = { frame: current, size, sheet, building, model, selectedUnit, onSelectUnit, selection, onSelect, coverLeft, hiddenSymbols };
  });
  const hasSheet = sheet !== null;
  const sized = size !== null;

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !hasSheet) return;
    const labelLayer = new LabelLayer();
    labelsRef.current = labelLayer;
    root.appendChild(labelLayer.element);
    const observer = new ResizeObserver(() => {
      if (root.clientWidth > 0 && root.clientHeight > 0) setSize({ width: root.clientWidth, height: root.clientHeight });
    });
    observer.observe(root);

    const scaleOf = (): number | null => {
      const { size: box, sheet: area } = latest.current;
      return box && area ? fitScale(area, box) : null;
    };
    const paint = (now: Frame) => {
      const { size: box, selectedUnit: unit } = latest.current;
      const fit = scaleOf();
      if (!box || !fit) return;
      paintPlanOverlay({ labels: labelLayer, bar: barRef.current, text: barTextRef.current }, { width: box.width, height: box.height, scale: fit * now.zoom, frame: now }, undefined, boostOf(unit), true);
    };
    /** Lo que hay en un sitio de la pantalla; con el dedo se apunta con más margen. */
    const hitAt = (clientX: number, clientY: number, touch: boolean): Hit | null => {
      const { sheet: area, building: plan, model: kind, hiddenSymbols: hiddenKinds } = latest.current;
      const spot = motion.toSheet(clientX, clientY);
      const fit = scaleOf();
      const now = motion.current();
      if (!area || !spot || !fit || !now) return null;
      return hitOnSheet(plan, area, kind, spot.x, spot.y, (touch ? HIT_TOUCH_PX : HIT_MOUSE_PX) / (fit * now.zoom), hiddenKinds);
    };
    const showTip = (hit: Hit | null, clientX: number, clientY: number) => {
      const tip = tipRef.current;
      if (!tip) return;
      const unit = hit?.kind === "unit" ? latest.current.building.units.find((item) => item.key === hit.unitKey) : undefined;
      root.dataset.hover = hit ? (hit.kind === "unit" ? hit.unitKey : hit.kind === "point" ? `punto-${hit.id}` : hit.id) : "";
      root.dataset.hit = hit && hit.kind !== "unit" ? "true" : "";
      let title = "";
      let detail = "";
      if (hit?.kind === "unit" && unit) {
        title = unit.name;
        detail = `${UNIT_TYPE_NAMES[unit.type]} · ${hit.floor.name}${unit.type === "common" ? "" : ` · ${formatNumber(unit.areaM2, 1)} m²`}`;
      } else if (hit && hit.kind !== "unit") {
        title = hit.name;
        detail = [hit.detail, hit.floor.name].filter(Boolean).join(" · ");
      }
      if (!title) {
        tip.style.display = "none";
        return;
      }
      (tip.firstElementChild as HTMLElement).textContent = title;
      (tip.lastElementChild as HTMLElement).textContent = detail;
      tip.style.display = "";
      const box = root.getBoundingClientRect();
      const x = Math.min(box.width - tip.offsetWidth - 8, Math.max(8, clientX - box.left + 14));
      const y = Math.min(box.height - tip.offsetHeight - 8, Math.max(8, clientY - box.top + 16));
      tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    };
    /**
     * Elige lo que hay en ese sitio, como en el 3D: un mecanismo o un tubo; si
     * no, la unidad (tocar la misma la suelta); en el vacío se suelta lo elegido.
     * Con doble toque solo se eligen mecanismos y tubos (y se acerca ahí).
     */
    const choose = (clientX: number, clientY: number, touch: boolean, double: boolean) => {
      const hit = hitAt(clientX, clientY, touch);
      const now = latest.current;
      if (hit?.kind === "point") {
        now.onSelect({ kind: "point", id: hit.id, floorKey: hit.floor.key });
        return;
      }
      if (hit?.kind === "circuit") {
        now.onSelect({ kind: "circuit", id: hit.id, at: hit.at, floorKey: hit.floor.key });
        return;
      }
      if (double) return;
      if (hit?.kind === "unit") {
        if (now.selection) now.onSelect(null);
        now.onSelectUnit(hit.unitKey !== now.selectedUnit ? hit.unitKey : null);
        return;
      }
      if (now.selection) now.onSelect(null);
      else if (now.selectedUnit) now.onSelectUnit(null);
    };

    const motion = new PlanMotion(root, {
      surface: () => svgRef.current,
      fitScale: scaleOf,
      clamp: (next) => {
        const { size: box, sheet: area, coverLeft: cover } = latest.current;
        return box && area ? clampFrame(next, area, box, cover) : next;
      },
      home: () => {
        const area = latest.current.sheet;
        return area ? { cx: area.width / 2, cy: area.height / 2, zoom: 1 } : { cx: 0, cy: 0, zoom: 1 };
      },
      onMove: paint,
      onSettle: (next) => setFrame(next),
      onTap: (clientX, clientY, touch) => choose(clientX, clientY, touch, false),
      onDoubleTap: (clientX, clientY, touch) => choose(clientX, clientY, touch, true),
      onHover: (clientX, clientY) => showTip(hitAt(clientX, clientY, false), clientX, clientY),
      onLeave: () => showTip(null, 0, 0),
      onGestureStart: () => showTip(null, 0, 0),
      onEscape: () => {
        const now = latest.current;
        if (now.selection) now.onSelect(null);
        else if (now.selectedUnit) now.onSelectUnit(null);
        else return false;
        return true;
      },
    });
    motionRef.current = motion;
    if (latest.current.frame) motion.sync(latest.current.frame);
    // Si se viene de la vista Planta del 3D, la misma zona con el mismo zoom.
    const link = viewStore.takePlanLink();
    linkRef.current = link && latest.current.sheet?.placed.some((placed) => placed.floor.key === link.floorKey) ? link : null;

    /** Encuadre que enseña una zona de la hoja con algo de aire, sin quedar debajo de la ficha. */
    const around = (left: number, right: number, top: number, bottom: number): Frame | null => {
      const { size: box, coverLeft: coverPx } = latest.current;
      const fit = scaleOf();
      if (!box || !fit) return null;
      const width = Math.max(right - left, 0.5) + 1.2;
      const height = Math.max(bottom - top, 0.5) + 1.2;
      const zoom = Math.min(box.width / width, box.height / height) / fit;
      const cover = clamp(coverPx, 0, box.width / 2) / (fit * zoom);
      return { cx: (left + right) / 2 - cover / 2, cy: (top + bottom) / 2, zoom };
    };
    const placedOf = (floorKey: string | undefined): Placed | undefined => latest.current.sheet?.placed.find((placed) => placed.floor.key === floorKey);

    /** Si la unidad elegida queda tapada por la ficha o fuera de la vista, se mueve la hoja hasta verla. */
    revealRef.current = (unitKey) => {
      const now = motion.current();
      const { size: box, sheet: area, building: plan, coverLeft: coverPx } = latest.current;
      const fit = scaleOf();
      if (!now || !box || !area || !fit) return;
      const target = unitBoxOnSheet(area, plan, unitKey);
      if (!target) return;
      const scale = fit * now.zoom;
      const cover = clamp(coverPx, 0, box.width / 2) / scale;
      const halfWidth = box.width / scale / 2;
      const halfHeight = box.height / scale / 2;
      const view = { minX: now.cx - halfWidth + cover, maxX: now.cx + halfWidth, minY: now.cy - halfHeight, maxY: now.cy + halfHeight };
      const overlapX = Math.max(0, Math.min(target.maxX, view.maxX) - Math.max(target.minX, view.minX));
      const overlapY = Math.max(0, Math.min(target.maxY, view.maxY) - Math.max(target.minY, view.minY));
      const share = Math.max(1e-6, (target.maxX - target.minX) * (target.maxY - target.minY));
      if ((overlapX * overlapY) / share >= REVEAL_VISIBLE_SHARE) return;
      const tallEnough = overlapY >= Math.min(target.maxY - target.minY, view.maxY - view.minY) * REVEAL_VISIBLE_SHARE;
      motion.animateTo({ cx: (target.minX + target.maxX) / 2 - cover / 2, cy: tallEnough ? now.cy : (target.minY + target.maxY) / 2, zoom: now.zoom }, 420);
    };

    apiRef.current = {
      zoomBy: (factor) => motion.zoomBy(factor),
      reset: () => motion.reset(),
      closeUp: (target) => {
        const placed = placedOf(target.floorKey);
        const half = 1;
        if (target.kind === "point") {
          const point = placed?.floor.analysis.points.find((item) => item.id === target.id);
          if (!placed || !point) return;
          const { x, y } = toSheet(placed);
          const goal = around(x(point.position.x) - half, x(point.position.x) + half, y(point.position.y) - half, y(point.position.y) + half);
          if (goal) motion.animateTo(goal, 520);
          return;
        }
        if (target.at && placed) {
          const { x, y } = toSheet(placed);
          const goal = around(x(target.at.x) - half, x(target.at.x) + half, y(target.at.y) - half, y(target.at.y) + half);
          if (goal) motion.animateTo(goal, 520);
          return;
        }
        // El circuito entero, en las plantas que se ven.
        let left = Infinity;
        let right = -Infinity;
        let top = Infinity;
        let bottom = -Infinity;
        for (const item of latest.current.sheet?.placed ?? []) {
          const circuit = item.floor.analysis.circuits.find((entry) => entry.id === target.id);
          if (!circuit) continue;
          const { x, y } = toSheet(item);
          for (const segment of circuit.segments) {
            left = Math.min(left, x(segment.a.x), x(segment.b.x));
            right = Math.max(right, x(segment.a.x), x(segment.b.x));
            top = Math.min(top, y(segment.a.y), y(segment.b.y));
            bottom = Math.max(bottom, y(segment.a.y), y(segment.b.y));
          }
        }
        const goal = Number.isFinite(left) ? around(left, right, top, bottom) : null;
        if (goal) motion.animateTo(goal, 520);
      },
    };

    return () => {
      // La vista Planta del 3D abrirá la misma zona con el mismo zoom, si aquí
      // se ha acercado a algo (con todas las plantas a la vista no hay una zona).
      // Si la zona que dejó el 3D no se llegó a usar (la vista se quita antes
      // de saber su tamaño), se deja para la próxima vez.
      const pending = linkRef.current;
      linkRef.current = null;
      const now = motion.current();
      const { size: box, sheet: area } = latest.current;
      const fit = scaleOf();
      if (pending) viewStore.leavePlanLink(pending);
      else if (now && box && area && fit && (now.zoom > 1.01 || area.placed.length === 1)) {
        // La planta que hay en el centro de la vista (o la más cercana).
        let placed = area.placed[0];
        let best = Infinity;
        for (const item of area.placed) {
          const dx = Math.max(item.left - now.cx, 0, now.cx - (item.left + area.cellWidth));
          const dy = Math.max(item.top - now.cy, 0, now.cy - (item.top + area.cellHeight));
          if (Math.hypot(dx, dy) < best) {
            best = Math.hypot(dx, dy);
            placed = item;
          }
        }
        viewStore.leavePlanLink({
          floorKey: placed.floor.key,
          x: now.cx - placed.left - PAD_M + placed.minX,
          y: placed.maxY - (now.cy - placed.top - placed.titleM - PAD_M),
          metersPerPixel: 1 / (fit * now.zoom),
        });
      }
      observer.disconnect();
      motion.dispose();
      motionRef.current = null;
      labelLayer.element.remove();
      labelsRef.current = null;
      apiRef.current = null;
      revealRef.current = null;
    };
  }, [apiRef, hasSheet]);

  // Después de pintar: el movimiento sabe qué encuadre tiene el dibujo y los rótulos se recolocan.
  useLayoutEffect(() => {
    const motion = motionRef.current;
    const root = rootRef.current;
    if (!motion || !root || !current || !size || !sheet) return;
    // Rótulos: los mismos que en el 3D (los que ya están se reutilizan).
    labelsRef.current?.setLabels(labels);
    motion.sync(current);
    const link = linkRef.current;
    const placed = link ? sheet.placed.find((item) => item.floor.key === link.floorKey) : undefined;
    linkRef.current = null;
    if (link && placed) {
      const { x, y } = toSheet(placed);
      root.dataset.planLink = link.floorKey;
      motion.jumpTo({ cx: x(link.x), cy: y(link.y), zoom: 1 / (link.metersPerPixel * fitScale(sheet, size)) });
      return;
    }
    const live = motion.current() ?? current;
    paintPlanOverlay({ labels: labelsRef.current, bar: barRef.current, text: barTextRef.current }, { width: size.width, height: size.height, scale: fitScale(sheet, size) * live.zoom, frame: live }, undefined, boostOf(selectedUnit));
  });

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
  /** Metros de la hoja que ocupa un píxel. */
  const pixel = scale ? 1 / scale : 0.02;
  // Los símbolos se quedan entre unos píxeles y otros a cualquier aumento.
  const symbolSize = clamp(0.14, 5 * pixel, 8.5 * pixel);
  const ring = pointOnSheet(sheet, selection);
  // Con un mecanismo elegido se resalta su circuito (como en la vivienda).
  const pointCircuit =
    selection?.kind === "point" && model === "electric"
      ? (sheet.placed.find((placed) => placed.floor.key === selection.floorKey)?.floor.analysis.points.find((point) => point.id === selection.id)?.circuitId ?? null)
      : null;
  const chosenCircuit = selection?.kind === "circuit" ? selection.id : pointCircuit;

  return (
    <div
      ref={rootRef}
      className="relative h-full w-full cursor-grab touch-none overflow-hidden outline-none select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-[dragging=true]:cursor-grabbing data-[hit=true]:cursor-pointer"
      tabIndex={0}
      role="group"
      aria-label="Plantas del edificio en planta. Rueda o dos dedos para acercar, arrastrar para mover y más o menos en el teclado. Toca una vivienda, un local, un tubo o un mecanismo para ver sus datos."
      data-zoom={current.zoom.toFixed(2)}
      data-floors={sheet.placed.length}
      data-selected={selection ? (selection.kind === "circuit" ? selection.id : `punto-${selection.id}`) : (selectedUnit ?? "")}
    >
      <svg ref={svgRef} viewBox={viewBox} role="img" aria-label="Plantas del edificio una junto a otra" className="block h-full w-full" preserveAspectRatio="xMidYMid meet">
        <Floors building={building} sheet={sheet} model={model} selectedUnit={selectedUnit} chosenCircuit={chosenCircuit} tints={tints} />
        <Symbols items={symbols} size={symbolSize} hiddenSymbols={hiddenSymbols} chosenCircuit={chosenCircuit} />
        {ring ? <SelectionRing x={ring.x} y={ring.y} r={RING_PX * pixel} /> : null}
      </svg>
      <div ref={tipRef} className="pointer-events-none absolute top-0 left-0 z-[2] max-w-64 rounded-control bg-foreground px-2.5 py-1.5 text-background shadow-raised" style={{ display: "none" }}>
        <p className="text-sm leading-snug font-semibold" />
        <p className="text-xs leading-snug opacity-80" />
      </div>
      {/* Escala: cuánto mide en la realidad lo que se está viendo (la recoloca el movimiento). */}
      <div data-label-block className="pointer-events-none absolute bottom-3 left-3 z-[1] flex items-end gap-2 rounded-control bg-card/85 px-2 py-1 shadow-card" style={{ display: size ? undefined : "none" }}>
        <div ref={barRef} className="h-1.5 border-x-2 border-b-2 border-foreground" />
        <span ref={barTextRef} className="font-mono text-xs leading-none font-medium text-foreground" />
      </div>
    </div>
  );
}
