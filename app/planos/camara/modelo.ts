// Modelo de la instalación para verlo con la cámara, a tamaño real: los tubos
// con su diámetro, las cajas y los mecanismos, y sobre el suelo una línea al
// pie de las paredes que sirve para cuadrarlo con la estancia de verdad.
//
// Sale de las mismas piezas que el visor 3D (`datos.ts`), pero aquí los muros
// no se dibujan (taparían los de verdad) y cada pieza se deja hecha en metros:
// el visor del iPhone no tiene los sombreadores que en la web ponen el grueso de
// los tubos y matan los cantos. Las piezas del mismo color van juntas, que así
// son pocas y se mueven sueltas en el móvil.

import * as THREE from "three";
import type { BuildingAnalysis } from "@/lib/planos/edificio";
import { roomIdAt } from "@/lib/planos/escena";
import type { FloorMap } from "@/lib/planos/estancias";
import type { CameraMesh } from "@/lib/planos/camara/usdz";
import { SYMBOL_KEYS } from "../simbolos-mecanismos";
import { channelFilter, type ChannelFilterBy } from "../visor/canales";
import { buildingFrame, placerOf, SEGMENT_STRIDE, type FloorInstall, type Placer } from "../visor/datos";
import { bevelBox, bevelCylinder, GLOW, lampDome, socketFace } from "../visor/geometrias";
import { linearRgb, roomSlot, type InstanceKind } from "../visor/piezas";
import { buildTubes, type TubeSegment } from "../visor/tubos";
import { SHEET, toLocal, type LocalFrame, type Mount } from "./colocar";

/** Qué tubos se llevan. */
export interface ShownRequest {
  building: BuildingAnalysis;
  install: FloorInstall;
  /** Solo lo de esta estancia, o `null` para toda la planta. */
  roomId: number | null;
  /** Lo que está apagado en la leyenda del 3D. */
  hidden: ReadonlySet<string>;
  filterBy: ChannelFilterBy;
}

export interface ModelRequest extends ShownRequest {
  /** Tipos de mecanismo apagados en la suya. */
  hiddenSymbols: ReadonlySet<string>;
  frame: LocalFrame;
  mount: Mount;
}

/** Color de las ayudas para cuadrar el modelo: el flúor de la web. */
const GUIDE_COLOR = "#d7f53b";
/** Luz propia de cada cosa: los tubos y los mecanismos se ven a oscuras sin perder las sombras; las ayudas y los difusores, siempre. */
const GLOW_SHARE = { piece: 0.12, tube: 0.25, guide: 0.8 };
/** Por encima del techo solo interesa el arranque de lo que sube a otra planta. */
const ABOVE_CEILING_M = 0.3;
/** Trozos en los que se mira por qué estancia va un tubo. */
const STEP_M = 0.05;
/** Lo más lejos de una estancia que puede ir un tubo suyo: el grueso de un muro. */
const WALL_REACH_M = 0.24;
/** Línea del suelo: ancho y alto. */
const LINE_WIDTH_M = 0.02;
const LINE_HEIGHT_M = 0.004;
/** Trozos en los que se mira a qué lado de un muro hay estancia, y a qué distancia. */
const FACE_PIECE_M = 0.05;
const FACE_PROBES_M = [0.05, 0.09];

/** Junta triángulos del mismo color y acabado. */
class Paint {
  private groups = new Map<string, { color: [number, number, number]; glow: number; roughness: number; positions: number[]; normals: number[]; index: number[] }>();

  group(color: readonly [number, number, number], glow: number, roughness: number) {
    const key = `${color.map((channel) => channel.toFixed(4)).join()}|${glow}|${roughness}`;
    let group = this.groups.get(key);
    if (!group) this.groups.set(key, (group = { color: [...color], glow, roughness, positions: [], normals: [], index: [] }));
    return group;
  }

