// Plantas de un edificio dentro de un mismo DXF (o de varios).
//
// En un proyecto lo normal es dibujar todas las plantas en el mismo archivo,
// una al lado de otra, cada una con su título debajo («PLANTA BAJA», «PLANTA
// PRIMERA», «SÓTANO»...). Este archivo:
//   1. Separa los dibujos de planta que hay en el archivo (cada grupo de muros
//      que queda aparte de los demás es una planta).
//   2. Lee el título de cada una para saber cómo se llama y en qué orden va.
//   3. Calcula cuánto hay que mover cada planta para ponerla encima de la de
//      abajo (las fachadas, los pilares y el núcleo de escalera coinciden).
//
// Las distancias de este archivo son criterios de la herramienta.

import type { Segment } from "./aplanar";
import type { PreparedPlan, FloorRegion } from "./analizar";
import type { Point2 } from "./dxf";

// ---------------------------------------------------------------------------
// Criterios
// ---------------------------------------------------------------------------

/** Dos grupos de muros a menos de esto son la misma planta. */
const SAME_FLOOR_GAP_M = 1.2;
/** Un grupo de muros más pequeño que esto es un detalle o un resto, no una planta. */
const MIN_FLOOR = { wallM: 6, sideM: 2, areaM2: 6 };
/** Un grupo pequeño (menos de esta parte de la planta mayor) a menos de `ATTACH_GAP_M` se une a ella. */
const SMALL_FLOOR_SHARE = 0.25;
const ATTACH_GAP_M = 8;
/** Margen alrededor de los muros de una planta para recoger sus símbolos y rótulos. */
const REGION_MARGIN_M = 1.5;
/** Un título de planta puede quedar a esta distancia de su dibujo como mucho. */
const TITLE_REACH = { minM: 6, share: 0.6 };
/** Para superponer plantas: tamaño de la casilla de votos y tolerancia de coincidencia. */
const ALIGN_BIN_M = 0.05;
const ALIGN_MATCH_M = 0.025;
/** Puntas que se usan para votar y para comprobar cada propuesta. */
const ALIGN_SAMPLE = 260;
const ALIGN_CHECK = 4000;
/** Parte mínima de puntas que tienen que coincidir para dar por buena una superposición. */
export const ALIGN_MIN_SHARE = 0.2;
/**
 * Con menos coincidencias (plantas con la tabiquería muy distinta, como una
 * planta baja de locales y una de pisos) también vale si coinciden al menos
 * `ALIGN_MIN_MATCHES` puntas y pesan (por la longitud de sus muros) el doble
 * que las de cualquier otra posición.
 */
const ALIGN_MIN_MATCHES = 8;
const ALIGN_MARGIN = 2;
/**
 * O, sin llegar al doble, si gana con claridad por las dos cosas a la vez:
 * pesa un 30 % más y casan la mitad más de puntas que en cualquier otra
 * posición. Es lo que pasa con un ático retranqueado: en su sitio casan la
 * fachada de atrás, las medianeras y el núcleo de escalera (muchas puntas);
 * corrido hasta la fachada delantera solo casa esa fachada (pocas puntas,
 * aunque de muros largos).
 */
const ALIGN_CLEAR_MARGIN = { weight: 1.3, count: 1.5 };
/** Dos propuestas a menos de esto son la misma posición. */
const ALIGN_SAME_M = 0.25;
/**
 * O, sin ninguna de las dos ventajas, si con ese desplazamiento el contorno
 * de la planta (el rectángulo que encierra sus muros) cae justo sobre el de la
 * referencia por los cuatro lados: plantas con la misma huella y la tabiquería
 * muy distinta (una planta tipo de pisos sobre una baja de locales). Solo hay
 * un desplazamiento que haga coincidir los cuatro lados, así que no hay duda.
 */
const ALIGN_BOX_M = 0.05;

// ---------------------------------------------------------------------------
// Títulos de planta
// ---------------------------------------------------------------------------

export interface FloorTitle {
  /** Texto tal como está en el plano. */
  text: string;
  /** Nombre limpio: «Planta baja», «Planta 2», «Sótano 1», «Planta tipo». */
  name: string;
  /**
   * Orden de la planta (de abajo arriba): sótanos negativos, baja 0, primera 1...
   * Ático, bajo cubierta y cubierta van al final. `null` si el título no lo dice
   * (por ejemplo, «PLANTA TIPO» sin números).
   */
  rank: number | null;
  /** `true` si es una planta tipo (se repite). */
  typical: boolean;
  /** Veces que se repite (1 salvo en las plantas tipo con su rango: «1ª a 4ª» = 4). */
  repeat: number;
  /** Posición del texto, en metros. */
  position: Point2;
}

/** Orden que se da a las plantas que van encima de todas las numeradas. */
export const TOP_RANKS = { attic: 1000, overAttic: 1001, underRoof: 1002, roof: 1003 } as const;

