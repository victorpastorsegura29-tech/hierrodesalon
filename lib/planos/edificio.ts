// Medición sobre plano de un edificio entero: una o varias plantas, en uno o
// varios archivos DXF, con viviendas, locales, oficinas, garaje y zonas comunes.
//
// Recorrido:
//   1. Leer cada archivo y separar sus plantas (`plantas.ts`).
//   2. Leer cada planta: estancias y puntos (`analizar.ts`, el mismo lector que
//      para una vivienda suelta).
//   3. Ordenar las plantas por su título, darles altura y superponerlas.
//   4. Separar las unidades de cada planta (`unidades.ts`) y juntar las que
//      siguen en otra planta (dúplex, unifamiliar).
//   5. Cablear cada unidad desde su cuadro (`cableado.ts`).
//   6. Derivaciones individuales y línea general de alimentación (`enlace.ts`).
//   7. Telecomunicaciones, como un modelo aparte (`teleco.ts`).
//
// Un archivo con una sola vivienda da exactamente lo mismo que `analyzePlan`.

import type { CalcWarning } from "@/lib/calc/tipos";
import { formatNumber } from "@/lib/formato";
import {
  OCCUPANCY_M2_PER_PERSON,
  PUBLIC_CONCURRENCE_ANY_OCCUPANCY_WORDS,
  PUBLIC_CONCURRENCE_OCCUPANCY,
  PUBLIC_CONCURRENCE_PARKING_VEHICLES,
} from "@/lib/normativa/edificios";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import {
  countOf,
  dwellingSummary,
  finishFloorAnalysis,
  missingCircuitWarnings,
  preparePlan,
  readFloor,
  resolvePlanOptions,
  totalsOf,
  usefulAreaOf,
  wireFloor,
  type FloorReading,
  type PlanAnalysis,
  type PlanCircuit,
  type PlanPoint,
  type PlanTotals,
  type PreparedPlan,
} from "./analizar";
import { applyFloorEdits, type FloorEdits } from "./correcciones";
import { memberKey, wireUnit, type PremisesCriteria, type UnitCircuit, type UnitMember, type WiringFloor } from "./cableado";
import { CIRCUIT_BY_KIND, normalizeName, type PointKind } from "./clasificar";
import type { Segment } from "./aplanar";
import type { DxfDocument, Point2 } from "./dxf";
import { roomAt, roomNameOf } from "./estancias";
import { calculateLinks, DEFAULT_LINK_OPTIONS, type BuildingLinks, type LinkOptions } from "./enlace";
import { DEFAULT_FLOOR_HEIGHT_M, DEFAULT_TELECOM_HEIGHTS_M, PREMISES_CIRCUITS, type PlanOptions, type PlanUnit } from "./parametros";
import { alignWalls, findFloorCandidates, floorNameOf, floorTitleFromFileName, singleFloorRegion, TOP_RANKS, type FloorCandidate, type FloorTitle } from "./plantas";
import { classifyBuildingSymbol, isEmergencySymbol, isMetersPanel, type BuildingSymbolKind } from "./simbolos-edificio";
import { calculateTelecom, type TelecomModel } from "./teleco";
import { classifyUnitText, detectFloorUnits, guessUnitType, UNIT_TYPE_NAMES, type FloorUnitDraft, type FloorUnits, type RoomLink, type UnitType } from "./unidades";

// ---------------------------------------------------------------------------
// Opciones
// ---------------------------------------------------------------------------

export interface BuildingFile {
  /** Nombre del archivo (sirve para deducir la planta si el archivo solo trae una). */
  name: string;
  source: string | DxfDocument;
}

/** Cambios a mano en una planta. */
export interface FloorSettings {
  name?: string;
  /** Orden de abajo arriba: sótanos negativos, baja 0, primera 1... */
  rank?: number;
  /** Veces que se repite (planta tipo). */
  repeat?: number;
  /** Altura libre de suelo a techo, en metros. */
  clearHeightM?: number;
  /** Altura de suelo a suelo, en metros. */
  heightM?: number;
}

/** Cambios a mano en una unidad. */
export interface UnitSettings {
  type?: UnitType;
  name?: string;
  publicConcurrence?: boolean;
}

export interface BuildingOptions {
  /** Opciones de lectura y medición (las mismas que en una vivienda). */
  plan: PlanOptions;
  /** Altura de suelo a suelo de todas las plantas, en metros (criterio). */
  floorHeightM: number;
  floors: Record<string, FloorSettings>;
  units: Record<string, UnitSettings>;
  premises: PremisesCriteria;
  link: LinkOptions;
  telecomHeightsM: { pau: number; outlet: number };
  /** Correcciones a mano de cada planta, por su clave («0.1»). */
  edits: Record<string, FloorEdits>;
}

export interface BuildingOptionsInput {
  plan?: Partial<PlanOptions>;
  floorHeightM?: number;
  floors?: Record<string, FloorSettings>;
  units?: Record<string, UnitSettings>;
  premises?: Partial<PremisesCriteria>;
  link?: Partial<LinkOptions>;
  telecomHeightsM?: Partial<BuildingOptions["telecomHeightsM"]>;
  edits?: Record<string, FloorEdits>;
}

export const DEFAULT_PREMISES_CRITERIA: PremisesCriteria = {
  maxLighting: PREMISES_CIRCUITS.lighting.maxPoints ?? 30,
  maxSockets: PREMISES_CIRCUITS.sockets.maxPoints ?? 20,
};

export function resolveBuildingOptions(input: BuildingOptionsInput = {}): BuildingOptions {
  return {
    plan: resolvePlanOptions(input.plan ?? {}),
    floorHeightM: input.floorHeightM ?? DEFAULT_FLOOR_HEIGHT_M,
    floors: input.floors ?? {},
    units: input.units ?? {},
    premises: { ...DEFAULT_PREMISES_CRITERIA, ...input.premises },
    link: { ...DEFAULT_LINK_OPTIONS, ...input.link },
    telecomHeightsM: { ...DEFAULT_TELECOM_HEIGHTS_M, ...input.telecomHeightsM },
    edits: input.edits ?? {},
  };
}

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

/** Símbolo de edificio encontrado en una planta (contadores, CGP, recintos de teleco). */
export interface BuildingSymbol {
  kind: BuildingSymbolKind;
  /** Posición en la planta, en metros. */
  position: Point2;
  /** De dónde sale: un bloque, un rótulo de estancia o un cuadro con ese nombre. */
  source: "block" | "room" | "panel";
}

export interface BuildingFloor {
  /** Clave estable: archivo y número de dibujo dentro del archivo («0.1»). */
  key: string;
  name: string;
  /** Título leído en el plano o en el nombre del archivo, o `null`. */
  title: string | null;
  /** Orden de abajo arriba (0 = la de más abajo). */
  order: number;
  rank: number;
  /** Veces que se repite (planta tipo). */
  repeat: number;
  /** Cota del suelo de la primera copia, en metros (la planta baja en 0). */
  elevationM: number;
  /** Altura de suelo a suelo. */
  heightM: number;
  clearHeightM: number;
  /** Lo que se suma a las coordenadas de la planta para ponerla en su sitio del edificio. */
  offset: Point2;
  /** `false` si no se ha encontrado cómo superponerla a la de abajo (se ha centrado). */
  aligned: boolean;
  fileIndex: number;
  /** Medición de la planta: sus estancias, puntos y la parte de cada circuito que va por ella. */
  analysis: PlanAnalysis;
  /** Unidad a la que pertenece cada estancia (por número de estancia). */
  roomUnits: Record<number, string>;
  /** Unidades que tienen algo en esta planta. */
  unitKeys: string[];
  symbols: BuildingSymbol[];
  /** Puertas entre estancias (para el modelo y para comprobar). */
  links: RoomLink[];
  /** Estancias que son patinillo o canaladura de instalaciones. */
  shaftRooms: number[];
}

