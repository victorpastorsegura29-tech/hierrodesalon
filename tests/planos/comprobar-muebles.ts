// Comprobación de los muebles orientativos del modelo 3D. Se miran en el plano,
// sin usar nada del programa que los coloca: cada pieza dentro de su estancia, sin
// pisarse, sin tapar puertas, ventanas ni mecanismos, y dejando pasar de una
// puerta a otra.

import { analyzePlan, type PlanAnalysis } from "@/lib/planos/analizar";
import type { Point2 } from "@/lib/planos/dxf";
import { buildPlanScene, roomIdAt, type PlanScene } from "@/lib/planos/escena";
import { furnish, type FurniturePiece } from "@/lib/planos/mobiliario";

/** Un punto en los ejes de un mueble: a lo ancho y hacia donde mira. */
function local(piece: FurniturePiece, at: Point2): { across: number; ahead: number } {
  const [dx, dy] = [at.x - piece.x, at.y - piece.y];
  return { across: -dx * piece.facing.y + dy * piece.facing.x, ahead: dx * piece.facing.x + dy * piece.facing.y };
}

const covers = (piece: FurniturePiece, at: Point2, slack = 0): boolean => {
  const { across, ahead } = local(piece, at);
  return Math.abs(across) < piece.widthM / 2 - slack && Math.abs(ahead) < piece.depthM / 2 - slack;
};

/** Puntos repartidos por la huella de un mueble, metida `inset` hacia dentro. */
function footprint(piece: FurniturePiece, inset: number, step = 0.08): Point2[] {
  const list: Point2[] = [];
  const [w, d] = [Math.max(0, piece.widthM / 2 - inset), Math.max(0, piece.depthM / 2 - inset)];
  const [nw, nd] = [Math.max(1, Math.ceil((2 * w) / step)), Math.max(1, Math.ceil((2 * d) / step))];
  for (let i = 0; i <= nw; i++) {
    for (let j = 0; j <= nd; j++) {
      const [s, t] = [-w + (2 * w * i) / nw, -d + (2 * d * j) / nd];
      list.push({ x: piece.x - piece.facing.y * s + piece.facing.x * t, y: piece.y + piece.facing.x * s + piece.facing.y * t });
    }
  }
  return list;
}

/** Los que ocupan suelo: ni cuelgan de la pared ni son una alfombra ni van encima de otro. */
const standing = (piece: FurniturePiece): boolean => piece.kind !== "rug" && piece.baseM < 1 && !(piece.loose && piece.kind !== "chair" && piece.kind !== "officeChair");
const solidTop = (piece: FurniturePiece): number => piece.baseM + piece.heightM;

/** Va metido debajo o encima de otro a propósito: la silla en su mesa, el fregadero en su encimera. */
const nested = (one: FurniturePiece, other: FurniturePiece): boolean => {
  const pair = [one.kind, other.kind].sort().join("+");
  return pair === "chair+table" || pair === "desk+officeChair" || pair === "chair+chair";
};

