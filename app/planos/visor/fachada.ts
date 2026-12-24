// Lo que envuelve un edificio en el modelo 3D: forjados con su forma y su grueso,
// petos, la acera, la cubierta y las fachadas con sus huecos cerrados.
//
// La forma sale de lib/planos/envolvente.ts, medida en el plano. Los acabados
// (revocos, carpintería, persianas, barandillas) no salen en una planta: son
// orientativos, para que se reconozca el edificio.
//
// Como datos.ts, se calcula en el trabajador: ni three.js ni página. Todo va en
// una sola malla que pinta un solo material (`fachada-vista.ts`): el papel de
// cada cara dice de qué está hecha.

import { openAirRooms, type Opening } from "@/lib/planos/carpinteria";
import type { Point2 } from "@/lib/planos/dxf";
import type { BuildingFloor } from "@/lib/planos/edificio";
import { isClosed, offsetLine, offsetRing, ringArea, triangulate, type FacadePanel, type Ring, type StoreyShape } from "@/lib/planos/envolvente";
import type { PlanScene } from "@/lib/planos/escena";
import { Floats, Indices, roomSlot, type MeshChunk } from "./piezas";

/** De qué es cada cara. El orden es el de la tabla de colores de `fachada-vista.ts`. */
export const SHELL_ROLE = {
  /** Canto del forjado, y lo que hay entre el techo de una planta y el forjado de encima. */
  band: 0,
  infill: 1,
  /** Suelo de una terraza y cara de abajo de un forjado. */
  deck: 2,
  under: 3,
  /** Fachada: revoco, aplacado de la planta baja, hormigón bajo la calle y cantos de los huecos. */
  plaster: 4,
  stone: 5,
  basement: 6,
  reveal: 7,
  /** Lo que cierra un hueco. */
  glass: 8,
  door: 9,
  garage: 10,
  railing: 11,
  sill: 12,
  /** Petos y su albardilla. */
  parapet: 13,
  coping: 14,
  roof: 15,
  pavement: 16,
  kerb: 17,
} as const;
export const SHELL_ROLES = 18;

/** Forjado, petos y acera de una planta: vienen con su base. */
export interface FloorShell {
  slab: MeshChunk;
  /** Acera: solo en la planta que pisa la calle, y solo se ve si no hay otra debajo. */
  street: MeshChunk | null;
}

/** Fachada y cubierta de una planta: se piden la primera vez que se cierra el edificio. */
export interface FloorFacade {
  floorIndex: number;
  walls: MeshChunk;
  /** De una planta que se repite, el resto de copias con sus suelos y techos: solo con otra planta (o la cubierta) encima, porque taparían la que se dibuja por dentro. */
  copies: MeshChunk | null;
  /** Los paños, para saber qué símbolos tapan (como las caras de muro de `facesData`): ax, az, bx, bz, desde, hasta, 0 y hacia dónde miran (x, z). */
  faces: Float32Array;
  /** Solo en la última planta. */
  roof: MeshChunk | null;
}

// ---------------------------------------------------------------------------
// Criterios de dibujo
// ---------------------------------------------------------------------------

/** Canto del forjado a la vista y lo que sobresale de la fachada. */
export const BAND_M = 0.3;
export const BAND_OUT_M = 0.035;
/** Lo que queda el forjado por debajo del suelo pintado de su planta (para que no se mezclen). */
const TOP_GAP_M = 0.004;
/** Peto de una terraza y de la cubierta, con su grueso. */
const PARAPET = { terraceM: 1.05, roofM: 0.9, thickM: 0.16 };
const COPING = { overM: 0.03, tallM: 0.05 };
/** Retranqueo de la carpintería: el eje del muro, sin pasar de esto. */
const RECESS_M = { min: 0.03, max: 0.14 };
const SILL_STONE = { outM: 0.035, tallM: 0.035, sideM: 0.04 };
/** Barandilla de una balconera que da a la calle. */
const RAILING = { tallM: 1.02, outM: 0.05, sideM: 0.05, lowM: 0.06 };
/** Acera alrededor del edificio. */
const STREET = { marginM: 1.7, radiusM: 0.9, topM: -0.05, tallM: 0.14, kerbM: 0.14 };
/** Lo que se cuenta con la acera al encuadrar el edificio (sus esquinas son redondeadas). */
export const STREET_FRAME_M = 0.9;
/** Una planta a esta altura o por debajo pisa la calle o está enterrada. */
const GROUND_M = 0.01;
/** Persiana echada, en tanto por uno, según lo que toque en cada ventana de un dormitorio. */
const SHUTTERS = [0, 0.3, 0, 0.16, 0, 0.5, 0, 0.24, 0, 0.7, 0.12];