export interface BuildingUnit {
  key: string;
  name: string;
  type: UnitType;
  /** De dónde sale el tipo: de un rótulo, deducido o elegido a mano. */
  typeSource: "label" | "guessed" | "manual";
  /** Estancias en cada planta y puerta por la que se entra (desde las zonas comunes o la calle), si se ha encontrado. */
  parts: Array<{ floorKey: string; rooms: number[]; entrance: Segment | null }>;
  /** Cuadro principal: planta y número de punto, o `null` si no hay. */
  panel: { floorKey: string; pointId: number } | null;
  /** Todos los cuadros que tiene. */
  panels: Array<{ floorKey: string; pointId: number }>;
  areaM2: number;
  /** Parte de la superficie que es garaje (un garaje sin cuadro propio va con las zonas comunes). */
  garageAreaM2: number;
  /** Ocupación según la ITC-BT-28 (locales y oficinas), o `null`. */
  occupancy: number | null;
  publicConcurrence: boolean;
  /** Por qué es (o no) de pública concurrencia: por su ocupación, por su uso (bar, hotel...), marcado a mano o nada. */
  publicConcurrenceSource: "occupancy" | "use" | "manual" | "none";
  /** Circuitos de la unidad (por su nombre). */
  circuitIds: string[];
  /** En viviendas: circuitos mínimos y grado de electrificación (ITC-BT-25). */
  dwelling: PlanAnalysis["dwelling"];
  /** Veces que se repite (unidades de una planta tipo). */
  copies: number;
  /** Puntos de cada tipo. */
  counts: Partial<Record<PointKind, number>>;
  warnings: CalcWarning[];
}

/** Circuito entero, con las plantas por las que pasa. */
export interface BuildingCircuit extends PlanCircuit {
  unitKey: string;
  floorKeys: string[];
  panelFloorKey: string;
}

export interface BuildingAnalysis {
  files: Array<{ name: string; unit: PlanUnit; unitSource: PlanAnalysis["unitSource"]; floors: number }>;
  /** Plantas de abajo arriba. */
  floors: BuildingFloor[];
  units: BuildingUnit[];
  circuits: BuildingCircuit[];
  /** Derivaciones individuales, LGA y previsión de cargas. */
  links: BuildingLinks;
  /** Modelo de telecomunicaciones. */
  telecom: TelecomModel;
  /** Material de los circuitos de todo el edificio (plantas tipo multiplicadas). */
  totals: PlanTotals;
  warnings: CalcWarning[];
  /** `true` si es un plano de una sola vivienda: la medición es la de siempre. */
  single: boolean;
  options: BuildingOptions;
  normativeVersion: string;
}

// ---------------------------------------------------------------------------
// Estado interno
// ---------------------------------------------------------------------------

interface FloorState {
  key: string;
  fileIndex: number;
  prepared: PreparedPlan;
  candidate: FloorCandidate | null;
  reading: FloorReading;
  title: Omit<FloorTitle, "position" | "text"> & { text: string | null };
  readingIndex: number;
  units: FloorUnits;
  symbols: BuildingSymbol[];
  // Orden y posición
  rank: number;
  name: string;
  repeat: number;
  order: number;
  elevationM: number;
  heightM: number;
  clearHeightM: number;
  offset: Point2;
  aligned: boolean;
  wiring: WiringFloor;
}

interface UnitState {
  key: string;
  common: boolean;
  parts: Array<{ floor: FloorState; draft: FloorUnitDraft }>;
}

function boxOverlap(a: { minX: number; minY: number; maxX: number; maxY: number }, b: { minX: number; minY: number; maxX: number; maxY: number }): number {
  const width = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const height = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
  return width > 0 && height > 0 ? width * height : 0;
}

function boxArea(box: { minX: number; minY: number; maxX: number; maxY: number }): number {
  return Math.max(0, box.maxX - box.minX) * Math.max(0, box.maxY - box.minY);
}

function shifted(box: { minX: number; minY: number; maxX: number; maxY: number }, offset: Point2) {
  return { minX: box.minX + offset.x, minY: box.minY + offset.y, maxX: box.maxX + offset.x, maxY: box.maxY + offset.y };
}

/** Lo mínimo entre el techo de una planta y el suelo de la de arriba (forjado), en metros. Criterio de la herramienta. */
const FLOOR_SLAB_MIN_M = 0.1;

/** Nombres de nivel que no son un número (ático, sobreático, bajo cubierta, cubierta). */
const NAMED_TOP_RANKS: ReadonlySet<number> = new Set(Object.values(TOP_RANKS));