const ORDINAL_WORDS = new Map<string, number>([
  ["primera", 1],
  ["primer", 1],
  ["primero", 1],
  ["segunda", 2],
  ["segundo", 2],
  ["tercera", 3],
  ["tercer", 3],
  ["tercero", 3],
  ["cuarta", 4],
  ["cuarto", 4],
  ["quinta", 5],
  ["quinto", 5],
  ["sexta", 6],
  ["sexto", 6],
  ["septima", 7],
  ["septimo", 7],
  ["setima", 7],
  ["octava", 8],
  ["octavo", 8],
  ["novena", 9],
  ["noveno", 9],
  ["decima", 10],
  ["decimo", 10],
  ["undecima", 11],
  ["duodecima", 12],
  ["first", 1],
  ["second", 2],
  ["third", 3],
  ["fourth", 4],
  ["fifth", 5],
  ["sixth", 6],
  ["seventh", 7],
  ["eighth", 8],
  ["ninth", 9],
  ["tenth", 10],
]);

/**
 * Deja el texto en minúsculas, sin acentos ni símbolos, pero conserva el signo
 * menos delante de un número («PLANTA -1» → "planta -1") y quita los
 * indicadores de ordinal («1ª» → "1").
 */
function normalizeTitle(raw: string): string {
  return raw
    .replace(/\\P/g, " ")
    .replace(/\{\\[^;{}]*;/g, "")
    .replace(/[{}]/g, "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/(\d)\s*[ºª°]/g, "$1")
    .replace(/(\d)(?:a|o|er|era|nd|rd|st|th)\b/g, "$1")
    .replace(/(^|[^a-z0-9])[-−–]\s*(\d)/g, "$1 -$2")
    .replace(/[^a-z0-9-]+/g, " ")
    .replace(/(^|\s)-(?!\d)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Número que sigue a una palabra («planta 3», «sotano -2», «nivel 1»), o `null`. */
function numberAfter(words: string[], index: number): number | null {
  const next = words[index + 1];
  if (next === undefined) return null;
  if (/^-?\d{1,2}$/.test(next)) return Number(next);
  return ORDINAL_WORDS.get(next) ?? null;
}

/** Números de planta enlazados: «1 y 2 y 3», «1 a 4», «1 a la 4 y 6». */
const FLOOR_LIST = /(?:^| )(-?\d{1,2}(?: (?:y|al?|hasta)(?: (?:y|la))* -?\d{1,2})+)(?!\d)/;

/**
 * Cuántas plantas abarca una planta tipo según su texto: un rango («1ª a 4ª»,
 * «1-4»), una lista («1ª, 2ª y 3ª», «2ª, 4ª y 6ª») o las veces («x4», «4 plantas»).
 */
function repeatOf(raw: string): { from: number | null; count: number } {
  let text = raw
    .replace(/1\s*[:/]\s*\d{2,4}/g, " ") // la escala
    .replace(/\d+(?:[.,]\d+)?\s*m(?:2|²|\b)/gi, " ") // la superficie
    .replace(/\p{L}+/gu, (word) => {
      const ordinal = ORDINAL_WORDS.get(normalizeTitle(word));
      return ordinal === undefined ? word : `${ordinal}ª`;
    })
    .replace(/([ºª°])\s*\//g, "$1 y ") // «1ª/2ª»
    .replace(/[,;&+]/g, " y ");
  // «PLANTAS 1ª 2ª 3ª»
  if (/\bplantas\b/i.test(text)) text = text.replace(/(\d\s*[ºª°])\s+(?=\d+\s*[ºª°])/g, "$1 y ");
  const normalized = normalizeTitle(text).replace(/(\d) ?-(\d)/g, "$1 a $2");

  const list = FLOOR_LIST.exec(normalized)?.[1];
  if (list) {
    const floors = new Set<number>();
    let last = Infinity;
    for (const [, link, digits] of list.matchAll(/(?:(y|al?|hasta) (?:(?:y|la) )*)?(-?\d{1,2})/g)) {
      const floor = Number(digits);
      // En un rango entran también las de en medio
      if (link !== undefined && link !== "y") for (let between = last + 1; between < floor; between++) floors.add(between);
      floors.add(floor);
      last = floor;
    }
    const from = Math.min(...floors);
    if (floors.size > 1 && Math.max(...floors) - from < 60) return { from, count: floors.size };
  }
  const times = /\bx\s*(\d{1,2})\b|\b(\d{1,2})\s*(?:plantas|veces|floors)\b/.exec(normalized);
  if (times) {
    const count = Number(times[1] ?? times[2]);
    if (count >= 1 && count < 60) return { from: null, count };
  }
  return { from: null, count: 1 };
}

/** Nombre de una planta por su orden. */
export function floorNameOf(rank: number | null, typical = false): string {
  if (typical) return "Planta tipo";
  if (rank === null) return "Planta";
  if (rank === TOP_RANKS.attic) return "Ático";
  if (rank === TOP_RANKS.overAttic) return "Sobreático";
  if (rank === TOP_RANKS.underRoof) return "Bajo cubierta";
  if (rank === TOP_RANKS.roof) return "Cubierta";
  if (rank === 0) return "Planta baja";
  if (rank === 0.5) return "Entreplanta";
  if (rank === -0.5) return "Semisótano";
  if (rank < 0) return rank === -1 ? "Sótano" : `Sótano ${-rank}`;
  return `Planta ${rank}ª`;
}

/** Título de una planta para rotularla en un plano: si se repite, dice cuántas veces de forma que `parseFloorTitle` lo entienda. */
export function floorTitleText(name: string, rank: number, repeat: number): string {
  if (repeat <= 1) return name;
  return rank >= 1 && rank < TOP_RANKS.attic ? `Planta tipo (${Math.floor(rank)}ª a ${Math.floor(rank) + repeat - 1}ª)` : `${name} (x${repeat})`;
}

/**
 * Lee un texto como título de planta. Devuelve `null` si no lo es.
 * Reconoce, entre otros: «PLANTA BAJA», «P. BAJA», «PLANTA 1ª», «PLANTA
 * PRIMERA», «PRIMERA PLANTA», «PLANTA -1», «SÓTANO 2», «SEMISÓTANO»,
 * «ENTREPLANTA», «PLANTA TIPO (1ª A 4ª)», «ÁTICO», «BAJO CUBIERTA»,
 * «CUBIERTA», «PLANTA ALTA», «GROUND FLOOR», «FIRST FLOOR», «LEVEL 2»,
 * «BASEMENT».
 */
export function parseFloorTitle(raw: string): Omit<FloorTitle, "text" | "position"> | null {
  const normalized = normalizeTitle(raw);
  if (normalized === "") return null;
  const words = normalized.split(" ");
  // Los títulos son cortos; un texto largo es una nota. Los números de una lista de plantas no cuentan.
  if (words.filter((word) => !/^\d{1,2}$/.test(word)).length > 10) return null;
  const has = (pattern: RegExp) => pattern.test(normalized);
  const start = words[0];
  const startsLikeTitle =
    /^(planta|plantas|pl|p|sotano|sotanos|semisotano|atico|sobreatico|bajo|bajocubierta|cubierta|entreplanta|entresuelo|altillo|nivel|level|floor|basement|ground|pb|ps|pt|buhardilla)$/.test(start) ||
    ((ORDINAL_WORDS.has(start) || /^\d{1,2}$/.test(start)) && /^(planta|sotano|floor|piso)$/.test(words[1] ?? ""));
  if (!startsLikeTitle) return null;
  // «P» y «PL» solos son demasiado cortos: solo valen seguidos de una planta clara.
  if ((start === "p" || start === "pl") && !/^(baja|bajo|alta|tipo|sotano|semisotano|atico|entreplanta|primera|segunda|tercera|cuarta|quinta|sexta|-?\d{1,2})$/.test(words[1] ?? "")) {
    return null;
  }
  if (start === "bajo" && words[1] !== "cubierta") return null;

  // Planta tipo: lo dice el título o abarca varias plantas («PLANTAS 1ª A 3ª»).
  const span = repeatOf(raw);
  const spansFloors = span.count > 1 && span.from !== null && /^(planta|plantas|pl|p)$/.test(start);
  if (has(/\btipo\b|\btypical\b/) || spansFloors) {
    return { name: "Planta tipo", rank: span.from, typical: true, repeat: span.count };
  }
  if (has(/\bsemisotano\b/)) return { name: floorNameOf(-0.5), rank: -0.5, typical: false, repeat: 1 };
  const basementIndex = words.findIndex((word) => word === "sotano" || word === "sotanos" || word === "basement");
  if (basementIndex >= 0) {
    const after = numberAfter(words, basementIndex);
    const previous = basementIndex > 0 ? words[basementIndex - 1] : "";
    const before = ORDINAL_WORDS.get(previous) ?? (/^\d{1,2}$/.test(previous) ? Number(previous) : null);
    const depth = Math.abs(after ?? before ?? 1) || 1;
    return { name: floorNameOf(-depth), rank: -depth, typical: false, repeat: 1 };
  }
  if (has(/\bsobreatico\b/)) return { name: floorNameOf(TOP_RANKS.overAttic), rank: TOP_RANKS.overAttic, typical: false, repeat: 1 };
  if (has(/\batico\b/)) return { name: floorNameOf(TOP_RANKS.attic), rank: TOP_RANKS.attic, typical: false, repeat: 1 };
  if (has(/\bbajo ?cubierta\b|\bbuhardilla\b/)) return { name: floorNameOf(TOP_RANKS.underRoof), rank: TOP_RANKS.underRoof, typical: false, repeat: 1 };
  if (has(/\bcubiertas?\b|\broof\b/)) return { name: floorNameOf(TOP_RANKS.roof), rank: TOP_RANKS.roof, typical: false, repeat: 1 };
  if (has(/\b(entreplanta|entresuelo|altillo|mezzanine)\b/)) return { name: floorNameOf(0.5), rank: 0.5, typical: false, repeat: 1 };
  if (has(/\b(baja|bajos|ground)\b/) || start === "pb") return { name: floorNameOf(0), rank: 0, typical: false, repeat: 1 };
  if (start === "ps") return { name: floorNameOf(-1), rank: -1, typical: false, repeat: 1 };
  // «PLANTA ALTA» (vivienda de dos plantas): la primera.
  if (/^(planta|pl|p)$/.test(start) && words[1] === "alta") return { name: floorNameOf(1), rank: 1, typical: false, repeat: 1 };
  // Número: «planta 2», «p 2», «nivel 1», «level 3», «floor 2».
  const numbered = words.findIndex((word, index) => /^(planta|pl|p|nivel|level|floor)$/.test(word) && numberAfter(words, index) !== null);
  if (numbered >= 0) {
    const value = numberAfter(words, numbered)!;
    return { name: floorNameOf(value), rank: value, typical: false, repeat: 1 };
  }
  // Ordinal delante: «primera planta», «2ª planta», «first floor».
  const ordinal = ORDINAL_WORDS.get(start) ?? (/^\d{1,2}$/.test(start) ? Number(start) : undefined);
  if (ordinal !== undefined) {
    const value = ordinal;
    return { name: floorNameOf(value), rank: value, typical: false, repeat: 1 };
  }
  // «PLANTA» sola o con algo que no dice el orden («PLANTA GENERAL»): planta sin orden.
  if (/^(planta|plantas|nivel|level|floor)$/.test(start)) return { name: "Planta", rank: null, typical: false, repeat: 1 };
  return null;
}

/**
 * Planta que dice el nombre de un archivo («planta-baja.dxf», «planta_1.dxf»,
 * «P1.dxf», «PB.dxf», «P-1.dxf», «S2.dxf», «sotano.dxf»). En los nombres, el
 * guion y el punto separan palabras; solo «P-1» y «S-1» (letra, guion y
 * número) son plantas bajo rasante.
 */
export function floorTitleFromFileName(fileName: string): Omit<FloorTitle, "text" | "position"> | null {
  const base = fileName
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[_.]+/g, " ")
    // «P1», «P01», «PL2», «S1», «P-1», «S-1»: la letra pegada al número.
    .replace(/(^|[^\p{L}\d])(pl|p|s)(-?)0*(\d{1,2})(?![\p{L}\d])/giu, (_match, before: string, letter: string, minus: string, digits: string) => {
      const value = Number(digits);
      if (letter.toLowerCase() === "s") return `${before}sotano ${value}`;
      return `${before}planta ${minus}${value}`;
    })
    // «planta-baja», «planta-1», «plantas-1-a-3»: el guion pegado por los dos lados separa palabras.
    .replace(/(\S)-(?=\S)/g, "$1 ");
  const direct = parseFloorTitle(base);
  if (direct) return direct;
  // Dentro del nombre: «proyecto - planta 2».
  const normalized = normalizeTitle(base);
  const words = normalized.split(" ");
  for (let index = 1; index < words.length; index++) {
    const found = parseFloorTitle(words.slice(index).join(" "));
    if (found) return found;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Separar las plantas del dibujo
// ---------------------------------------------------------------------------

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function emptyBox(): Box {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function growBox(box: Box, x: number, y: number) {
  if (x < box.minX) box.minX = x;
  if (x > box.maxX) box.maxX = x;
  if (y < box.minY) box.minY = y;
  if (y > box.maxY) box.maxY = y;
}

function mergeBoxes(a: Box, b: Box): Box {
  return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}

/** Distancia entre dos recuadros (0 si se tocan o se solapan). */
function boxGap(a: Box, b: Box): number {
  const dx = Math.max(0, a.minX - b.maxX, b.minX - a.maxX);
  const dy = Math.max(0, a.minY - b.maxY, b.minY - a.maxY);
  return Math.hypot(dx, dy);
}

/** Distancia de un punto a un recuadro (0 si está dentro). */
function pointBoxGap(box: Box, point: Point2): number {
  const dx = Math.max(0, box.minX - point.x, point.x - box.maxX);
  const dy = Math.max(0, box.minY - point.y, point.y - box.maxY);
  return Math.hypot(dx, dy);
}

function boxArea(box: Box): number {
  return Math.max(0, box.maxX - box.minX) * Math.max(0, box.maxY - box.minY);
}

/** Un dibujo de planta encontrado en el archivo, todavía sin leer. */
export interface FloorCandidate {
  /** Recuadro de los muros de la planta, en metros. */
  box: FloorRegion;
  /** Zona del dibujo que se lee como esta planta: el recuadro con un margen, sin pisar las vecinas. */
  region: FloorRegion;
  /** Metros de muro dibujados. */
  wallM: number;
  title: FloorTitle | null;
  /** Índice del texto del título en `plan.texts` (para no tomarlo como rótulo), o −1. */
  titleText: number;
}

/** Conjuntos disjuntos (para juntar piezas que se tocan). */
class DisjointSets {
  private readonly parent: Int32Array;

  constructor(size: number) {
    this.parent = new Int32Array(size);
    for (let i = 0; i < size; i++) this.parent[i] = i;
  }

  find(item: number): number {
    let root = item;
    while (this.parent[root] !== root) root = this.parent[root];
    while (this.parent[item] !== root) {
      const next = this.parent[item];
      this.parent[item] = root;
      item = next;
    }
    return root;
  }

  union(a: number, b: number) {
    const rootA = this.find(a);
    const rootB = this.find(b);
    if (rootA !== rootB) this.parent[Math.max(rootA, rootB)] = Math.min(rootA, rootB);
  }
}

/**
 * Busca los dibujos de planta que hay en el archivo. Devuelve uno por planta,
 * ordenados como se leen en el papel (de arriba abajo y de izquierda a derecha).
 * Si solo hay uno, el archivo es de una sola planta.
 */
export function findFloorCandidates(prepared: PreparedPlan): FloorCandidate[] {
  const { plan, pieceRole } = prepared;
  // ----- Piezas de obra: muros y carpintería -----
  const boxes: Box[] = [];
  const lengths: number[] = [];
  for (const segment of plan.segments) {
    const role = pieceRole(segment.layer, segment.owner);
    if (role !== "wall" && role !== "opening") continue;
    const box = emptyBox();
    growBox(box, segment.a.x, segment.a.y);
    growBox(box, segment.b.x, segment.b.y);
    boxes.push(box);
    lengths.push(role === "wall" ? Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y) : 0);
  }
  for (const arc of plan.arcs) {
    const role = pieceRole(arc.layer, arc.owner);
    if (role !== "wall" && role !== "opening") continue;
    const box = emptyBox();
    growBox(box, arc.start.x, arc.start.y);
    growBox(box, arc.end.x, arc.end.y);
    growBox(box, arc.center.x, arc.center.y);
    boxes.push(box);
    lengths.push(0);
  }
  for (const circle of plan.circles) {
    if (pieceRole(circle.layer, circle.owner) !== "wall") continue;
    boxes.push({ minX: circle.center.x - circle.radius, minY: circle.center.y - circle.radius, maxX: circle.center.x + circle.radius, maxY: circle.center.y + circle.radius });
    lengths.push(2 * Math.PI * circle.radius);
  }
  if (boxes.length === 0) return [];

  // ----- Juntar las piezas que quedan cerca -----
  // Cada pieza marca las casillas (de 0,6 m) que toca su recuadro, ensanchado
  // medio hueco por cada lado; las casillas marcadas que se tocan forman un grupo.
  const cellM = SAME_FLOOR_GAP_M / 2;
  const reach = SAME_FLOOR_GAP_M / 2;
  const cellIndex = new Map<string, number>();
  const cellKeys: Array<[number, number]> = [];
  const firstCell: number[] = [];
  boxes.forEach((box) => {
    const x0 = Math.floor((box.minX - reach) / cellM);
    const x1 = Math.floor((box.maxX + reach) / cellM);
    const y0 = Math.floor((box.minY - reach) / cellM);
    const y1 = Math.floor((box.maxY + reach) / cellM);
    // Una pieza enorme (un marco de un kilómetro) no es parte de ninguna planta.
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 20_000) {
      firstCell.push(-1);
      return;
    }
    let first = -1;
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const key = `${cx},${cy}`;
        let index = cellIndex.get(key);
        if (index === undefined) {
          index = cellKeys.length;
          cellIndex.set(key, index);
          cellKeys.push([cx, cy]);
        }
        if (first < 0) first = index;
      }
    }
    firstCell.push(first);
  });
  const sets = new DisjointSets(cellKeys.length);
  cellKeys.forEach(([cx, cy], index) => {
    const right = cellIndex.get(`${cx + 1},${cy}`);
    const up = cellIndex.get(`${cx},${cy + 1}`);
    if (right !== undefined) sets.union(index, right);
    if (up !== undefined) sets.union(index, up);
  });
  const groups = new Map<number, { box: Box; wallM: number }>();
  boxes.forEach((box, index) => {
    if (firstCell[index] < 0) return;
    const root = sets.find(firstCell[index]);
    const group = groups.get(root);
    if (group) {
      group.box = mergeBoxes(group.box, box);
      group.wallM += lengths[index];
    } else {
      groups.set(root, { box: { ...box }, wallM: lengths[index] });
    }
  });
  let clusters = [...groups.values()];
  // Grupos que se solapan o quedan muy cerca (un pilar suelto en medio de una nave) son la misma planta.
  for (let changed = true; changed; ) {
    changed = false;
    outer: for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        if (boxGap(clusters[i].box, clusters[j].box) <= SAME_FLOOR_GAP_M) {
          clusters[i] = { box: mergeBoxes(clusters[i].box, clusters[j].box), wallM: clusters[i].wallM + clusters[j].wallM };
          clusters.splice(j, 1);
          changed = true;
          break outer;
        }
      }
    }
  }
  // Fuera restos y detalles sueltos.
  clusters = clusters.filter(
    (cluster) =>
      cluster.wallM >= MIN_FLOOR.wallM &&
      Math.max(cluster.box.maxX - cluster.box.minX, cluster.box.maxY - cluster.box.minY) >= MIN_FLOOR.sideM &&
      boxArea(cluster.box) >= MIN_FLOOR.areaM2,
  );
  if (clusters.length === 0) return [];

  // ----- Títulos -----
  const titles: Array<{ index: number; title: FloorTitle; height: number }> = [];
  plan.texts.forEach((text, index) => {
    if (text.owner >= 0 && prepared.insertRole[text.owner] === "symbol") return;
    const parsed = parseFloorTitle(text.text);
    if (parsed) titles.push({ index, title: { ...parsed, text: text.text.trim(), position: text.position }, height: text.height });
  });
  /** Lo lejos que queda un título de un dibujo (los títulos suelen ir debajo). */
  const titleDistance = (box: Box, position: Point2): number => {
    const gap = pointBoxGap(box, position);
    const below = position.y < box.minY && position.x >= box.minX && position.x <= box.maxX;
    return below ? gap * 0.8 : gap;
  };
  const titleOf = new Map<number, { index: number; title: FloorTitle; height: number; distance: number }>();
  for (const candidate of titles) {
    let best = -1;
    let bestDistance = Infinity;
    // Un texto dentro del dibujo suele ser el rótulo de una estancia o de una
    // vivienda («ÁTICO A»): solo vale como título si lo parece del todo
    // («PLANTA ÁTICO») y, aun así, gana cualquier título de fuera.
    const fullTitle = /^(planta|plantas|pl|p|nivel|level|floor)\b/.test(normalizeTitle(candidate.title.text));
    const container = clusters.findIndex((cluster) => pointBoxGap(cluster.box, candidate.title.position) === 0);
    if (container >= 0 && !fullTitle) continue;
    clusters.forEach((cluster, index) => {
      if (container >= 0 && index !== container) return;
      const inside = index === container;
      const reachM = Math.max(TITLE_REACH.minM, TITLE_REACH.share * Math.min(cluster.box.maxX - cluster.box.minX, cluster.box.maxY - cluster.box.minY));
      const distance = titleDistance(cluster.box, candidate.title.position) + (inside ? reachM : 0);
      if (distance <= 2 * reachM && (inside || distance <= reachM) && distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });
    if (best < 0) continue;
    const previous = titleOf.get(best);
    // Si hay dos títulos para el mismo dibujo, el más cercano; a igualdad, el más grande.
    if (!previous || bestDistance < previous.distance - 0.5 || (Math.abs(bestDistance - previous.distance) <= 0.5 && candidate.height > previous.height)) {
      titleOf.set(best, { ...candidate, distance: bestDistance });
    }
  }
  if (clusters.length === 1) {
    const found = titleOf.get(0) ?? null;
    return [{ box: clusters[0].box, region: clusters[0].box, wallM: clusters[0].wallM, title: found?.title ?? null, titleText: found?.index ?? -1 }];
  }

  // ----- Grupos pequeños sin título junto a una planta: son parte de ella -----
  const largestArea = Math.max(...clusters.map((cluster) => boxArea(cluster.box)));
  const titled = clusters.map((_, index) => titleOf.has(index));
  const keep = clusters.map(() => true);
  clusters.forEach((cluster, index) => {
    if (titled[index]) return;
    const small = boxArea(cluster.box) < SMALL_FLOOR_SHARE * largestArea;
    // Con títulos en el plano, todo lo que no tenga el suyo y quede cerca de una planta titulada es parte de ella.
    let host = -1;
    let hostGap = Infinity;
    clusters.forEach((other, otherIndex) => {
      if (otherIndex === index || !keep[otherIndex]) return;
      if (titleOf.size > 0 && !titled[otherIndex]) return;
      if (titleOf.size === 0 && boxArea(other.box) <= boxArea(cluster.box)) return;
      const gap = boxGap(cluster.box, other.box);
      if (gap < hostGap) {
        hostGap = gap;
        host = otherIndex;
      }
    });
    if (host >= 0 && small && hostGap <= ATTACH_GAP_M) {
      clusters[host] = { box: mergeBoxes(clusters[host].box, cluster.box), wallM: clusters[host].wallM + cluster.wallM };
      keep[index] = false;
    }
  });
  const kept = clusters
    .map((cluster, index) => ({ cluster, title: titleOf.get(index) ?? null }))
    .filter((_, index) => keep[index]);

  // ----- Zona de cada planta: su recuadro con margen, sin pisar a las vecinas -----
  const candidates: FloorCandidate[] = kept.map(({ cluster, title }) => ({
    box: cluster.box,
    region: {
      minX: cluster.box.minX - REGION_MARGIN_M,
      minY: cluster.box.minY - REGION_MARGIN_M,
      maxX: cluster.box.maxX + REGION_MARGIN_M,
      maxY: cluster.box.maxY + REGION_MARGIN_M,
    },
    wallM: cluster.wallM,
    title: title?.title ?? null,
    titleText: title?.index ?? -1,
  }));
  for (let i = 0; i < candidates.length; i++) {
    for (let j = 0; j < candidates.length; j++) {
      if (i === j) continue;
      const a = candidates[i];
      const b = candidates[j].box;
      // Si la vecina queda a un lado, el margen se corta a mitad del hueco.
      const overlapY = a.box.minY < b.maxY && b.minY < a.box.maxY;
      const overlapX = a.box.minX < b.maxX && b.minX < a.box.maxX;
      if (overlapY && b.minX >= a.box.maxX) a.region.maxX = Math.min(a.region.maxX, (a.box.maxX + b.minX) / 2);
      if (overlapY && b.maxX <= a.box.minX) a.region.minX = Math.max(a.region.minX, (a.box.minX + b.maxX) / 2);
      if (overlapX && b.minY >= a.box.maxY) a.region.maxY = Math.min(a.region.maxY, (a.box.maxY + b.minY) / 2);
      if (overlapX && b.maxY <= a.box.minY) a.region.minY = Math.max(a.region.minY, (a.box.minY + b.maxY) / 2);
    }
  }
  // Orden de lectura en el papel: por filas de arriba abajo y, en cada fila, de izquierda a derecha.
  candidates.sort((a, b) => {
    const sameRow = a.box.minY < b.box.maxY && b.box.minY < a.box.maxY;
    if (sameRow) return a.box.minX - b.box.minX;
    return b.box.maxY - a.box.maxY;
  });
  return candidates;
}

/** Por debajo de esta superficie, en m², se lee todo el dibujo aunque haya restos lejos: cabe con todo detalle. */
const FAR_PIECES_AREA_M2 = 1000;
/** Y por encima, si todo el dibujo ocupa más de tantas veces lo que ocupa la planta. */
const FAR_PIECES_RATIO = 4;

/**
 * Zona que se lee en un archivo con una sola planta: `null` (todo el dibujo) o,
 * si hay restos tan lejos que la planta quedaría minúscula en la cuadrícula, la
 * de la planta. Esos restos no son otra planta: si lo fueran, habría dos.
 */
export function singleFloorRegion(prepared: PreparedPlan, { box }: FloorCandidate): FloorRegion | null {
  const all = emptyBox();
  for (const segment of prepared.plan.segments) {
    const role = prepared.pieceRole(segment.layer, segment.owner);
    if (role !== "wall" && role !== "opening") continue;
    growBox(all, segment.a.x, segment.a.y);
    growBox(all, segment.b.x, segment.b.y);
  }
  if (boxArea(all) <= Math.max(FAR_PIECES_AREA_M2, FAR_PIECES_RATIO * boxArea(box))) return null;
  return { minX: box.minX - REGION_MARGIN_M, minY: box.minY - REGION_MARGIN_M, maxX: box.maxX + REGION_MARGIN_M, maxY: box.maxY + REGION_MARGIN_M };
}

// ---------------------------------------------------------------------------
// Superponer plantas
// ---------------------------------------------------------------------------

export interface FloorAlignment {
  /** Lo que hay que sumar a las coordenadas de la planta para ponerla sobre la de referencia, en metros. */
  offset: Point2;
  /** Parte de las puntas de muro que coinciden (0 a 1). */
  share: number;
  /** `true` si la superposición sale de los muros; `false` si se han centrado por no encontrar coincidencias. */
  matched: boolean;
}

/** Puntas de muro sin repetir, con la longitud del muro más largo que llega a cada una. */
function wallEnds(walls: Segment[]): Array<{ point: Point2; weight: number }> {
  const ends = new Map<string, { point: Point2; weight: number }>();
  for (const wall of walls) {
    const length = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
    for (const point of [wall.a, wall.b]) {
      const key = `${Math.round(point.x * 100)},${Math.round(point.y * 100)}`;
      const entry = ends.get(key);
      if (!entry) ends.set(key, { point, weight: length });
      else entry.weight = Math.max(entry.weight, length);
    }
  }
  return [...ends.values()];
}

/** Toma `count` elementos repartidos de una lista ya ordenada. */
function spread<T>(items: T[], count: number): T[] {
  if (items.length <= count) return items;
  const result: T[] = [];
  for (let i = 0; i < count; i++) result.push(items[Math.floor((i * items.length) / count)]);
  return result;
}

/**
 * Calcula cuánto hay que mover los muros `moving` para que coincidan con
 * `reference`: cada pareja de puntas vota por un desplazamiento y gana el que
 * hace coincidir más puntas. Si no coincide casi nada, se centran.
 */
export function alignWalls(reference: Segment[], moving: Segment[]): FloorAlignment {
  const refEnds = wallEnds(reference);
  const movEnds = wallEnds(moving);
  const center = (ends: Array<{ point: Point2 }>): Point2 => {
    const box = emptyBox();
    for (const end of ends) growBox(box, end.point.x, end.point.y);
    return Number.isFinite(box.minX) ? { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 } : { x: 0, y: 0 };
  };
  const refCenter = center(refEnds);
  const movCenter = center(movEnds);
  const centered = { x: refCenter.x - movCenter.x, y: refCenter.y - movCenter.y };
  if (refEnds.length === 0 || movEnds.length === 0) return { offset: centered, share: 0, matched: false };

  // Índice de las puntas de referencia en casillas, para comprobar coincidencias.
  const cell = ALIGN_MATCH_M * 2;
  const grid = new Map<string, Array<{ point: Point2; weight: number }>>();
  for (const end of refEnds) {
    const key = `${Math.floor(end.point.x / cell)},${Math.floor(end.point.y / cell)}`;
    const list = grid.get(key);
    if (list) list.push(end);
    else grid.set(key, [end]);
  }
  const refNear = (x: number, y: number): { point: Point2; weight: number } | null => {
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const end of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          if (Math.abs(end.point.x - x) <= ALIGN_MATCH_M && Math.abs(end.point.y - y) <= ALIGN_MATCH_M) return end;
        }
      }
    }
    return null;
  };
  const byWeight = (a: { weight: number }, b: { weight: number }) => b.weight - a.weight;
  const refSample = spread([...refEnds].sort(byWeight), ALIGN_SAMPLE);
  const movSample = spread([...movEnds].sort(byWeight), ALIGN_SAMPLE);
  const check = spread([...movEnds].sort(byWeight), ALIGN_CHECK);

  // Votos.
  const votes = new Map<string, { count: number; sumX: number; sumY: number }>();
  for (const ref of refSample) {
    for (const mov of movSample) {
      const dx = ref.point.x - mov.point.x;
      const dy = ref.point.y - mov.point.y;
      const key = `${Math.round(dx / ALIGN_BIN_M)},${Math.round(dy / ALIGN_BIN_M)}`;
      const entry = votes.get(key);
      if (entry) {
        entry.count++;
        entry.sumX += dx;
        entry.sumY += dy;
      } else {
        votes.set(key, { count: 1, sumX: dx, sumY: dy });
      }
    }
  }
  // Cada propuesta se afina con las puntas que coinciden. Cuenta más una punta
  // de un muro largo (la fachada, la caja de escalera) que la de un tabique:
  // dos plantas con la tabiquería distinta comparten sobre todo los muros largos.
  const proposals = [...votes.values()].sort((a, b) => b.count - a.count).slice(0, 16);
  let best: { offset: Point2; count: number; weight: number } | null = null;
  const tried: Array<{ offset: Point2; count: number; weight: number }> = [];
  for (const proposal of proposals) {
    let offset = { x: proposal.sumX / proposal.count, y: proposal.sumY / proposal.count };
    let count = 0;
    let weight = 0;
    let sumX = 0;
    let sumY = 0;
    for (const end of check) {
      const near = refNear(end.point.x + offset.x, end.point.y + offset.y);
      if (!near) continue;
      count++;
      weight += Math.min(end.weight, near.weight);
      sumX += near.point.x - end.point.x;
      sumY += near.point.y - end.point.y;
    }
    if (count > 0) offset = { x: sumX / count, y: sumY / count };
    tried.push({ offset, count, weight });
    const closer = best && Math.hypot(offset.x - centered.x, offset.y - centered.y) < Math.hypot(best.offset.x - centered.x, best.offset.y - centered.y);
    if (!best || weight > best.weight + 1e-9 || (Math.abs(weight - best.weight) <= 1e-9 && closer)) best = { offset, count, weight };
  }
  const share = best ? best.count / Math.min(refEnds.length, check.length) : 0;
  if (!best) return { offset: centered, share, matched: false };
  if (share < ALIGN_MIN_SHARE) {
    const winner = best;
    const others = tried.filter((item) => Math.hypot(item.offset.x - winner.offset.x, item.offset.y - winner.offset.y) > ALIGN_SAME_M);
    const runnerUp = Math.max(0, ...others.map((item) => item.weight));
    const runnerUpCount = Math.max(0, ...others.map((item) => item.count));
    const refBox = emptyBox();
    for (const end of refEnds) growBox(refBox, end.point.x, end.point.y);
    const movBox = emptyBox();
    for (const end of movEnds) growBox(movBox, end.point.x + winner.offset.x, end.point.y + winner.offset.y);
    const sameOutline =
      Math.abs(refBox.minX - movBox.minX) <= ALIGN_BOX_M &&
      Math.abs(refBox.maxX - movBox.maxX) <= ALIGN_BOX_M &&
      Math.abs(refBox.minY - movBox.minY) <= ALIGN_BOX_M &&
      Math.abs(refBox.maxY - movBox.maxY) <= ALIGN_BOX_M;
    const clear =
      winner.weight >= ALIGN_MARGIN * runnerUp ||
      (winner.weight >= ALIGN_CLEAR_MARGIN.weight * runnerUp && winner.count >= ALIGN_CLEAR_MARGIN.count * runnerUpCount) ||
      sameOutline;
    if (winner.count < ALIGN_MIN_MATCHES || !clear) return { offset: centered, share, matched: false };
  }
  return { offset: best.offset, share, matched: true };
}