// ---------------------------------------------------------------------------
// La malla
// ---------------------------------------------------------------------------

/** Punto del plano del edificio y su altura en el mundo. */
type Corner = readonly [point: Point2, y: number];

/** Sitio de una cara dentro de su paño: metros hasta sus cantos y desde el principio (`along`) o, en lo que cierra un hueco, un número suyo (`seed`). */
interface FaceFrame {
  from: number;
  to: number;
  low: number;
  high: number;
  along?: number;
  seed?: number;
}

/** Paso de coordenadas del edificio al mundo. */
export interface ShellPlacer {
  x: (buildingX: number) => number;
  z: (buildingY: number) => number;
  y: (h: number) => number;
}

/**
 * Malla de la envolvente. Atributos: position, normal, aFace (papel, sitio de su
 * estancia en la tabla de lámparas o, entre un techo y el forjado de encima, papel de
 * su fachada; metros a lo largo o, en un vidrio, un número suyo; y altura desde el
 * suelo de su planta), aPane (metros hasta los cantos de la cara: izquierdo, derecho, de abajo y
 * de arriba) y aFloor.
 */
class ShellMesh {
  private positions = new Floats(4096);
  private normals = new Floats(4096);
  private faces = new Floats(4096);
  private panes = new Floats(4096);
  private floors = new Floats(1024);
  private index = new Indices();
  private count = 0;
  constructor(
    private floorIndex: number,
    private place: ShellPlacer,
  ) {}

  private vertex([point, h]: Corner, normal: readonly [number, number, number], face: readonly [number, number, number], pane: readonly [number, number, number, number]): number {
    this.positions.push(this.place.x(point.x), this.place.y(h), this.place.z(point.y));
    this.normals.push(...normal);
    this.faces.push(face[0], face[1], face[2], h);
    this.panes.push(...pane);
    this.floors.push(this.floorIndex);
    return this.count++;
  }

  /**
   * Cara de cuatro esquinas: desde la de abajo a la izquierda y en sentido contrario
   * al reloj, vista desde donde se ve.
   */
  quad(corners: readonly [Corner, Corner, Corner, Corner], normal: readonly [number, number, number], role: number, room = 0, frame?: FaceFrame) {
    const [a, b, c, d] = corners;
    const wide = Math.hypot(b[0].x - a[0].x, b[0].y - a[0].y);
    const tall = Math.max(Math.abs(d[1] - a[1]), Math.hypot(d[0].x - a[0].x, d[0].y - a[0].y));
    const box: FaceFrame = frame ?? { from: 0, to: wide, low: 0, high: tall };
    const start = box.seed ?? box.along ?? 0;
    const end = box.seed ?? start + wide;
    const first = this.vertex(a, normal, [role, room, start], [box.from, box.to, box.low, box.high]);
    this.vertex(b, normal, [role, room, end], [box.from + wide, box.to - wide, box.low, box.high]);
    this.vertex(c, normal, [role, room, end], [box.from + wide, box.to - wide, box.low + tall, box.high - tall]);
    this.vertex(d, normal, [role, room, start], [box.from, box.to, box.low + tall, box.high - tall]);
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }

  /** Cara vertical de `a` a `b` (vistas desde fuera, de izquierda a derecha). */
  wall(a: Point2, b: Point2, low: number, high: number, role: number, room = 0, frame?: FaceFrame) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-4 || high - low < 1e-4) return;
    this.quad([[a, low], [b, low], [b, high], [a, high]], [(b.y - a.y) / length, 0, (b.x - a.x) / length], role, room, frame);
  }

  /** Cara horizontal entre dos bordes: `a` → `b` por el lado de fuera y `d` → `c` por el de dentro. */
  strip(a: Point2, b: Point2, c: Point2, d: Point2, y: number, role: number, up = true) {
    if (up) this.quad([[a, y], [b, y], [c, y], [d, y]], [0, 1, 0], role);
    else this.quad([[d, y], [c, y], [b, y], [a, y]], [0, -1, 0], role);
  }

  /** Superficie horizontal con sus huecos. */
  plate(rings: Ring[], y: number, role: number, up = true) {
    const { points, index } = triangulate(rings);
    const first = this.count;
    for (const point of points) this.vertex([point, y], [0, up ? 1 : -1, 0], [role, 0, 0], [9, 9, 9, 9]);
    for (let i = 0; i < index.length; i += 3) this.index.push(first + index[i], first + index[i + (up ? 1 : 2)], first + index[i + (up ? 2 : 1)]);
  }

  /** Canto de una superficie: una cara vertical por cada lado de sus contornos. */
  rim(rings: Ring[], low: number, high: number, role: number, room = 0) {
    for (const ring of rings) ring.forEach((a, i) => this.wall(a, ring[(i + 1) % ring.length], low, high, role, room));
  }

  /** Losa maciza: su canto a la vista y sus dos caras. */
  slab(rings: Ring[], low: number, high: number, top: number) {
    this.band(rings, low, high);
    this.plates(rings, low, high, top);
  }

  band(rings: Ring[], low: number, high: number) {
    this.rim(rings.map((ring) => offsetRing(ring, BAND_OUT_M)), low, high, SHELL_ROLE.band);
  }

  plates(rings: Ring[], low: number, high: number, top: number) {
    const edge = rings.map((ring) => offsetRing(ring, BAND_OUT_M));
    this.plate(edge, high, top);
    this.plate(edge, low, SHELL_ROLE.under, false);
  }

  /** Peto a lo largo de una línea que lleva lo macizo a su izquierda, con su albardilla. */
  parapet(line: Point2[], from: number, tall: number) {
    const inner = offsetLine(line, -PARAPET.thickM);
    const [lip, back] = [offsetLine(line, COPING.overM), offsetLine(line, -PARAPET.thickM - COPING.overM)];
    const top = from + tall - COPING.tallM;
    for (let i = 0; i + 1 < line.length; i++) {
      this.wall(line[i], line[i + 1], from, top, SHELL_ROLE.parapet);
      this.wall(inner[i + 1], inner[i], from, top, SHELL_ROLE.parapet);
      this.wall(lip[i], lip[i + 1], top, top + COPING.tallM, SHELL_ROLE.coping);
      this.wall(back[i + 1], back[i], top, top + COPING.tallM, SHELL_ROLE.coping);
      this.strip(lip[i], lip[i + 1], back[i + 1], back[i], top + COPING.tallM, SHELL_ROLE.coping);
    }
    if (isClosed(line)) return;
    // Las dos testas.
    const last = line.length - 1;
    this.wall(inner[0], line[0], from, top, SHELL_ROLE.parapet);
    this.wall(line[last], inner[last], from, top, SHELL_ROLE.parapet);
    this.wall(back[0], lip[0], top, top + COPING.tallM, SHELL_ROLE.coping);
    this.wall(lip[last], back[last], top, top + COPING.tallM, SHELL_ROLE.coping);
  }

  done(): MeshChunk {
    return {
      count: this.count,
      attributes: { position: this.positions.done(), normal: this.normals.done(), aFace: this.faces.done(), aPane: this.panes.done(), aFloor: this.floors.done() },
      index: this.index.done(),
    };
  }
}