/** Nombre corto de la planta para nombrar sus viviendas: «1º», «Bajo», «Ático», «S1». */
function floorShortName(floor: FloorState): string {
  const rank = floor.rank;
  if (floor.title.typical) return "Tipo ";
  if (rank === 0) return "Bajo ";
  // Una planta sin título dibujada después del ático queda entre dos niveles: se usa su nombre.
  if (rank >= 1000) return NAMED_TOP_RANKS.has(rank) ? `${floorNameOf(rank)} ` : `${floor.name} `;
  if (rank < 0) return rank === -0.5 ? "Semisótano " : `S${-Math.round(rank)} `;
  if (Number.isInteger(rank)) return `${rank}º`;
  return `${floor.name} `;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Rótulo de un local que es de pública concurrencia sea cual sea su ocupación (bar, hotel...). ITC-BT-28, apdo. 1. */
export const ANY_OCCUPANCY_USE = new RegExp(
  `\\b(${PUBLIC_CONCURRENCE_ANY_OCCUPANCY_WORDS.map((words) => words.split(" ").map((word) => `${word}(es|s)?`).join(" ")).join("|")})\\b`,
);

/**
 * ¿Hay señales claras de que una planta suelta tiene varias unidades? Rótulos
 * de zona común que solo tiene un edificio (rellano, portal, contadores...),
 * un local o una oficina que no es una habitación más de una casa, dos nombres
 * de vivienda distintos o dos unidades con cocina. Sin ellas, el plano se lee
 * como una vivienda (igual que siempre), aunque tenga un garaje, un subcuadro,
 * un ascensor, un cuarto de instalaciones o una habitación rotulada «oficina».
 */
function hasSeveralUnits(units: FloorUnits): boolean {
  if (units.buildingCommonRooms.length > 0) return true;
  const draftOf = (room: number) => units.units.find((draft) => draft.rooms.includes(room));
  const premises = units.unitLabels.filter((label) => label.type === "premises" || label.type === "office");
  if (premises.some((label) => (draftOf(label.room)?.bedrooms ?? 0) === 0)) return true;
  const names = new Set(units.unitLabels.filter((label) => label.type === "dwelling" && label.name).map((label) => label.name!.toLowerCase()));
  if (names.size >= 2) return true;
  return units.units.filter((unit) => !unit.common && unit.kitchen).length >= 2;
}

/** Junta toda la planta en una sola vivienda. */
function asSingleDwelling(units: FloorUnits, reading: FloorReading): FloorUnits {
  const rooms = reading.floor.rooms.map((room) => room.id);
  if (rooms.length === 0) return { ...units, units: [] };
  const drafts = units.units;
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const draft of drafts) {
    box.minX = Math.min(box.minX, draft.box.minX);
    box.minY = Math.min(box.minY, draft.box.minY);
    box.maxX = Math.max(box.maxX, draft.box.maxX);
    box.maxY = Math.max(box.maxY, draft.box.maxY);
  }
  const main = drafts.find((draft) => draft.panels.length > 0) ?? drafts[0];
  const single: FloorUnitDraft = {
    rooms,
    panels: drafts.flatMap((draft) => draft.panels),
    points: drafts.flatMap((draft) => draft.points),
    common: false,
    labeledType: "dwelling",
    labeledName: drafts.map((draft) => draft.labeledName).find((name) => name !== null) ?? null,
    kitchen: drafts.some((draft) => draft.kitchen),
    bathroom: drafts.some((draft) => draft.bathroom),
    bedrooms: drafts.reduce((sum, draft) => sum + draft.bedrooms, 0),
    areaM2: usefulAreaOf(reading),
    box: Number.isFinite(box.minX) ? box : { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    streetDoor: drafts.some((draft) => draft.streetDoor),
    commonDoor: false,
    entrance: main?.entrance ?? null,
  };
  return { ...units, units: [single], notes: [] };
}

/**
 * En un edificio, el rótulo de una unidad («OFICINA BAJO», «LOCAL 1») no es el
 * nombre de la estancia en la que está escrito: si la estancia tiene además su
 * propio rótulo («SALA DE REUNIONES»), se llama solo por ese.
 */
function renameUnitLabelRooms(reading: FloorReading): void {
  for (const room of reading.floor.rooms) {
    if (room.labels.length < 2) continue;
    const own = room.labels.filter((label) => !classifyUnitText(label.text).names);
    if (own.length === 0 || own.length === room.labels.length) continue;
    const name = roomNameOf(own);
    if (name === room.name) continue;
    room.name = name;
    for (const point of reading.points) if (point.roomId === room.id) point.roomName = name;
  }
}

/** Recuadro de una estancia en coordenadas del edificio. */
function roomBox(floor: FloorState, room: number) {
  const item = floor.reading.floor.rooms[room - 1];
  return shifted({ minX: item.min.x, minY: item.min.y, maxX: item.max.x, maxY: item.max.y }, floor.offset);
}

/**
 * Una escalera que está encima o debajo de la escalera común de la planta de
 * al lado también es común, aunque en su planta no dé a ninguna otra zona común
 * (el último tramo que llega al ático, por ejemplo). Se repite hasta que no
 * cambia nada, para que suba y baje por todo el edificio.
 */
function linkStairs(floors: FloorState[]) {
  const forced = new Map<FloorState, Set<number>>(floors.map((floor) => [floor, new Set<number>()]));
  const commonStairs = (floor: FloorState): number[] => {
    const common = new Set(floor.units.units.filter((unit) => unit.common).flatMap((unit) => unit.rooms));
    return floor.units.stairRooms.filter((room) => common.has(room));
  };
  for (let pass = 0; pass < floors.length; pass++) {
    let changed = false;
    for (const floor of floors) {
      const mine = forced.get(floor)!;
      const already = new Set(commonStairs(floor));
      let added = false;
      for (const room of floor.units.stairRooms) {
        if (already.has(room) || mine.has(room)) continue;
        const box = roomBox(floor, room);
        const stacked = floors.some(
          (other) =>
            Math.abs(other.order - floor.order) === 1 &&
            commonStairs(other).some((id) => {
              const otherBox = roomBox(other, id);
              return boxOverlap(box, otherBox) >= STAIR_OVERLAP_SHARE * Math.min(boxArea(box), boxArea(otherBox));
            }),
        );
        if (stacked) {
          mine.add(room);
          added = true;
        }
      }
      if (added) {
        floor.units = detectFloorUnits(floor.reading, mine);
        changed = true;
      }
    }
    if (!changed) break;
  }
}

/** Parte de la escalera que tiene que coincidir con la de la planta de al lado (criterio). */
const STAIR_OVERLAP_SHARE = 0.6;

// ---------------------------------------------------------------------------
// Análisis
// ---------------------------------------------------------------------------

/**
 * Analiza uno o varios DXF como un edificio. Lanza `DxfError` si algún archivo
 * no se puede leer (con el nombre del archivo en el mensaje).
 */
export function analyzeBuilding(files: BuildingFile[], input: BuildingOptionsInput = {}): BuildingAnalysis {
  const options = resolveBuildingOptions(input);
  const warnings: CalcWarning[] = [];
  if (files.length === 0) throw new Error("No hay ningún archivo que leer.");

  // ----- 1 y 2. Archivos y plantas -----
  const floors: FloorState[] = [];
  const fileInfo: BuildingAnalysis["files"] = [];
  let readingIndex = 0;
  files.forEach((file, fileIndex) => {
    let prepared: PreparedPlan;
    try {
      prepared = preparePlan(file.source, options.plan);
    } catch (error) {
      if (files.length > 1 && error instanceof Error) error.message = `${file.name}: ${error.message}`;
      throw error;
    }
    const candidates = findFloorCandidates(prepared);
    const fromName = files.length > 1 ? floorTitleFromFileName(file.name) : null;
    const add = (candidate: FloorCandidate | null, index: number, read: FloorReading) => {
      // Las correcciones a mano, antes de nada: cuentan para las unidades, los circuitos y la teleco.
      const reading = applyFloorEdits(read, options.edits[`${fileIndex}.${index}`], options.plan);
      const title = candidate?.title ?? null;
      const fallback = candidates.length <= 1 ? fromName : null;
      floors.push({
        key: `${fileIndex}.${index}`,
        fileIndex,
        prepared,
        candidate,
        reading,
        title: title
          ? { text: title.text, name: title.name, rank: title.rank, typical: title.typical, repeat: title.repeat }
          : fallback
            ? { ...fallback, text: file.name }
            : { text: null, name: "", rank: null, typical: false, repeat: 1 },
        readingIndex: readingIndex++,
        units: { units: [], links: [], metersRooms: [], telecomRooms: [], shaftRooms: [], strongCommonRooms: [], buildingCommonRooms: [], stairRooms: [], unitLabels: [], notes: [] },
        symbols: [],
        rank: 0,
        name: "",
        repeat: 1,
        order: 0,
        elevationM: 0,
        heightM: options.floorHeightM,
        clearHeightM: options.plan.ceilingHeightM,
        offset: { x: 0, y: 0 },
        aligned: true,
        wiring: null as unknown as WiringFloor,
      });
    };
    if (candidates.length <= 1) {
      const region = candidates[0] ? singleFloorRegion(prepared, candidates[0]) : null;
      const reading = readFloor(prepared, region);
      if (region) {
        reading.warnings.push({
          code: "far-pieces",
          message: "Hay líneas sueltas muy lejos de la planta y no se han tenido en cuenta. Si alguna es parte de ella, acércala en tu programa de CAD y sube el archivo otra vez.",
        });
      }
      add(candidates[0] ?? null, 0, reading);
      // Con un solo dibujo, la región es todo el archivo (como en una vivienda suelta).
      floors[floors.length - 1].candidate = null;
      if (candidates[0]?.title && !floors[floors.length - 1].title.text) {
        const title = candidates[0].title;
        floors[floors.length - 1].title = { text: title.text, name: title.name, rank: title.rank, typical: title.typical, repeat: title.repeat };
      }
    } else {
      const nearest = (point: Point2): number => {
        let best = 0;
        let bestGap = Infinity;
        candidates.forEach((candidate, index) => {
          const dx = Math.max(0, candidate.box.minX - point.x, point.x - candidate.box.maxX);
          const dy = Math.max(0, candidate.box.minY - point.y, point.y - candidate.box.maxY);
          const gap = dx * dx + dy * dy;
          if (gap < bestGap) {
            bestGap = gap;
            best = index;
          }
        });
        return best;
      };
      const titleTexts = new Set(candidates.map((candidate) => candidate.titleText).filter((index) => index >= 0));
      candidates.forEach((candidate, index) => {
        const reading = readFloor(prepared, candidate.region, { belongs: (point) => nearest(point) === index, skipTexts: titleTexts });
        add(candidate, index, reading);
      });
    }
    fileInfo.push({ name: file.name, unit: prepared.unit, unitSource: prepared.unitSource, floors: Math.max(1, candidates.length) });
  });

  // Dibujos sin estancias ni puntos (un detalle, una sección suelta) no son plantas.
  const empty = floors.filter((floor) => floor.reading.floor.rooms.length === 0 && floor.reading.points.length === 0);
  // Tampoco un dibujo sin puntos ni título de planta junto a otro del mismo
  // archivo que sí tiene puntos: un alzado, una sección o un detalle dibujados
  // en la capa de muros, cuyos recuadros se leen como estancias.
  const withPoints = new Set(floors.filter((floor) => floor.reading.points.length > 0).map((floor) => floor.fileIndex));
  const drawings = floors.filter(
    (floor) => !empty.includes(floor) && floor.reading.points.length === 0 && floor.title.text === null && floor.candidate !== null && withPoints.has(floor.fileIndex),
  );
  if (empty.length > 0 && empty.length < floors.length) {
    for (const floor of empty) floors.splice(floors.indexOf(floor), 1);
    warnings.push({
      code: "drawings-ignored",
      message: `${countOf(empty.length, "dibujo del archivo no tiene", "dibujos del archivo no tienen")} estancias ni puntos y no se ${empty.length === 1 ? "ha" : "han"} tomado como planta.`,
    });
  }
  if (drawings.length > 0) {
    for (const floor of drawings) floors.splice(floors.indexOf(floor), 1);
    warnings.push({
      code: "drawings-ignored",
      message: `${countOf(drawings.length, "dibujo del archivo no tiene", "dibujos del archivo no tienen")} puntos eléctricos ni título de planta (será un alzado, una sección o un detalle) y no se ${drawings.length === 1 ? "ha" : "han"} tomado como planta. Si es una planta, ponle su título («PLANTA 1ª») o dibuja sus puntos.`,
    });
  }

  // ----- 3. Orden, nombre y altura -----
  const titled = floors.filter((floor) => floor.title.rank !== null || floor.title.typical);
  const anyTitle = floors.some((floor) => floor.title.text !== null);
  const numbered = floors.map((floor) => floor.title.rank).filter((rank): rank is number => rank !== null && rank >= 0 && rank < 1000);
  for (const floor of floors) {
    const settings = options.floors[floor.key] ?? {};
    let rank: number;
    if (settings.rank !== undefined) rank = settings.rank;
    else if (floor.title.rank !== null) rank = floor.title.rank;
    else if (floor.title.typical) rank = (numbered.length > 0 ? Math.max(...numbered) : 0) + 1;
    else if (!anyTitle) rank = floor.readingIndex;
    else {
      // Sin título entre plantas con título: se coloca según el orden del dibujo.
      const before = titled.filter((other) => other.readingIndex < floor.readingIndex).sort((a, b) => b.readingIndex - a.readingIndex)[0];
      const after = titled.filter((other) => other.readingIndex > floor.readingIndex).sort((a, b) => a.readingIndex - b.readingIndex)[0];
      const rankOf = (other: FloorState) => other.title.rank ?? (numbered.length > 0 ? Math.max(...numbered) : 0) + 1;
      if (before) rank = rankOf(before) + (floor.readingIndex - before.readingIndex) * 0.01;
      else if (after) rank = rankOf(after) - (after.readingIndex - floor.readingIndex) * 0.01;
      else rank = floor.readingIndex;
    }
    floor.rank = rank;
    floor.repeat = Math.max(1, Math.round(settings.repeat ?? floor.title.repeat ?? 1));
    floor.heightM = settings.heightM ?? options.floorHeightM;
    floor.clearHeightM = settings.clearHeightM ?? options.plan.ceilingHeightM;
    // El techo no puede quedar por encima del suelo de la planta de arriba.
    const maxClear = floor.heightM - FLOOR_SLAB_MIN_M;
    if (floors.length > 1 && floor.clearHeightM > maxClear + 1e-9) {
      warnings.push({
        code: "clear-height-above-floor",
        message: `La altura libre (${formatNumber(floor.clearHeightM, 2)} m) no cabe en la altura de suelo a suelo (${formatNumber(floor.heightM, 2)} m): se usa ${formatNumber(maxClear, 2)} m. Revisa las alturas de la planta.`,
      });
      floor.clearHeightM = maxClear;
    }
    // Los puntos de luz van al techo de su planta, que puede tener otra altura libre.
    for (const point of floor.reading.points) if (point.kind === "light") point.heightM = floor.clearHeightM;
  }
  floors.sort((a, b) => a.rank - b.rank || a.readingIndex - b.readingIndex);
  floors.forEach((floor, order) => {
    floor.order = order;
    const settings = options.floors[floor.key] ?? {};
    if (settings.name) floor.name = settings.name;
    else if (floor.title.text !== null && (floor.title.rank !== null || floor.title.typical)) floor.name = floor.title.name;
    else if (!anyTitle && floors.length > 1) floor.name = floorNameOf(floor.rank);
    else if (floors.length === 1) floor.name = floor.title.text !== null && floor.title.name ? floor.title.name : "Planta";
    else floor.name = `Planta sin título ${order + 1}`;
  });
  if (anyTitle && floors.some((floor) => floor.title.text === null)) {
    warnings.push({
      code: "floor-without-title",
      message: "Alguna planta no tiene título: se ha colocado según su posición en el dibujo. Revisa el orden de las plantas.",
    });
  }
  if (!anyTitle && floors.length > 1) {
    warnings.push({
      code: "floors-order-guessed",
      message: "Las plantas no tienen título: se han ordenado como están en el dibujo (la primera es la planta baja). Cambia el orden o el nombre si no es así.",
    });
  }
  // Cotas: la planta baja (o la primera que no es sótano) en 0.
  const ground = Math.max(0, floors.findIndex((floor) => floor.rank >= 0));
  const groundIndex = floors.some((floor) => floor.rank >= 0) ? ground : floors.length;
  for (let index = groundIndex; index < floors.length; index++) {
    floors[index].elevationM = index === groundIndex ? 0 : floors[index - 1].elevationM + floors[index - 1].heightM * floors[index - 1].repeat;
  }
  for (let index = groundIndex - 1; index >= 0; index--) {
    const next = index + 1 < floors.length ? floors[index + 1].elevationM : 0;
    floors[index].elevationM = next - floors[index].heightM * floors[index].repeat;
  }

  // ----- Superponer las plantas -----
  if (floors.length > 1) {
    const reference = Math.min(groundIndex, floors.length - 1);
    const wallsOf = (floor: FloorState) => floor.reading.walls.map((wall) => ({ a: { x: wall.a.x + floor.offset.x, y: wall.a.y + floor.offset.y }, b: { x: wall.b.x + floor.offset.x, y: wall.b.y + floor.offset.y } }));
    const align = (floor: FloorState, neighbour: FloorState) => {
      let result = alignWalls(wallsOf(neighbour), floor.reading.walls);
      if (!result.matched && neighbour !== floors[reference]) {
        const second = alignWalls(wallsOf(floors[reference]), floor.reading.walls);
        if (second.matched) result = second;
      }
      floor.offset = result.offset;
      floor.aligned = result.matched;
    };
    for (let index = reference + 1; index < floors.length; index++) align(floors[index], floors[index - 1]);
    for (let index = reference - 1; index >= 0; index--) align(floors[index], floors[index + 1]);
    const loose = floors.filter((floor) => !floor.aligned);
    if (loose.length > 0) {
      warnings.push({
        code: "floors-not-aligned",
        message: `No se ha encontrado cómo superponer ${loose.map((floor) => floor.name).join(", ")} con la planta de abajo (no coinciden sus muros): se ${loose.length === 1 ? "ha" : "han"} centrado. Las subidas entre plantas pueden no estar en su sitio.`,
      });
    }
  }
  for (const floor of floors) {
    floor.wiring = {
      key: floor.key,
      reading: floor.reading,
      elevationM: floor.elevationM,
      clearHeightM: floor.clearHeightM,
      offset: floor.offset,
      repeat: floor.repeat,
      heightM: floor.heightM,
    };
  }

  // ----- Símbolos de edificio -----
  // Un plano suelto sin señales de tener varias unidades se lee como siempre: no se toca ninguno de sus puntos.
  const looseDwelling = floors.length === 1 && !hasSeveralUnits(detectFloorUnits(floors[0].reading));
  for (const floor of floors) {
    const { plan } = floor.prepared;
    const inThisFloor = (point: Point2): boolean => {
      if (!floor.candidate) return true;
      const region = floor.candidate.region;
      if (point.x < region.minX || point.x > region.maxX || point.y < region.minY || point.y > region.maxY) return false;
      // Lo que cae entre dos plantas es de la más cercana.
      const box = floor.candidate.box;
      const own = Math.hypot(Math.max(0, box.minX - point.x, point.x - box.maxX), Math.max(0, box.minY - point.y, point.y - box.maxY));
      return floors.every((other) => {
        if (other === floor || other.fileIndex !== floor.fileIndex || !other.candidate) return true;
        const b = other.candidate.box;
        return Math.hypot(Math.max(0, b.minX - point.x, point.x - b.maxX), Math.max(0, b.minY - point.y, point.y - b.maxY)) >= own;
      });
    };
    plan.inserts.forEach((insert, index) => {
      if (insert.parent >= 0 && floor.prepared.insertRole[insert.parent] === "symbol") return;
      if (floor.prepared.symbolKind.has(index) && floor.prepared.symbolKind.get(index)!.kind !== "ignored") return;
      const kind = classifyBuildingSymbol(insert.name, insert.layer, insert.attributes);
      if (kind && inThisFloor(insert.position)) floor.symbols.push({ kind, position: insert.position, source: "block" });
    });
    if (looseDwelling) continue;
    // Puntos que en realidad son símbolos de edificio: la centralización dibujada como un cuadro
    // o en la capa de enchufes, los recintos de telecomunicaciones en la capa de teleco...
    floor.reading.points.forEach((point, index) => {
      if (point.kind === "ignored") return;
      const insert = floor.reading.pointInserts[index];
      const item = insert >= 0 ? plan.inserts[insert] : null;
      if (!item) return;
      const kind = classifyBuildingSymbol(item.name, item.layer, item.attributes) ?? (point.kind === "panel" && isMetersPanel(item.name, item.layer, item.attributes) ? "meters" : null);
      if (!kind) return;
      floor.symbols.push({ kind, position: point.position, source: point.kind === "panel" ? "panel" : "block" });
      point.kind = "ignored";
    });
  }

  // ----- 4. Unidades -----
  for (const floor of floors) {
    floor.units = detectFloorUnits(floor.reading);
    if (looseDwelling) floor.units = asSingleDwelling(floor.units, floor.reading);
    else renameUnitLabelRooms(floor.reading);
  }
  if (floors.length > 1) linkStairs(floors);
  for (const floor of floors) {
    const rooms = floor.reading.floor.rooms;
    for (const room of floor.units.metersRooms) {
      if (!floor.symbols.some((symbol) => symbol.kind === "meters")) floor.symbols.push({ kind: "meters", position: rooms[room - 1].center, source: "room" });
    }
    for (const { room, kind } of floor.units.telecomRooms) {
      if (!floor.symbols.some((symbol) => symbol.kind === kind)) floor.symbols.push({ kind, position: rooms[room - 1].center, source: "room" });
    }
  }
  const units: UnitState[] = [];
  const common: UnitState = { key: "common", common: true, parts: [] };
  const orphans: Array<{ floor: FloorState; draft: FloorUnitDraft }> = [];
  for (const floor of floors) {
    for (const draft of floor.units.units) {
      if (draft.common) common.parts.push({ floor, draft });
      else if (draft.panels.length > 0) units.push({ key: `${floor.key}/${Math.min(...draft.rooms)}`, common: false, parts: [{ floor, draft }] });
      else orphans.push({ floor, draft });
    }
  }
  // Partes sin cuadro encima o debajo de una vivienda con cuadro: son la misma vivienda (dúplex, unifamiliar).
  for (let changed = true; changed && orphans.length > 0; ) {
    changed = false;
    for (let index = 0; index < orphans.length; index++) {
      const orphan = orphans[index];
      if (orphan.draft.labeledType && orphan.draft.labeledType !== "dwelling") continue;
      const box = shifted(orphan.draft.box, orphan.floor.offset);
      let best: UnitState | null = null;
      let bestOverlap = 0;
      for (const unit of units) {
        for (const part of unit.parts) {
          if (Math.abs(part.floor.order - orphan.floor.order) !== 1 || part.floor.repeat !== orphan.floor.repeat) continue;
          if (part.draft.labeledType && part.draft.labeledType !== "dwelling") continue;
          const overlap = boxOverlap(box, shifted(part.draft.box, part.floor.offset));
          const share = overlap / Math.max(1e-9, Math.min(boxArea(box), boxArea(shifted(part.draft.box, part.floor.offset))));
          if (share >= 0.3 && overlap > bestOverlap) {
            bestOverlap = overlap;
            best = unit;
          }
        }
      }
      if (best) {
        best.parts.push(orphan);
        orphans.splice(index, 1);
        index--;
        changed = true;
      }
    }
  }
  for (const orphan of orphans) {
    // Un garaje sin cuadro propio va con los servicios comunes.
    if (orphan.draft.labeledType === "garage") common.parts.push(orphan);
    else units.push({ key: `${orphan.floor.key}/${Math.min(...orphan.draft.rooms)}`, common: false, parts: [orphan] });
  }
  if (common.parts.length > 0) units.push(common);

  // ----- Tipo, nombre y pública concurrencia de cada unidad -----
  const roomUnit = new Map<string, Map<number, UnitState>>();
  for (const floor of floors) roomUnit.set(floor.key, new Map());
  for (const unit of units) for (const part of unit.parts) for (const room of part.draft.rooms) roomUnit.get(part.floor.key)!.set(room, unit);

  const info = new Map<UnitState, { type: UnitType; typeSource: BuildingUnit["typeSource"]; name: string; area: number; occupancy: number | null; pc: boolean; pcSource: BuildingUnit["publicConcurrenceSource"] }>();
  const sortedUnits = [...units].sort((a, b) => {
    const fa = Math.min(...a.parts.map((part) => part.floor.order));
    const fb = Math.min(...b.parts.map((part) => part.floor.order));
    if (fa !== fb) return fa - fb;
    const ba = a.parts[0].draft.box;
    const bb = b.parts[0].draft.box;
    const sameRow = ba.minY < bb.maxY && bb.minY < ba.maxY;
    return sameRow ? ba.minX - bb.minX : bb.maxY - ba.maxY;
  });
  const letters = new Map<string, number>();
  let premisesCount = 0;
  let garageCount = 0;
  const realUnits = units.filter((unit) => !unit.common);
  for (const unit of sortedUnits) {
    const settings = options.units[unit.key] ?? {};
    const main = unit.parts.find((part) => part.draft.panels.length > 0) ?? unit.parts[0];
    const labeled = unit.parts.map((part) => part.draft.labeledType).find((type) => type !== null && type !== "common") ?? null;
    let type: UnitType;
    let typeSource: BuildingUnit["typeSource"];
    if (unit.common) {
      type = "common";
      typeSource = "label";
    } else if (settings.type) {
      type = settings.type;
      typeSource = "manual";
    } else if (labeled) {
      type = labeled;
      typeSource = "label";
    } else {
      type = guessUnitType(main.draft);
      typeSource = "guessed";
    }
    // Como en una vivienda suelta: la terraza no cuenta en la superficie útil
    const area = unit.parts.reduce((sum, part) => sum + (type === "dwelling" ? usefulAreaOf(part.floor.reading, part.draft.rooms) : part.draft.areaM2), 0);
    // Nombre: el del plano, el elegido a mano o uno por planta y posición.
    let name = settings.name ?? unit.parts.map((part) => part.draft.labeledName).find((value) => value !== null) ?? null;
    if (!name) {
      if (unit.common) name = UNIT_TYPE_NAMES.common;
      else if (realUnits.length === 1) name = UNIT_TYPE_NAMES[type];
      else if (type === "premises") name = `Local ${++premisesCount}`;
      else if (type === "garage") name = `Garaje${++garageCount > 1 ? ` ${garageCount}` : ""}`;
      else {
        const floorKey = main.floor.key;
        const letter = letters.get(floorKey) ?? 0;
        letters.set(floorKey, letter + 1);
        const prefix = type === "office" ? `Oficina ${floorShortName(main.floor)}` : floorShortName(main.floor);
        name = `${prefix}${LETTERS[letter % LETTERS.length]}`.trim();
      }
    }
    // Pública concurrencia (ITC-BT-28): bares, hoteles... siempre; locales comerciales por
    // ocupación; oficinas (solo si reciben público) y garajes (si son cerrados y cubiertos
    // para más de 5 vehículos), si se marcan.
    let occupancy: number | null = null;
    let pc = false;
    let pcSource: BuildingUnit["publicConcurrenceSource"] = "none";
    if ((type === "premises" || type === "office") && name && ANY_OCCUPANCY_USE.test(normalizeName(name))) {
      pc = true;
      pcSource = "use";
    }
    if (type === "premises" || type === "office") {
      const usable = unit.parts.reduce(
        (sum, part) =>
          sum +
          part.draft.rooms.reduce((roomSum, room) => {
            const item = part.floor.reading.floor.rooms[room - 1];
            return item.type === "hall" || item.type === "bathroom" ? roomSum : roomSum + item.areaM2;
          }, 0),
        0,
      );
      occupancy = Math.ceil(usable / OCCUPANCY_M2_PER_PERSON - 1e-9);
      if (!pc && type === "premises" && occupancy > PUBLIC_CONCURRENCE_OCCUPANCY.commercialAndOffices) {
        pc = true;
        pcSource = "occupancy";
      }
    }
    if (settings.publicConcurrence !== undefined) {
      pc = settings.publicConcurrence;
      pcSource = "manual";
    }
    info.set(unit, { type, typeSource, name, area, occupancy, pc, pcSource });
  }
  // Dos unidades con el mismo nombre (una «OFICINA B» en cada planta) se distinguen por su planta
  // y, si aún coinciden, por un número: el nombre va delante de cada circuito y no se puede repetir.
  const sameName = new Map<string, UnitState[]>();
  for (const unit of sortedUnits) {
    const name = info.get(unit)!.name;
    sameName.set(name, [...(sameName.get(name) ?? []), unit]);
  }
  for (const [name, same] of sameName) {
    if (same.length < 2) continue;
    const floorName = (unit: UnitState) => (unit.parts.find((part) => part.draft.panels.length > 0) ?? unit.parts[0]).floor.name;
    const seen = new Map<string, number>();
    for (const unit of same) {
      const where = floorName(unit);
      const twins = same.filter((other) => floorName(other) === where).length;
      const order = (seen.get(where) ?? 0) + 1;
      seen.set(where, order);
      info.get(unit)!.name = twins > 1 ? `${name} (${where}, ${order})` : `${name} (${where})`;
    }
  }

  // ----- Puntos de cada unidad -----
  const pointUnit = new Map<string, UnitState>();
  let looseWired = 0;
  for (const floor of floors) {
    const rooms = roomUnit.get(floor.key)!;
    for (const point of floor.reading.points) {
      let unit = point.roomId > 0 ? rooms.get(point.roomId) : undefined;
      if (!unit) {
        const near = roomAt(floor.reading.floor, point.position, 1);
        unit = near > 0 ? rooms.get(near) : undefined;
      }
      if (unit) pointUnit.set(memberKey(floor.key, point.id), unit);
      else if (point.kind in CIRCUIT_BY_KIND) looseWired++;
    }
  }

  // ----- 5. Cableado -----
  const realCount = units.filter((unit) => !unit.common).length;
  const onlyFloor = floors.length === 1 ? floors[0] : null;
  const single =
    onlyFloor !== null &&
    realCount <= 1 &&
    !units.some((unit) => unit.common) &&
    (realCount === 0 || info.get(units.find((unit) => !unit.common)!)!.type === "dwelling");
  const unitCircuits = new Map<UnitState, UnitCircuit[]>();
  const unitWarnings = new Map<UnitState, CalcWarning[]>();
  let legacy: { circuits: PlanCircuit[]; warnings: CalcWarning[] } | null = null;
  if (single) {
    legacy = wireFloor(onlyFloor.reading, { ...options.plan });
  } else {
    for (const unit of units) {
      const details = info.get(unit)!;
      const members: UnitMember[] = [];
      const panels: UnitMember[] = [];
      const emergency = new Set<string>();
      const rooms = new Map<string, number[]>();
      for (const part of unit.parts) rooms.set(part.floor.key, [...(rooms.get(part.floor.key) ?? []), ...part.draft.rooms]);
      for (const floor of floors) {
        floor.reading.points.forEach((point, index) => {
          if (pointUnit.get(memberKey(floor.key, point.id)) !== unit) return;
          if (point.kind === "panel") panels.push({ floor: floor.wiring, point });
          else if (point.kind in CIRCUIT_BY_KIND) members.push({ floor: floor.wiring, point });
          if (point.kind === "light") {
            const insert = floor.reading.pointInserts[index];
            const item = insert >= 0 ? floor.prepared.plan.inserts[insert] : null;
            if (item && isEmergencySymbol(item.name, item.layer, item.attributes)) emergency.add(memberKey(floor.key, point.id));
          }
        });
        if (!rooms.has(floor.key) && members.some((member) => member.floor.key === floor.key)) rooms.set(floor.key, []);
      }
      const label = realCount + (unit.common ? 1 : 0) > 1 || unit.common ? details.name : "";
      const type: UnitType = unit.common ? "common" : details.type;
      if (unit.common && panels.length === 0) {
        if (members.length > 0) {
          warnings.push({
            code: "common-without-panel",
            message: `Las zonas comunes tienen ${countOf(members.length, "punto", "puntos")} pero no hay cuadro de servicios generales dibujado: no se han medido.`,
          });
        }
        unitCircuits.set(unit, []);
        continue;
      }
      const result = wireUnit({ key: unit.key, label, type, publicConcurrence: details.pc, rooms, members, panels, emergency }, options.plan, options.premises);
      unitCircuits.set(unit, result.circuits);
      unitWarnings.set(unit, result.warnings);
    }
  }
  if (looseWired > 0) {
    warnings.push({
      code: "points-outside-units",
      message: `${countOf(looseWired, "punto no cae", "puntos no caen")} dentro de ninguna vivienda, local ni zona común y no se ${looseWired === 1 ? "ha" : "han"} medido.`,
    });
  }

  // ----- Análisis de cada planta -----
  const margin = 1 + options.plan.marginPercent / 100;
  const floorCircuits = new Map<string, PlanCircuit[]>();
  for (const floor of floors) floorCircuits.set(floor.key, []);
  const buildingCircuits: BuildingCircuit[] = [];
  for (const unit of units) {
    for (const item of unitCircuits.get(unit) ?? []) {
      const whole = item.circuit;
      const floorKeys = item.parts.map((part) => part.floorKey);
      buildingCircuits.push({ ...whole, unitKey: unit.key, floorKeys, panelFloorKey: item.panelFloorKey });
      for (const part of item.parts) {
        const conduitM = part.horizontalM + part.verticalM;
        floorCircuits.get(part.floorKey)!.push({
          ...whole,
          // El cuadro solo está en su planta: en las demás, el circuito llega por el montante.
          panelId: part.floorKey === item.panelFloorKey ? whole.panelId : -1,
          riser: part.riser,
          pointIds: part.pointIds,
          segments: part.segments,
          horizontalM: part.horizontalM,
          verticalM: part.verticalM,
          conduitM,
          conduitOrderM: conduitM * margin,
          cableOrderM: conduitM * margin * whole.conductors,
          outsideM: part.outsideM,
          unitKey: unit.key,
          whole:
            item.parts.length > 1
              ? {
                  conduitM: whole.conduitM,
                  conduitOrderM: whole.conduitOrderM,
                  cableOrderM: whole.cableOrderM,
                  horizontalM: whole.horizontalM,
                  verticalM: whole.verticalM,
                  points: whole.pointIds.length,
                  floors: item.parts.length,
                }
              : undefined,
        });
      }
    }
  }

  const buildingFloors: BuildingFloor[] = floors.map((floor) => {
    let analysis: PlanAnalysis;
    if (legacy && floor === onlyFloor) {
      analysis = finishFloorAnalysis(floor.prepared, floor.reading, legacy.circuits, legacy.warnings);
    } else {
      const circuits = floorCircuits.get(floor.key)!;
      const floorUnits = units.filter((unit) => unit.parts.some((part) => part.floor === floor));
      const extra: CalcWarning[] = [];
      for (const unit of floorUnits) {
        const mainFloor = unit.parts.find((part) => part.draft.panels.length > 0)?.floor ?? unit.parts[0].floor;
        if (mainFloor === floor) extra.push(...(unitWarnings.get(unit) ?? []));
      }
      for (const note of floor.units.notes) extra.push({ code: "unit-note", message: note });
      const base = finishFloorAnalysis(floor.prepared, floor.reading, circuits, extra);
      // Grado de electrificación: solo si en la planta hay una única vivienda entera.
      const dwellings = floorUnits.filter((unit) => info.get(unit)!.type === "dwelling");
      const onlyDwelling = dwellings.length === 1 && dwellings[0].parts.length === 1 && floorUnits.length === 1 ? dwellings[0] : null;
      analysis = {
        ...base,
        dwelling: onlyDwelling ? base.dwelling : null,
        options: { ...floor.prepared.options, ceilingHeightM: floor.clearHeightM },
      };
    }
    const roomUnits: Record<number, string> = {};
    for (const [room, unit] of roomUnit.get(floor.key)!) roomUnits[room] = unit.key;
    return {
      key: floor.key,
      name: floor.name,
      title: floor.title.text,
      order: floor.order,
      rank: floor.rank,
      repeat: floor.repeat,
      elevationM: floor.elevationM,
      heightM: floor.heightM,
      clearHeightM: floor.clearHeightM,
      offset: floor.offset,
      aligned: floor.aligned,
      fileIndex: floor.fileIndex,
      analysis,
      roomUnits,
      unitKeys: units.filter((unit) => unit.parts.some((part) => part.floor === floor)).map((unit) => unit.key),
      symbols: floor.symbols,
      links: floor.units.links,
      shaftRooms: floor.units.shaftRooms,
    };
  });

  // ----- Unidades -----
  const buildingUnits: BuildingUnit[] = sortedUnits.map((unit) => {
    const details = info.get(unit)!;
    const circuits = single ? (legacy?.circuits ?? []) : (unitCircuits.get(unit) ?? []).map((item) => item.circuit);
    const counts: Partial<Record<PointKind, number>> = {};
    const panels: BuildingUnit["panels"] = [];
    let ev = false;
    for (const floor of floors) {
      for (const point of floor.reading.points) {
        if (pointUnit.get(memberKey(floor.key, point.id)) !== unit) continue;
        counts[point.kind] = (counts[point.kind] ?? 0) + 1;
        if (point.kind === "panel") panels.push({ floorKey: floor.key, pointId: point.id });
        if (point.kind === "ev") ev = true;
      }
    }
    const mainCircuit = (unitCircuits.get(unit) ?? [])[0];
    const panel = mainCircuit ? { floorKey: mainCircuit.panelFloorKey, pointId: mainCircuit.circuit.panelId } : (panels[0] ?? null);
    const unitDwelling = details.type === "dwelling" ? dwellingSummary(details.area, circuits, ev) : null;
    const copies = Math.min(...unit.parts.map((part) => part.floor.repeat));
    return {
      key: unit.key,
      name: details.name,
      type: details.type,
      typeSource: details.typeSource,
      parts: unit.parts.map((part) => ({ floorKey: part.floor.key, rooms: part.draft.rooms, entrance: part.draft.entrance })),
      panel,
      panels,
      areaM2: details.area,
      garageAreaM2: unit.parts.reduce((sum, part) => sum + (part.draft.labeledType === "garage" || (!unit.common && details.type === "garage") ? part.draft.areaM2 : 0), 0),
      occupancy: details.occupancy,
      publicConcurrence: details.pc,
      publicConcurrenceSource: details.pcSource,
      circuitIds: circuits.map((circuit) => circuit.id),
      dwelling: unitDwelling,
      copies: unit.common ? 1 : copies,
      counts,
      warnings: [...(unitWarnings.get(unit) ?? []), ...missingCircuitWarnings(unitDwelling, circuits)],
    };
  });
  if (single && legacy) {
    for (const circuit of legacy.circuits) buildingCircuits.push({ ...circuit, unitKey: buildingUnits.find((unit) => unit.type !== "common")?.key ?? "", floorKeys: [onlyFloor!.key], panelFloorKey: onlyFloor!.key });
  }

  // ----- 6. Derivaciones individuales y LGA -----
  const links = calculateLinks({ floors: buildingFloors, units: buildingUnits, options });

  // ----- 7. Telecomunicaciones -----
  const telecom = calculateTelecom({ floors: buildingFloors, units: buildingUnits, readings: new Map(floors.map((floor) => [floor.key, { reading: floor.reading, prepared: floor.prepared }])), options });

  // ----- Totales del edificio (las plantas tipo cuentan tantas veces como se repiten) -----
  const repeated: PlanCircuit[] = [];
  for (const floor of buildingFloors) {
    for (const circuit of floor.analysis.circuits) {
      for (let copy = 0; copy < floor.repeat; copy++) repeated.push(circuit);
    }
  }
  // (Una unidad sin cuadro ya lo dice en sus propios avisos y en los de su planta.)
  if (!single) {
    const unsaid = floors.filter((floor) => floor.title.typical && floor.title.repeat === 1 && options.floors[floor.key]?.repeat === undefined);
    if (unsaid.length > 0) {
      warnings.push({
        code: "typical-floor-repeat",
        message: `«${unsaid[0].title.text?.trim()}» no dice cuántas veces se repite y se ha contado una sola vez. Elige las que son en «Planta tipo: se repite», al desplegar esa planta.`,
      });
    }
    // La recarga de vehículo eléctrico (C13) va por la ITC-BT-52: se cuenta, pero no se cablea.
    const ev = floors.reduce((sum, floor) => sum + floor.reading.points.filter((point) => point.kind === "ev").length * floor.repeat, 0);
    if (ev > 0) {
      warnings.push({
        code: "ev-not-calculated",
        message: `Hay ${countOf(ev, "punto", "puntos")} de recarga de vehículo eléctrico. Se ${ev === 1 ? "cuenta" : "cuentan"}, pero su circuito (C13 en viviendas) se rige por la ITC-BT-52 y no se calcula aquí.`,
      });
    }
    // Un garaje cerrado y cubierto para más de 5 vehículos es de pública concurrencia: no se
    // sabe por el plano, así que se pregunta (se marca en su ficha).
    const garages = buildingUnits.filter((unit) => (unit.type === "garage" || (unit.type === "common" && unit.garageAreaM2 > 0)) && unit.publicConcurrenceSource !== "manual");
    if (garages.length > 0) {
      warnings.push({
        code: "garage-public-concurrence",
        message: `${garages.map((unit) => (unit.type === "common" ? `${unit.name} (garaje)` : unit.name)).join(", ")}: un garaje cerrado y cubierto para más de ${PUBLIC_CONCURRENCE_PARKING_VEHICLES} vehículos es de pública concurrencia (ITC-BT-28) y lleva alumbrado de seguridad. Si es así, márcalo en su ficha.`,
      });
    }
    const outside = buildingCircuits.reduce((sum, circuit) => sum + circuit.outsideM, 0);
    if (outside > 0.5) {
      warnings.push({
        code: "routes-leave-units",
        message: `${formatNumber(outside, 1)} m de recorrido salen de su vivienda o local (puntos dibujados fuera de los muros o puertas que no se han reconocido). Revisa esos circuitos.`,
      });
    }
  }

  return {
    files: fileInfo,
    floors: buildingFloors,
    units: buildingUnits,
    circuits: buildingCircuits,
    links,
    telecom,
    totals: totalsOf(repeated),
    warnings,
    single,
    options,
    normativeVersion: NORMATIVE_VERSION,
  };
}

/** Material de las plantas elegidas (las plantas tipo cuentan tantas veces como se repiten). */
export function selectionTotals(building: BuildingAnalysis, floorKeys: ReadonlyArray<string>): PlanTotals {
  const chosen = new Set(floorKeys);
  const circuits: PlanCircuit[] = [];
  for (const floor of building.floors) {
    if (!chosen.has(floor.key)) continue;
    for (const circuit of floor.analysis.circuits) for (let copy = 0; copy < floor.repeat; copy++) circuits.push(circuit);
  }
  return totalsOf(circuits);
}

/** Resumen de la parte eléctrica de las plantas elegidas. */
export interface SelectionSummary {
  /** Plantas, contando cada repetición de una planta tipo. */
  floors: number;
  /** Superficie útil de las estancias, en m². */
  areaM2: number;
  rooms: number;
  /** Puntos eléctricos (sin cuadros ni tomas de telecomunicaciones). */
  points: number;
  /** Circuitos que pasan por alguna de las plantas, contando las copias de las unidades. */
  circuits: number;
  /** Unidades que tienen algo en esas plantas, por tipo, contando sus copias. */
  units: Record<UnitType, number>;
  totals: PlanTotals;
}

/** Puntos que cuentan como eléctricos en el resumen de un edificio. */
function isElectricPoint(point: PlanPoint): boolean {
  return point.kind !== "panel" && point.kind !== "telecom" && point.kind !== "ignored";
}

/** Lo que hay en las plantas elegidas: superficie, puntos, unidades, circuitos y material. */
export function selectionSummary(building: BuildingAnalysis, floorKeys: ReadonlyArray<string>): SelectionSummary {
  const chosen = new Set(floorKeys);
  let floors = 0;
  let areaM2 = 0;
  let rooms = 0;
  let points = 0;
  for (const floor of building.floors) {
    if (!chosen.has(floor.key)) continue;
    floors += floor.repeat;
    areaM2 += floor.analysis.usefulAreaM2 * floor.repeat;
    rooms += floor.analysis.rooms.length * floor.repeat;
    points += floor.analysis.points.filter(isElectricPoint).length * floor.repeat;
  }
  const units: Record<UnitType, number> = { dwelling: 0, premises: 0, office: 0, garage: 0, common: 0 };
  const copiesOf = new Map<string, number>();
  for (const unit of building.units) {
    copiesOf.set(unit.key, unit.copies);
    if (unit.parts.some((part) => chosen.has(part.floorKey))) units[unit.type] += unit.copies;
  }
  let circuits = 0;
  for (const circuit of building.circuits) {
    if (circuit.floorKeys.some((key) => chosen.has(key))) circuits += copiesOf.get(circuit.unitKey) ?? 1;
  }
  return { floors, areaM2, rooms, points, circuits, units, totals: selectionTotals(building, floorKeys) };
}

export type { PlanPoint };
