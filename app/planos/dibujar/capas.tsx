"use client";

// El plano dibujado, por capas: muros, suelos, huecos, mecanismos y rótulos. Va
// en metros dentro de un grupo SVG que pone la escala; lo usan el lienzo y las
// miniaturas.

import { memo, useId } from "react";
import { blockSvg, findLibraryBlock } from "@/lib/planos/bloques";
import { openingLines, rotationOf } from "@/lib/planos/dibujo/a-dxf";
import { roomArea } from "@/lib/planos/dibujo/estancias";
import { cross, innerPoint, insidePolygon, place, sub, type Vec } from "@/lib/planos/dibujo/geometria";
import { leavesOf, placedOpenings, type PlacedOpening } from "@/lib/planos/dibujo/huecos";
import { ROOM_KINDS, type DrawnRoom, type PlanDrawing } from "@/lib/planos/dibujo/modelo";
import { outlineOf } from "@/lib/planos/dibujo/paredes";
import { circuitOf, spotOf } from "@/lib/planos/dibujo/puntos";
import { formatNumber } from "@/lib/formato";
import { cn } from "@/lib/utils";
import { circuitColor } from "../colores";

/** Lo que mide un símbolo de los corrientes, en metros. */
export const SYMBOL_M = 0.24;
/** Lo menos que mide en pantalla: con el plano lejos, los símbolos no encogen más. Donde solo se miran, algo menos: se pisan menos entre ellos. */
const SYMBOL_PX = { touch: 17, look: 13 };

/** Cuánto hay que agrandar los símbolos con esa escala, a saltos para no redibujarlos en cada imagen. */
export function symbolScale(k: number, use: keyof typeof SYMBOL_PX = "touch"): number {
  const wanted = SYMBOL_PX[use] / (SYMBOL_M * k);
  return wanted <= 1 ? 1 : Math.pow(1.08, Math.round(Math.log(wanted) / Math.log(1.08)));
}

const f = (value: number): string => String(Math.round(value * 10000) / 10000);
const pathOf = (points: ReadonlyArray<Vec>): string => `M${points.map((p) => `${f(p.x)} ${f(p.y)}`).join("L")}Z`;

// ---------------------------------------------------------------------------
// Muros y suelos
// ---------------------------------------------------------------------------

const WET = new Set(["kitchen", "bathroom", "toilet", "laundry"]);

/** Los muros son lo que queda entre el contorno de fuera y los suelos. `over`: hay un plano debajo que se tiene que ver. */
export const WallsLayer = memo(function WallsLayer({ drawing, over = false }: { drawing: PlanDrawing; over?: boolean }) {
  const loops = outlineOf(drawing).map((loop) => pathOf(loop.points));
  // Con un plano debajo, los suelos no tapan los muros: hay que recortarlos.
  const d = over ? [...loops, ...drawing.rooms.map((room) => pathOf(room.vertices))] : loops;
  return <path d={d.join("")} fillRule="evenodd" className={over ? "fill-foreground/75" : "fill-foreground"} />;
});

const Floor = memo(function Floor({ room, selected, over, tiles, boards }: { room: DrawnRoom; selected: boolean; over: boolean; tiles: string; boards: string }) {
  const d = pathOf(room.vertices);
  const pattern = ROOM_KINDS[room.kind].open ? boards : WET.has(room.kind) ? tiles : null;
  if (over) return <path d={d} className={selected ? "fill-accent/45 dark:fill-accent/30" : "fill-accent/20 dark:fill-accent/12"} />;
  return (
    <>
      <path d={d} className="fill-card" />
      {pattern ? <path d={d} fill={`url(#${pattern})`} /> : null}
      {selected ? <path d={d} className="fill-accent/45 dark:fill-accent/25" /> : null}
    </>
  );
});