// ---------------------------------------------------------------------------
// Forjados, petos y acera
// ---------------------------------------------------------------------------

export interface ShellWork {
  floor: BuildingFloor;
  floorIndex: number;
  scene: PlanScene;
  place: ShellPlacer;
  shape: StoreyShape;
  /** La de una copia sobre otra, en una planta que se repite. */
  copyShape: StoreyShape | null;
}

/** Rectángulo con las esquinas redondeadas. */
function roundedRect(minX: number, minY: number, maxX: number, maxY: number, radius: number): Ring {
  const ring: Ring = [];
  const steps = 6;
  for (const [cx, cy, from] of [[maxX - radius, minY + radius, -90], [maxX - radius, maxY - radius, 0], [minX + radius, maxY - radius, 90], [minX + radius, minY + radius, 180]] as const) {
    for (let i = 0; i <= steps; i++) {
      const angle = ((from + (90 * i) / steps) * Math.PI) / 180;
      ring.push({ x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius });
    }
  }
  return ring;
}

/** Si la planta pisa la calle: es la que lleva la acera. */
export const onStreet = (floor: BuildingFloor): boolean => Math.abs(floor.elevationM) <= GROUND_M;

/** De qué es la fachada de una planta. */
const wallRole = (floor: BuildingFloor): number => (floor.elevationM < -GROUND_M ? SHELL_ROLE.basement : floor.elevationM <= GROUND_M ? SHELL_ROLE.stone : SHELL_ROLE.plaster);

/** Alturas del suelo de cada copia de la planta. */
const copiesOf = (floor: BuildingFloor): number[] => Array.from({ length: Math.max(1, floor.repeat) }, (_, copy) => copy * floor.heightM);

export function buildShell(work: ShellWork): FloorShell {
  const { floor, floorIndex, scene, place, shape, copyShape } = work;
  const mesh = new ShellMesh(floorIndex, place);
  mesh.slab(shape.deck, -BAND_M, -TOP_GAP_M, SHELL_ROLE.deck);
  for (const line of shape.parapets) mesh.parapet(line, -TOP_GAP_M, PARAPET.terraceM);
  const copies = copiesOf(floor);
  copies.forEach((h, copy) => {
    // De las copias, solo el canto: se ve por dentro la primera, y sus suelos la taparían.
    if (copy > 0 && copyShape) mesh.band(copyShape.deck, h - BAND_M, h - TOP_GAP_M);
    // Del techo de la planta al forjado de la de encima.
    if (floor.heightM - BAND_M <= scene.ceilingM + 0.01) return;
    const [low, high] = [h + scene.ceilingM, h + floor.heightM - BAND_M];
    // El de la última copia solo se ve si se ve la planta de encima: lleva apuntado de qué es su fachada.
    if (copy + 1 < copies.length) mesh.rim(shape.covered, low, high, wallRole(floor));
    else mesh.rim(shape.covered, low, high, SHELL_ROLE.infill, wallRole(floor));
  });

  let street: MeshChunk | null = null;
  const outer = shape.deck.filter((ring) => ringArea(ring) > 0);
  if (onStreet(floor) && outer.length > 0) {
    const xs = outer.flatMap((ring) => ring.map((at) => at.x));
    const ys = outer.flatMap((ring) => ring.map((at) => at.y));
    const m = STREET.marginM;
    const box = [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m] as const;
    const edge = roundedRect(...box, STREET.radiusM);
    const inner = offsetRing(edge, -STREET.kerbM);
    const ground = new ShellMesh(floorIndex, place);
    ground.rim([edge], STREET.topM - STREET.tallM, STREET.topM, SHELL_ROLE.kerb);
    edge.forEach((a, i) => {
      const next = (i + 1) % edge.length;
      ground.strip(a, edge[next], inner[next], inner[i], STREET.topM, SHELL_ROLE.kerb);
    });
    // Debajo del edificio no se ve: la acera lleva su hueco.
    ground.plate([inner, ...outer.map((ring) => [...ring].reverse())], STREET.topM, SHELL_ROLE.pavement);
    street = ground.done();
  }
  return { slab: mesh.done(), street };
}