  /** Caja recta entre dos esquinas, en los ejes de `corners` (mundo o sitio). */
  box(min: readonly number[], max: readonly number[], color: string, glow: number) {
    const group = this.group(linearRgb(color), glow, 0.6);
    for (let axis = 0; axis < 3; axis++) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      for (const side of [0, 1]) {
        const first = group.positions.length / 3;
        for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
          const corner = [0, 0, 0];
          corner[axis] = side ? max[axis] : min[axis];
          corner[u] = a ? max[u] : min[u];
          corner[v] = b ? max[v] : min[v];
          const normal = [0, 0, 0];
          normal[axis] = side ? 1 : -1;
          group.positions.push(...corner);
          group.normals.push(...normal);
        }
        if (side) group.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
        else group.index.push(first, first + 2, first + 1, first, first + 3, first + 2);
      }
    }
  }

  /** `frame`: los ejes a los que hay que pasarlo, si estaba en el mundo. */
  done(frame: LocalFrame | null): CameraMesh[] {
    return [...this.groups.values()]
      .filter((group) => group.index.length > 0)
      .map(({ color, glow, roughness, positions, normals, index }) => {
        const [at, facing] = [Float32Array.from(positions), Float32Array.from(normals)];
        return { color, glow, roughness, positions: frame ? toLocal(at, frame) : at, normals: frame ? toLocal(facing, frame, true) : facing, index: Uint32Array.from(index) };
      });
  }
}

// ---------------------------------------------------------------------------
// Tubos
// ---------------------------------------------------------------------------

/** Estancia de la que es un sitio de la planta: la que pisa o, dentro de un muro, la que tiene más cerca. */
function nearestRoom(map: FloorMap, x: number, y: number): number {
  const here = roomIdAt(map, x, y);
  if (here > 0) return here;
  const step = Math.max(0.02, map.grid.cell / 2);
  for (let reach = step; reach <= WALL_REACH_M; reach += step) {
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * Math.PI * 2;
      const id = roomIdAt(map, x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
      if (id > 0) return id;
    }
  }
  return 0;
}

/** Trozos de un tramo que cumplen algo, mirándolo de `STEP_M` en `STEP_M`: pares de 0 a 1. */
function spans(lengthM: number, keep: (t: number) => boolean): Array<[number, number]> {
  const steps = Math.max(1, Math.ceil(lengthM / STEP_M));
  const result: Array<[number, number]> = [];
  for (let i = 0; i < steps; i++) {
    if (!keep((i + 0.5) / steps)) continue;
    const last = result[result.length - 1];
    if (last && last[1] === i / steps) last[1] = (i + 1) / steps;
    else result.push([i / steps, (i + 1) / steps]);
  }
  return result;
}

/** Los tramos de tubo que se enseñan, cortados donde salen de la estancia o de la planta. */
function shownSegments({ building, install, roomId }: ShownRequest, place: Placer, shown: (channel: number) => boolean): TubeSegment[] {
  const floor = building.floors[install.floorIndex];
  const map = floor.analysis.floor;
  const top = place.y(floor.analysis.options.ceilingHeightM + ABOVE_CEILING_M);
  const [x0, z0] = [place.x(0), place.z(0)];
  const result: TubeSegment[] = [];
  for (let i = 0; i < install.segments.length; i += SEGMENT_STRIDE) {
    const [ax, ay, az, bx, by, bz, channel, pointId, part] = install.segments.subarray(i, i + SEGMENT_STRIDE);
    if (!shown(channel)) continue;
    const length = Math.hypot(bx - ax, by - ay, bz - az);
    const upright = Math.hypot(bx - ax, bz - az) < 1e-4;
    const inRoom = (t: number) => roomId === null || nearestRoom(map, ax + (bx - ax) * t - x0, -(az + (bz - az) * t - z0)) === roomId;
    // Una bajada está entera en su estancia o fuera de ella.
    if (upright && !inRoom(0.5)) continue;
    const inside = (t: number) => ay + (by - ay) * t <= top && (upright || inRoom(t));
    for (const [from, to] of spans(length, inside)) {
      const at = (t: number): [number, number, number] => [ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t];
      const [a, b] = [at(from), at(to)];
      result.push({ ax: a[0], ay: a[1], az: a[2], bx: b[0], by: b[1], bz: b[2], channel, floorA: 0, floorB: 0, pointId, part });
    }
  }
  return result;
}

function addTubes(paint: Paint, install: FloorInstall, segments: TubeSegment[]) {
  const { attributes, index } = buildTubes(segments, () => 0).conduits;
  if (!index) return;
  const { position, normal, aChannel } = attributes;
  /** Vértice nuevo de cada uno: los de un tubo van todos con su circuito. */
  const moved = new Int32Array(position.length / 3).fill(-1);
  for (const old of index) {
    const channel = install.channels[aChannel[old]];
    const group = paint.group(linearRgb(channel.color), GLOW_SHARE.tube, 0.45);
    if (moved[old] < 0) {
      moved[old] = group.positions.length / 3;
      for (let axis = 0; axis < 3; axis++) {
        const facing = normal[old * 3 + axis];
        // El eje del tubo, y de él su grueso de verdad.
        group.positions.push(position[old * 3 + axis] + facing * channel.radiusM);
        group.normals.push(facing);
      }
    }
    group.index.push(moved[old]);
  }
}