export const FloorsLayer = memo(function FloorsLayer({ rooms, selected, over = false }: { rooms: ReadonlyArray<DrawnRoom>; selected: string | null; over?: boolean }) {
  const id = useId();
  const [tiles, boards] = [`${id}-baldosa`, `${id}-tarima`];
  return (
    <>
      <defs>
        <pattern id={tiles} width={0.3} height={0.3} patternUnits="userSpaceOnUse">
          <path d="M0 0H.3M0 0V.3" className="stroke-border" strokeWidth={0.016} fill="none" />
        </pattern>
        <pattern id={boards} width={0.2} height={0.2} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0V.2" className="stroke-border" strokeWidth={0.024} fill="none" />
        </pattern>
      </defs>
      {rooms.map((room) => (
        <Floor key={room.id} room={room} selected={room.id === selected} over={over} tiles={tiles} boards={boards} />
      ))}
    </>
  );
});

// ---------------------------------------------------------------------------
// Huecos
// ---------------------------------------------------------------------------

/** El corte se mete un poco en los suelos, para que no asome el muro por el borde. */
const OVERLAP_M = 0.012;

const OpeningShape = memo(function OpeningShape({ placed, selected, ghost }: { placed: PlacedOpening; selected: boolean; ghost: boolean }) {
  const { inner, outer, edge, other, opening } = placed;
  const back = other ? -OVERLAP_M : 0;
  const cut = [place(inner.a, edge.n, OVERLAP_M), place(inner.b, edge.n, OVERLAP_M), place(outer.b, edge.n, back), place(outer.a, edge.n, back)];
  const dashed = opening.kind === "garage" || opening.kind === "open";
  const lines = opening.kind === "open" ? [inner, outer] : openingLines(placed);
  return (
    <g className={ghost ? "opacity-70" : undefined}>
      <path d={pathOf(cut)} className={selected || ghost ? "fill-accent" : "fill-card"} />
      {lines.map((line, index) => (
        <path
          key={index}
          d={`M${f(line.a.x)} ${f(line.a.y)}L${f(line.b.x)} ${f(line.b.y)}`}
          className={cn("fill-none", opening.kind === "open" ? "stroke-muted-foreground/70" : "stroke-foreground")}
          strokeWidth={opening.kind === "sliding" ? 2.5 : 1.2}
          strokeDasharray={dashed ? "4 4" : undefined}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {leavesOf(placed).map((leaf, index) => {
        const sweep = cross(sub(leaf.tip, leaf.hinge), sub(leaf.latch, leaf.hinge)) > 0 ? 1 : 0;
        const r = f(leaf.radius);
        return (
          <g key={index} className="fill-none">
            <path d={`M${f(leaf.tip.x)} ${f(leaf.tip.y)}A${r} ${r} 0 0 ${sweep} ${f(leaf.latch.x)} ${f(leaf.latch.y)}`} className="stroke-muted-foreground/60" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            <path d={`M${f(leaf.hinge.x)} ${f(leaf.hinge.y)}L${f(leaf.tip.x)} ${f(leaf.tip.y)}`} className="stroke-foreground" strokeWidth={selected ? 3 : 2} vectorEffect="non-scaling-stroke" />
          </g>
        );
      })}
    </g>
  );
});

export const OpeningsLayer = memo(function OpeningsLayer({ drawing, selected = null, only, ghost = false }: { drawing: PlanDrawing; selected?: string | null; only?: string; ghost?: boolean }) {
  return (
    <>
      {placedOpenings(drawing).map((placed) => (only !== undefined && placed.opening.id !== only ? null : <OpeningShape key={placed.opening.id} placed={placed} selected={placed.opening.id === selected} ghost={ghost} />))}
    </>
  );
});

// ---------------------------------------------------------------------------
// Mecanismos
// ---------------------------------------------------------------------------

const outlines = new Map<string, string>();

/** Símbolo de un mecanismo, en metros y con el origen en la pared. */
export function symbolPath(block: string): string {
  let d = outlines.get(block);
  if (d === undefined) {
    const found = findLibraryBlock(block);
    outlines.set(block, (d = found ? blockSvg(found).paths.join("") : ""));
  }
  return d;
}

/** Color de un mecanismo: el de su circuito, o tinta si no va en ninguno (el cuadro, las tomas de teleco). */
export const pointStroke = (circuit: string | null): string => (circuit ? circuitColor(circuit) : "var(--foreground)");

interface SymbolProps {
  block: string;
  x: number;
  y: number;
  angle: number;
  stroke: string;
  scale: number;
  selected: boolean;
  faint: boolean;
}

const PointSymbol = memo(function PointSymbol({ block, x, y, angle, stroke, scale, selected, faint }: SymbolProps) {
  const found = findLibraryBlock(block);
  if (!found) return null;
  const { box } = blockSvg(found);
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  return (
    <g transform={`translate(${f(x)} ${f(y)}) rotate(${f(-angle)}) scale(${f(scale)})`} opacity={faint ? 0.35 : undefined}>
      {selected ? <circle cx={centre.x} cy={centre.y} r={Math.max(box.width, box.height) / 2 + 0.07} className="fill-accent stroke-foreground" strokeWidth={1.5} vectorEffect="non-scaling-stroke" /> : null}
      <path d={symbolPath(block)} fill="none" stroke={selected ? "var(--accent-foreground)" : stroke} strokeWidth={selected ? 2 : 1.6} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </g>
  );
});

export const PointsLayer = memo(function PointsLayer({ drawing, scale, selected = null, faint = false, only }: { drawing: PlanDrawing; scale: number; selected?: string | null; faint?: boolean; only?: string }) {
  const draw = (point: PlanDrawing["points"][number]) => {
    const spot = spotOf(drawing, point);
    if (!spot) return null;
    return (
      <PointSymbol
        key={point.id}
        block={point.block}
        x={spot.position.x}
        y={spot.position.y}
        angle={rotationOf(spot.facing)}
        stroke={pointStroke(circuitOf(drawing, point))}
        scale={scale}
        selected={point.id === selected}
        faint={faint}
      />
    );
  };
  const chosen = drawing.points.find((point) => point.id === selected);
  return (
    <>
      {drawing.points.map((point) => (point === chosen || (only !== undefined && point.id !== only) ? null : draw(point)))}
      {/* El elegido, encima de los demás */}
      {chosen ? draw(chosen) : null}
    </>
  );
});

// ---------------------------------------------------------------------------
// Rótulos
// ---------------------------------------------------------------------------

interface LabelSpot {
  p: Vec;
  /** Sitio libre a cada lado, en metros. */
  halfWidth: number;
  above: number;
  below: number;
}

const labelSpots = new WeakMap<DrawnRoom, LabelSpot>();

/** Lo que se puede avanzar desde `p` en esa dirección sin salir de la estancia. */
function reachFrom(vertices: ReadonlyArray<Vec>, p: Vec, axis: "x" | "y", sign: 1 | -1): number {
  const other = axis === "x" ? "y" : "x";
  let best = Infinity;
  vertices.forEach((a, index) => {
    const b = vertices[(index + 1) % vertices.length];
    if (a[other] > p[other] === b[other] > p[other]) return;
    const t = (p[other] - a[other]) / (b[other] - a[other]);
    const gap = (a[axis] + t * (b[axis] - a[axis]) - p[axis]) * sign;
    if (gap >= 0 && gap < best) best = gap;
  });
  return Number.isFinite(best) ? best : 0;
}

function labelSpotOf(room: DrawnRoom): LabelSpot {
  let spot = labelSpots.get(room);
  if (!spot) {
    const p = innerPoint(room.vertices);
    spot = {
      p,
      halfWidth: Math.min(reachFrom(room.vertices, p, "x", 1), reachFrom(room.vertices, p, "x", -1)),
      above: reachFrom(room.vertices, p, "y", -1),
      below: reachFrom(room.vertices, p, "y", 1),
    };
    labelSpots.set(room, spot);
  }
  return spot;
}

/** Ancho aproximado de un texto en Inter seminegrita, en píxeles. */
const textWidth = (text: string, size: number): number => text.length * size * 0.57;

/** «Dormitorio 2» en corto: «Dorm. 2». El número es lo que distingue a una de otra, así que se queda. */
export function shortName(text: string): string {
  const [first, ...rest] = text.split(/\s+/);
  if (rest.length === 0 || first.length <= 5) return text;
  return [`${first.slice(0, /[aeiouáéíóú]/i.test(first[3]) ? 3 : 4)}.`, ...rest].join(" ");
}

function fitText(text: string, room: number): { text: string; size: number } | null {
  for (const size of [12.5, 11, 10]) if (textWidth(text, size) <= room) return { text, size };
  const short = shortName(text);
  if (short !== text && textWidth(short, 10) <= room) return { text: short, size: textWidth(short, 11) <= room ? 11 : 10 };
  const letters = Math.floor(room / (10 * 0.57)) - 1;
  return letters >= 4 ? { text: `${text.slice(0, letters).trimEnd()}…`, size: 10 } : null;
}

/** Desplazamientos que se prueban para un rótulo, en píxeles: primero en su sitio y luego cada vez más lejos. */
const SHIFTS: ReadonlyArray<Vec> = [0, 7, 11, 15, 20, 26, 33, 41, 50, 60, 78].flatMap((dy) => [0, 7, 14, 24, 36, 48].flatMap((dx) => [-1, 1].flatMap((sx) => [1, -1].map((sy) => ({ x: dx * sx, y: dy * sy }))))).sort((a, b) => Math.hypot(a.x * 1.4, a.y) - Math.hypot(b.x * 1.4, b.y));

/** Algo que un rótulo no debe pisar, en píxeles del plano. */
export interface LabelObstacle {
  at: Vec;
  half: Vec;
  /** Lo que molesta pisarlo entero: 1, un símbolo. */
  weight: number;
}

/** Sitio del rótulo dentro de la estancia sin taparse con lo que hay dibujado; si no hay ninguno libre, el que menos tapa. */
function clearShift(room: DrawnRoom, p: Vec, k: number, half: Vec, obstacles: ReadonlyArray<LabelObstacle>): { shift: Vec; hits: number } {
  // Lo que se tapa de cada cosa, de 0 a 1, con un par de píxeles de aire: rozar una por el borde es mejor que ponerse encima de otra.
  const covered = (gap: number, reach: number, radius: number): number => Math.min(1, Math.max(0, reach + radius + 2 - Math.abs(gap)) / (2 * radius));
  const hits = (shift: Vec): number => obstacles.reduce((total, item) => total + item.weight * covered(item.at.x - p.x * k - shift.x, half.x, item.half.x) * covered(item.at.y - p.y * k - shift.y, half.y, item.half.y), 0);
  let best = { shift: SHIFTS[0], hits: hits(SHIFTS[0]) };
  for (const shift of SHIFTS) {
    if (best.hits === 0) break;
    const corners = [-1, 1].flatMap((sx) => [-1, 1].map((sy) => ({ x: p.x + (shift.x + sx * (half.x + 2)) / k, y: p.y + (shift.y + sy * (half.y + 2)) / k })));
    if (!corners.every((corner) => insidePolygon(room.vertices, corner))) continue;
    const found = hits(shift);
    if (found < best.hits) best = { shift, hits: found };
  }
  return best;
}

/** Un nombre que tapa más de medio símbolo, o que asoma por debajo de una medida, ni se lee ni deja leer: sale al acercarse. */
const MAX_COVERED = 0.5;
/** Un símbolo muy claro casi no molesta: el nombre se aparta si hay sitio, pero nunca deja de salir por él. */
const FAINT_WEIGHT = 0.02;

interface LabelsProps {
  rooms: ReadonlyArray<DrawnRoom>;
  /** Píxeles por metro. */
  k: number;
  /** Con la superficie debajo del nombre. */
  areas: boolean;
  /** Símbolos que no hay que tapar y lo que ocupan alrededor de su centro, en píxeles. */
  avoid?: ReadonlyArray<Vec>;
  radius?: number;
  /** Los símbolos van muy claros. */
  faint?: boolean;
  /** Lo que va por encima del plano y taparía los nombres. */
  over?: ReadonlyArray<LabelObstacle>;
}

/** Nombre y superficie de cada estancia, en píxeles. */
export const LabelsLayer = memo(function LabelsLayer({ rooms, k, areas, avoid = [], radius = 9, faint = false, over = [] }: LabelsProps) {
  return (
    <>
      {rooms.map((room) => {
        const { p, halfWidth, above, below } = labelSpotOf(room);
        const title = room.name.trim() || ROOM_KINDS[room.kind].name;
        const across = halfWidth * 2 * k;
        let name = fitText(title, across - 10);
        // En un pasillo estrecho, de pie.
        const standing = name?.text !== title && across >= 16 ? fitText(title, Math.min(above, below) * 2 * k - 10) : null;
        const turned = standing?.text === title;
        if (turned) name = standing;
        const [long, short] = turned ? [Math.min(above, below) * 2 * k, across] : [across, (above + below) * k];
        const area = `${formatNumber(roomArea(room), 1)} m²`;
        const showArea = areas && long - 8 >= textWidth(area, 10.5) && short > (name ? 34 : 18);
        if (!name && !showArea) return null;
        const halfOf = (size: number) => {
          const half = { x: Math.max(name ? textWidth(name.text, size) : 0, showArea ? textWidth(area, 10.5) : 0) / 2, y: name && showArea ? 14 : size * 0.45 };
          return turned ? { x: half.y, y: half.x } : half;
        };
        const obstacles = [...avoid.filter((spot) => insidePolygon(room.vertices, spot)).map((spot): LabelObstacle => ({ at: { x: spot.x * k, y: spot.y * k }, half: { x: radius, y: radius }, weight: faint ? FAINT_WEIGHT : 1 })), ...over];
        let spot = clearShift(room, p, k, halfOf(name?.size ?? 10), obstacles);
        // Entre muchos símbolos, en pequeño.
        if (!faint && name && name.size > 10 && spot.hits > 0) {
          name = { ...name, size: 10 };
          spot = clearShift(room, p, k, halfOf(10), obstacles);
        }
        if (spot.hits > MAX_COVERED) return null;
        const { shift } = spot;
        return (
          <g key={room.id} transform={`translate(${f(p.x * k + shift.x)} ${f(p.y * k + shift.y)})${turned ? " rotate(-90)" : ""}`} textAnchor="middle" className="stroke-card" strokeWidth={3} strokeLinejoin="round" style={{ paintOrder: "stroke" }}>
            {name ? (
              <text y={showArea ? -1 : 4} fontSize={name.size} className="fill-foreground font-sans font-semibold">
                {name.text}
              </text>
            ) : null}
            {showArea ? (
              <text y={name ? 13 : 4} fontSize={10.5} className="fill-muted-foreground font-mono">
                {area}
              </text>
            ) : null}
          </g>
        );
      })}
    </>
  );
});

// ---------------------------------------------------------------------------
// Miniatura
// ---------------------------------------------------------------------------

/** Por debajo de esto los mecanismos son manchas: solo se dibuja la planta. */
const THUMBNAIL_POINTS_PX = 100;

/** El plano entero, pequeño y sin rótulos. `pixels`: lo que mide de ancho en pantalla, más o menos. */
export const PlanThumbnail = memo(function PlanThumbnail({ drawing, pixels = 180, className }: { drawing: PlanDrawing; pixels?: number; className?: string }) {
  const points = outlineOf(drawing).flatMap((loop) => loop.points);
  if (points.length === 0) return null;
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  const [minX, minY] = [Math.min(...xs) - 0.15, Math.min(...ys) - 0.15];
  const [width, height] = [Math.max(...xs) + 0.15 - minX, Math.max(...ys) + 0.15 - minY];
  return (
    <svg viewBox={`${f(minX)} ${f(minY)} ${f(width)} ${f(height)}`} className={className} aria-hidden focusable="false">
      <WallsLayer drawing={drawing} />
      <FloorsLayer rooms={drawing.rooms} selected={null} />
      <OpeningsLayer drawing={drawing} />
      {pixels >= THUMBNAIL_POINTS_PX ? <PointsLayer drawing={drawing} scale={Math.min(2, Math.max(1, 7 / ((SYMBOL_M * pixels) / width)))} /> : null}
    </svg>
  );
});