// ---------------------------------------------------------------------------
// Fachadas
// ---------------------------------------------------------------------------

/** Qué cierra un hueco visto desde la calle. */
function closureOf(opening: Opening, room: { type: string } | undefined, seed: number): number {
  if (opening.kind === "garage") return SHELL_ROLE.garage;
  if (opening.kind === "door") return SHELL_ROLE.door;
  if (opening.kind !== "window" && opening.kind !== "balcony") return SHELL_ROLE.glass;
  // Persiana a medio echar en alguna ventana de los dormitorios: lo que baja va en los decimales.
  const down = room?.type === "bedroom" ? SHUTTERS[seed % SHUTTERS.length] : 0;
  return SHELL_ROLE.glass + down * 0.99;
}

/** Un paño con sus huecos: el muro alrededor, sus cantos y lo que los cierra. */
function addPanel(mesh: ShellMesh, panel: FacadePanel, at: { base: number; topM: number; role: number; upper: boolean; seed: number }, floor: BuildingFloor, open: ReadonlySet<number>) {
  const { a, b, outward, holes } = panel;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  /** Punto del paño: metros desde `a` y hacia fuera. */
  const point = (s: number, out = 0): Point2 => ({ x: a.x + u.x * s + outward.x * out, y: a.y + u.y * s + outward.y * out });
  const { base, topM, role } = at;

  // El muro, partido en las mismas columnas y filas para que no queden rendijas.
  const columns = [0, ...holes.flatMap((hole) => [hole.from, hole.to]), length];
  const rows = [...new Set([0, topM, ...holes.flatMap(({ opening }) => [opening.sillM, Math.min(opening.topM, topM)])])].sort((one, other) => one - other);
  for (let i = 0; i + 1 < columns.length; i++) {
    const [from, to] = [columns[i], columns[i + 1]];
    const hole = i % 2 === 1 ? holes[(i - 1) / 2] : null;
    for (let row = 0; row + 1 < rows.length; row++) {
      const [low, high] = [rows[row], rows[row + 1]];
      if (hole && low >= hole.opening.sillM - 1e-6 && high <= hole.opening.topM + 1e-6) continue;
      mesh.wall(point(from), point(to), base + low, base + high, role, 0, { from, to: length - from, low, high: topM - low, along: from });
    }
  }

  holes.forEach((hole, index) => {
    const { opening, from, to } = hole;
    const top = Math.min(opening.topM, topM);
    const low = opening.sillM;
    const recess = Math.min(RECESS_M.max, Math.max(RECESS_M.min, hole.axisM));
    const room = floor.analysis.rooms.find((item) => item.id === (open.has(opening.rooms[0]) ? opening.rooms[1] : opening.rooms[0] || opening.rooms[1]));
    const slot = roomSlot(room?.id ?? 0);
    const wide = to - from;
    // Cantos del hueco: jambas, dintel y, abajo, el vierteaguas o el umbral.
    mesh.wall(point(from), point(from, -recess), base + low, base + top, SHELL_ROLE.reveal);
    mesh.wall(point(to, -recess), point(to), base + low, base + top, SHELL_ROLE.reveal);
    mesh.strip(point(from), point(to), point(to, -recess), point(from, -recess), base + top, SHELL_ROLE.reveal, false);
    if (low > 0) {
      const { outM, tallM, sideM } = SILL_STONE;
      const [s0, s1] = [Math.max(0.01, from - sideM), Math.min(length - 0.01, to + sideM)];
      mesh.strip(point(s0, outM), point(s1, outM), point(s1), point(s0), base + low, SHELL_ROLE.sill);
      mesh.strip(point(from), point(to), point(to, -recess), point(from, -recess), base + low, SHELL_ROLE.sill);
      mesh.wall(point(s0, outM), point(s1, outM), base + low - tallM, base + low, SHELL_ROLE.sill);
      mesh.wall(point(s0), point(s0, outM), base + low - tallM, base + low, SHELL_ROLE.sill);
      mesh.wall(point(s1, outM), point(s1), base + low - tallM, base + low, SHELL_ROLE.sill);
    } else mesh.strip(point(from), point(to), point(to, -recess), point(from, -recess), base + 0.002, SHELL_ROLE.sill);
    // Un número de cada hueco, para que no salgan todos calcados.
    const seed = ((room?.id ?? 0) * 31 + index * 17 + Math.round(from * 10) + at.seed * 101) % 997;
    mesh.wall(point(from, -recess), point(to, -recess), base + low, base + top, closureOf(opening, room, seed), slot, { from: 0, to: wide, low: 0, high: top - low, seed });
    // Una balconera que da a la calle en una planta alta lleva su barandilla.
    if (opening.kind === "balcony" && at.upper && !opening.rooms.some((id) => open.has(id))) {
      const [s0, s1] = [Math.max(0.02, from - RAILING.sideM), Math.min(length - 0.02, to + RAILING.sideM)];
      const [bottom, high] = [base + RAILING.lowM, base + RAILING.tallM];
      const rail = (a: Point2, b: Point2) => mesh.wall(a, b, bottom, high, SHELL_ROLE.railing, slot, { from: 0, to: Math.hypot(b.x - a.x, b.y - a.y), low: 0, high: high - bottom, seed });
      rail(point(s0, RAILING.outM), point(s1, RAILING.outM));
      rail(point(s0), point(s0, RAILING.outM));
      rail(point(s1, RAILING.outM), point(s1));
      mesh.strip(point(s0, RAILING.outM), point(s1, RAILING.outM), point(s1), point(s0), high, SHELL_ROLE.coping);
    }
  });
}