export function furnitureProblems(analysis: PlanAnalysis, scene: PlanScene, pieces: FurniturePiece[]): string[] {
  const found: string[] = [];
  const name = (piece: FurniturePiece) => `${piece.kind} en ${analysis.rooms.find((room) => room.id === piece.room)?.name}`;
  const cell = analysis.floor.grid.cell;
  const slack = 0.02 + 1.5 * cell;
  const floorPieces = pieces.filter(standing);
  const byRoom = new Map<number, FurniturePiece[]>();
  for (const piece of floorPieces) byRoom.set(piece.room, [...(byRoom.get(piece.room) ?? []), piece]);

  for (const piece of pieces) {
    if (![piece.x, piece.y, piece.widthM, piece.depthM, piece.heightM, piece.baseM].every(Number.isFinite) || piece.widthM < (piece.kind === "cupboard" ? 0.02 : 0.2) || piece.depthM < (piece.kind === "mirror" ? 0.02 : 0.09)) found.push(`${name(piece)}: medidas raras`);
    if (Math.abs(Math.hypot(piece.facing.x, piece.facing.y) - 1) > 1e-6) found.push(`${name(piece)}: sin orientación`);
    if (solidTop(piece) > scene.ceilingM - 0.02) found.push(`${name(piece)}: pasa del techo`);
    // Dentro de su estancia.
    // Lo que es más fino que el redondeo de la pared se mira un poco por delante.
    const ahead = piece.depthM < 0.09 ? 0.05 : 0;
    if (footprint(piece, slack).some((at) => roomIdAt(analysis.floor, at.x + piece.facing.x * ahead, at.y + piece.facing.y * ahead) !== piece.room)) found.push(`${name(piece)}: se sale de la estancia`);
  }

  // Sin pisarse.
  for (const list of byRoom.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (nested(list[i], list[j])) continue;
        const [small, large] = list[i].widthM * list[i].depthM < list[j].widthM * list[j].depthM ? [list[i], list[j]] : [list[j], list[i]];
        if (footprint(small, 0.03, 0.05).some((at) => covers(large, at, 0.03))) found.push(`${name(small)}: pisa ${large.kind}`);
      }
    }
  }

  // Puertas, pasos y ventanas.
  for (const opening of scene.openings) {
    const u = { x: (opening.b.x - opening.a.x) / opening.widthM, y: (opening.b.y - opening.a.y) / opening.widthM };
    for (const side of [1, -1]) {
      const room = opening.rooms[side === 1 ? 0 : 1];
      if (room === 0) continue;
      const n = { x: opening.normal.x * side, y: opening.normal.y * side };
      const at = (along: number, out: number): Point2 => ({ x: opening.a.x + u.x * along + n.x * (opening.thicknessM / 2 + out), y: opening.a.y + u.y * along + n.y * (opening.thicknessM / 2 + out) });
      const window = opening.kind === "window";
      const deep = window ? 0.25 : 0.58;
      for (const piece of pieces) {
        if (piece.room !== room || piece.kind === "rug" || (window ? solidTop(piece) <= opening.sillM + 0.01 : piece.baseM > 1.9)) continue;
        // Del mueble del televisor, delante de una ventana solo molesta el televisor.
        const tall = window && piece.kind === "tvUnit" ? { ...piece, widthM: 1.2 } : piece;
        let hit = false;
        for (let along = 0.04; along <= opening.widthM - 0.04 && !hit; along += 0.05) for (let out = 0.06; out <= deep && !hit; out += 0.05) hit = covers(tall, at(along, out), 0.02);
        if (hit) found.push(`${name(piece)}: tapa ${opening.kind}`);
      }
      // La hoja abre hasta el final.
      if (side === 1) {
        for (const leaf of opening.leaves) {
          const reach = opening.widthM / opening.leaves.length;
          const hinge = leaf.hinge === "a" ? 0 : opening.widthM;
          const sign = leaf.hinge === "a" ? 1 : -1;
          for (let turn = 0.06; turn < Math.PI / 2; turn += 0.08) {
            for (const radius of [0.4 * reach, 0.7 * reach, 0.97 * reach]) {
              const tip = at(hinge + sign * Math.cos(turn) * radius, Math.sin(turn) * radius);
              const blocking = pieces.find((piece) => piece.room === room && piece.kind !== "rug" && piece.baseM < 1.9 && covers(piece, tip, 0.02));
              if (blocking) {
                found.push(`${name(blocking)}: no deja abrir la puerta`);
                turn = 9;
                break;
              }
            }
          }
        }
      }
    }
  }

  // Mecanismos.
  for (const point of scene.points) {
    if (!point.facing) continue;
    const f = point.facing;
    const reach = point.kind === "panel" ? 0.85 : point.kind === "switch" ? 0.45 : ["socket", "wetSocket", "telecom"].includes(point.kind) ? 0.25 : 0;
    if (reach === 0) continue;
    for (const piece of pieces) {
      if (piece.kind === "rug" || piece.pointId === point.id || piece.baseM > point.position.h) continue;
      // El televisor va delante de su toma: es donde se enchufa.
      if (piece.kind === "tvUnit" && point.kind !== "switch" && point.kind !== "panel") continue;
      const low = solidTop(piece) <= 0.93;
      if (low && point.kind !== "panel" && point.kind !== "switch") continue;
      for (let out = 0.05; out <= reach; out += 0.05) {
        if (!covers(piece, { x: point.position.x + f.x * out, y: point.position.y + f.y * out }, 0.02)) continue;
        found.push(`${name(piece)}: tapa ${point.kind}`);
        break;
      }
    }
  }

  // Lo que cuelga de la pared no tapa ni un mecanismo ni una ventana, ni pisa otra cosa colgada.
  const hanging = pieces.filter((piece) => piece.baseM >= 1);
  for (const piece of hanging) {
    /** Si un sitio de su pared, a esa altura, queda detrás de la pieza. */
    const behind = (at: Point2, low: number, high: number, slack: number): boolean => {
      const { across, ahead } = local(piece, at);
      return Math.abs(across) < piece.widthM / 2 + slack && Math.abs(ahead + piece.depthM / 2) < 0.2 && high > piece.baseM - slack && low < solidTop(piece) + slack;
    };
    if (piece.kind === "mirror" || piece.kind === "hood") {
      for (const point of scene.points) if (point.facing && point.facing.x * piece.facing.x + point.facing.y * piece.facing.y > 0.9 && behind(point.position, point.position.h, point.position.h, 0.03)) found.push(`${name(piece)}: tapa ${point.kind}`);
    }
    for (const opening of scene.openings) {
      const side = opening.rooms[0] === piece.room ? 1 : opening.rooms[1] === piece.room ? -1 : 0;
      if (side === 0 || (opening.normal.x * piece.facing.x + opening.normal.y * piece.facing.y) * side < 0.9) continue;
      for (let share = 0.05; share < 1; share += 0.1) {
        const at = { x: opening.a.x + (opening.b.x - opening.a.x) * share + opening.normal.x * side * (opening.thicknessM / 2), y: opening.a.y + (opening.b.y - opening.a.y) * share + opening.normal.y * side * (opening.thicknessM / 2) };
        if (!behind(at, opening.sillM, opening.topM, -0.02)) continue;
        found.push(`${name(piece)}: tapa ${opening.kind}`);
        break;
      }
    }
    for (const other of hanging) {
      if (other === piece || other.room !== piece.room || other.baseM >= solidTop(piece) || solidTop(other) <= piece.baseM) continue;
      if (footprint(piece, 0.01, 0.05).some((at) => covers(other, at, 0.01))) found.push(`${name(piece)}: pisa ${other.kind}`);
    }
  }

  // Ni un mecanismo a menos de 60 cm de la bañera o de la ducha (volumen 2 de la ITC-BT-27).
  for (const piece of pieces) {
    if (piece.kind !== "bath" && piece.kind !== "shower") continue;
    for (const point of scene.points) {
      if (point.kind === "light" || !point.facing || roomIdAt(analysis.floor, point.position.x + point.facing.x * 0.12, point.position.y + point.facing.y * 0.12) !== piece.room) continue;
      const { across, ahead } = local(piece, point.position);
      const gap = Math.hypot(Math.max(0, Math.abs(across) - piece.widthM / 2), Math.max(0, Math.abs(ahead) - piece.depthM / 2));
      if (gap < 0.6 - 1e-6) found.push(`${name(piece)}: a ${gap.toFixed(2)} m de ${point.kind}`);
    }
  }

  // Se puede ir de una puerta a otra.
  for (const room of analysis.rooms) {
    const doors = scene.openings.flatMap((opening) =>
      opening.kind === "window"
        ? []
        : [1, -1].flatMap((side) => {
            if (opening.rooms[side === 1 ? 0 : 1] !== room.id) return [];
            const reach = opening.thicknessM / 2 + 0.4;
            return [{ x: (opening.a.x + opening.b.x) / 2 + opening.normal.x * side * reach, y: (opening.a.y + opening.b.y) / 2 + opening.normal.y * side * reach }];
          }),
    );
    if (doors.length < 2) continue;
    const step = 0.05;
    const [nx, ny] = [Math.ceil((room.max.x - room.min.x) / step) + 1, Math.ceil((room.max.y - room.min.y) / step) + 1];
    const reachable = (withFurniture: boolean, radius: number): Uint8Array => {
      const free = new Uint8Array(nx * ny);
      const list = byRoom.get(room.id) ?? [];
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const at = { x: room.min.x + i * step, y: room.min.y + j * step };
          if (roomIdAt(analysis.floor, at.x, at.y) === room.id && !(withFurniture && list.some((piece) => covers(piece, at)))) free[j * nx + i] = 1;
        }
      }
      const cells = Math.round(radius / step);
      const wide = new Uint8Array(nx * ny);
      for (let j = cells; j < ny - cells; j++) {
        for (let i = cells; i < nx - cells; i++) {
          let ok = 1;
          for (let b = -cells; b <= cells && ok; b++) for (let a = -cells; a <= cells; a++) if (a * a + b * b <= cells * cells && free[(j + b) * nx + i + a] === 0) ok = 0;
          wide[j * nx + i] = ok;
        }
      }
      const seen = new Uint8Array(nx * ny);
      const near = (door: Point2): number[] => {
        const [ci, cj] = [Math.round((door.x - room.min.x) / step), Math.round((door.y - room.min.y) / step)];
        const list: number[] = [];
        for (let j = Math.max(0, cj - 8); j <= Math.min(ny - 1, cj + 8); j++) for (let i = Math.max(0, ci - 8); i <= Math.min(nx - 1, ci + 8); i++) if (wide[j * nx + i]) list.push(j * nx + i);
        return list;
      };
      const stack = near(doors[0]);
      for (const item of stack) seen[item] = 1;
      while (stack.length > 0) {
        const item = stack.pop()!;
        const i = item % nx;
        for (const next of [i > 0 ? item - 1 : -1, i < nx - 1 ? item + 1 : -1, item - nx, item + nx]) {
          if (next < 0 || next >= nx * ny || !wide[next] || seen[next]) continue;
          seen[next] = 1;
          stack.push(next);
        }
      }
      return Uint8Array.from(doors.map((door) => (near(door).some((item) => seen[item]) ? 1 : 0)));
    };
    // Medio metro de paso; con la estancia vacía, algo más, para no pedir lo que el plano no da.
    const empty = reachable(false, 0.25);
    const now = reachable(true, 0.2);
    doors.forEach((_, index) => {
      if (empty[index] === 1 && now[index] === 0) found.push(`${room.name}: los muebles cortan el paso`);
    });
  }
  return found;
}

/** Plano amueblado. */
export function furnished(source: string): { analysis: PlanAnalysis; scene: PlanScene; pieces: FurniturePiece[] } {
  const analysis = analyzePlan(source);
  const scene = buildPlanScene(analysis);
  return { analysis, scene, pieces: furnish(analysis, scene) };
}