// ---------------------------------------------------------------------------
// Mecanismos
// ---------------------------------------------------------------------------

/** Pieza de partida de cada tipo de copia. El cristal del cuadro no se lleva: con la cámara solo estorba. */
function basePieces(): Partial<Record<InstanceKind, THREE.BufferGeometry>> {
  return { litBox: bevelBox(), unlitBox: bevelBox(GLOW.own), litCylinder: bevelCylinder(16), socketFace: socketFace(24), lampDome: lampDome(20, 4) };
}

/** El canto matado no pasa de esta parte del lado de la pieza (como en el visor). */
const MAX_BEVEL_SHARE = 0.46;
/** El fondo de un enchufe se oscurece por escalones: cada uno es un color. */
const TONE_STEPS = 4;

function addPieces(paint: Paint, { install, roomId }: ShownRequest, shown: (channel: number, symbol: number) => boolean) {
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Matrix3();
  const point = new THREE.Vector3();
  const size = new THREE.Vector3();
  for (const [kind, geometry] of Object.entries(basePieces()) as Array<[InstanceKind, THREE.BufferGeometry]>) {
    const chunk = install.instances[kind];
    if (!chunk) continue;
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const inset = geometry.getAttribute("aInset");
    const index = geometry.getIndex()!;
    const { whole, plain } = geometry.userData as { whole: { start: number; count: number }; plain: { start: number; count: number } };
    for (let copy = 0; copy < chunk.count; copy++) {
      if (!shown(chunk.channels[copy], chunk.symbols[copy])) continue;
      // La luz de cada copia sale de su estancia: ese número dice en cuál está.
      if (roomId !== null && chunk.lights[copy * 4 + 2] !== roomSlot(roomId)) continue;
      const bevel = chunk.lights[copy * 4 + 3];
      matrix.fromArray(chunk.matrices, copy * 16);
      turn.getNormalMatrix(matrix);
      size.setFromMatrixScale(matrix);
      const color = chunk.colors.subarray(copy * 3, copy * 3 + 3);
      const range = kind === "litBox" && bevel === 0 ? plain : whole;
      const moved = new Map<string, number>();
      for (let i = range.start; i < range.start + range.count; i += 3) {
        const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
        // El tono de un triángulo, el de su esquina más oscura.
        const own = inset.getW(corners[0]) >= GLOW.own;
        const tone = own ? 1 : Math.ceil(Math.min(...corners.map((corner) => inset.getW(corner))) * TONE_STEPS) / TONE_STEPS;
        const glow = kind === "lampDome" ? GLOW_SHARE.guide : own ? GLOW_SHARE.tube : GLOW_SHARE.piece;
        const group = paint.group([color[0] * tone, color[1] * tone, color[2] * tone], glow, 0.55);
        for (const corner of corners) {
          const key = `${tone}|${corner}`;
          let at = moved.get(key);
          if (at === undefined) {
            at = group.positions.length / 3;
            moved.set(key, at);
            const tuck = (value: number, side: number) => value * Math.min(bevel / Math.max(side, 1e-6), MAX_BEVEL_SHARE);
            point.set(position.getX(corner) + tuck(inset.getX(corner), size.x), position.getY(corner) + tuck(inset.getY(corner), size.y), position.getZ(corner) + tuck(inset.getZ(corner), size.z)).applyMatrix4(matrix);
            group.positions.push(point.x, point.y, point.z);
            point.set(normal.getX(corner), normal.getY(corner), normal.getZ(corner)).applyNormalMatrix(turn);
            group.normals.push(point.x, point.y, point.z);
          }
          group.index.push(at);
        }
      }
    }
    geometry.dispose();
  }
}

// ---------------------------------------------------------------------------
// Ayudas para cuadrarlo
// ---------------------------------------------------------------------------