export function buildFacade(work: ShellWork, last: boolean): FloorFacade {
  const { floor, floorIndex, scene, place, shape, copyShape } = work;
  const walls = new ShellMesh(floorIndex, place);
  const others = copyShape ? new ShellMesh(floorIndex, place) : null;
  const open = openAirRooms(floor.analysis.rooms);
  const role = wallRole(floor);
  copiesOf(floor).forEach((base, copy) => {
    const mesh = copy > 0 && others ? others : walls;
    shape.facade.forEach((panel, i) => addPanel(mesh, panel, { base, topM: scene.ceilingM, role, upper: copy > 0 || floor.elevationM > GROUND_M, seed: (floorIndex + copy) * 5 + i }, floor, open));
    if (copy === 0 || !copyShape) return;
    mesh.plates(copyShape.deck, base - BAND_M, base - TOP_GAP_M, SHELL_ROLE.deck);
    for (const line of copyShape.parapets) mesh.parapet(line, base - TOP_GAP_M, PARAPET.terraceM);
  });

  let roof: MeshChunk | null = null;
  if (last) {
    const cover = new ShellMesh(floorIndex, place);
    const top = floor.repeat > 1 ? floor.repeat * floor.heightM : floor.heightM;
    const under = top - floor.heightM + scene.ceilingM;
    const low = Math.max(under, top - BAND_M);
    if (low > under + 0.01) cover.rim(shape.covered, under, low, role);
    cover.slab(shape.covered, low, top, SHELL_ROLE.roof);
    for (const ring of shape.covered) cover.parapet([...ring, ring[0]], top, PARAPET.roofM);
    roof = cover.done();
  }
  const faces = shape.facade.flatMap(({ a, b, outward }) => [place.x(a.x), place.z(a.y), place.x(b.x), place.z(b.y), 0, scene.ceilingM, 0, outward.x, -outward.y]);
  return { floorIndex, walls: walls.done(), copies: others?.done() ?? null, faces: Float32Array.from(faces), roof };
}