/** Línea en el suelo al pie de cada pared, por el lado de la estancia y con los pasos de puerta abiertos. */
function addFloorLines(paint: Paint, { building, install, roomId }: ShownRequest, place: Placer) {
  const { analysis } = building.floors[install.floorIndex];
  const wanted = (x: number, y: number) => {
    const id = roomIdAt(analysis.floor, x, y);
    return id > 0 && (roomId === null || id === roomId);
  };
  const group = paint.group(linearRgb(GUIDE_COLOR), GLOW_SHARE.guide, 0.6);
  for (const { a, b } of analysis.geometry.walls) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < FACE_PIECE_M) continue;
    const [ux, uy] = [(b.x - a.x) / length, (b.y - a.y) / length];
    for (const side of [1, -1]) {
      const [nx, ny] = [-uy * side, ux * side];
      const pieces = Math.ceil(length / FACE_PIECE_M);
      let start = -1;
      for (let i = 0; i <= pieces; i++) {
        const middle = ((i + 0.5) / pieces) * length;
        const inside = i < pieces && FACE_PROBES_M.some((reach) => wanted(a.x + ux * middle + nx * reach, a.y + uy * middle + ny * reach));
        if (inside && start < 0) start = i;
        if (inside || start < 0) continue;
        const [from, to] = [(start / pieces) * length, (i / pieces) * length];
        start = -1;
        // Tira tumbada: sus cuatro esquinas, desde la pared hacia la estancia.
        const first = group.positions.length / 3;
        for (const [along, out] of [[from, 0], [to, 0], [to, LINE_WIDTH_M], [from, LINE_WIDTH_M]]) {
          group.positions.push(place.x(a.x + ux * along + nx * out), place.y(LINE_HEIGHT_M), place.z(a.y + uy * along + ny * out));
          group.normals.push(0, 1, 0);
        }
        // Boca arriba, mire hacia donde mire la pared.
        if (side > 0) group.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
        else group.index.push(first, first + 2, first + 1, first, first + 3, first + 2);
      }
    }
  }
}

/** Marca del sitio que se busca: una diana en el suelo o un marco alrededor del dibujo de la hoja, para ver si ha caído bien. */
function anchorMark(mount: Mount): CameraMesh[] {
  const paint = new Paint();
  const box = (min: number[], max: number[]) => paint.box(min, max, GUIDE_COLOR, GLOW_SHARE.guide);
  if (mount === "floor") {
    // Una cruz contra la pared y una flecha que la señala.
    box([-0.15, 0, 0], [0.15, 0.006, 0.02]);
    box([-0.01, 0, 0.02], [0.01, 0.006, 0.3]);
  } else {
    const [w, h, line, thick] = [SHEET.widthM / 2, SHEET.heightM / 2, 0.004, 0.003];
    box([-w - line, 0, -h - line], [w + line, thick, -h]);
    box([-w - line, 0, h], [w + line, thick, h + line]);
    box([-w - line, 0, -h], [-w, thick, h]);
    box([w, 0, -h], [w + line, thick, h]);
  }
  return paint.done(null);
}

/** Qué canales (los circuitos o las redes de `install.channels`) no están apagados en la leyenda del 3D. */
function channelsOn({ building, install, hidden, filterBy }: ShownRequest): (channel: number) => boolean {
  const codes = new Map(building.circuits.map((circuit) => [circuit.id, circuit.code]));
  const off = install.channels.map(({ key }) => {
    const filter = channelFilter(key, filterBy, (id) => codes.get(id));
    return filter !== null && hidden.has(filter);
  });
  return (channel) => channel < 0 || !off[channel];
}

const placeOf = ({ building, install }: ShownRequest) => placerOf(building.floors[install.floorIndex], buildingFrame(building));

/** Canales que tienen algún tubo en el modelo (su número en `install.channels`), para la leyenda. */
export function shownChannels(request: ShownRequest): number[] {
  const segments = shownSegments(request, placeOf(request), channelsOn(request));
  return [...new Set(segments.map((segment) => segment.channel))].sort((a, b) => a - b);
}

/** Todo el modelo, en los ejes del sitio del que se cuelga. */
export function buildCameraModel(request: ModelRequest): CameraMesh[] {
  const { install, hiddenSymbols, frame, mount } = request;
  const place = placeOf(request);
  const channelShown = channelsOn(request);
  const symbolShown = (symbol: number) => symbol < 0 || !hiddenSymbols.has(SYMBOL_KEYS[symbol]);
  const paint = new Paint();
  addTubes(paint, install, shownSegments(request, place, channelShown));
  addPieces(paint, request, (channel, symbol) => channelShown(channel) && symbolShown(symbol));
  addFloorLines(paint, request, place);
  return [...paint.done(frame), ...anchorMark(mount)];
}
