// La obra del modelo 3D: huecos, luz, cantos de los muros, tubos y piezas. Todo
// es dibujo, pero tiene que salir del plano sin inventar nada: una ventana está
// donde está su hueco, la luz entra por ella y ninguna pared deja una rendija.

import { describe, expect, it } from "vitest";
import { analyzePlan, type PlanAnalysis } from "@/lib/planos/analizar";
import type { Segment } from "@/lib/planos/aplanar";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { buildPlanScene, roomIdAt, type PlanScene } from "@/lib/planos/escena";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan } from "@/lib/planos/generador";
import { LightBake } from "@/lib/planos/luz";
import { signedOutline, packOutline } from "@/app/planos/visor/contorno";
import { buildFloorData, SceneCache, type FloorBase, type FloorInstall } from "@/app/planos/visor/datos";
import { bevelBox, bevelCylinder, lampDome, socketFace } from "@/app/planos/visor/geometrias";
import { sectionCaps, solidFaces } from "@/app/planos/visor/obra";
import { hiddenByWalls } from "@/app/planos/visor/simbolos-vista";
import { PART_CODE, withFlow, type TubeSegment } from "@/app/planos/visor/tubos";
import { randomPlanSpec } from "./aleatorio";

const analyzeExample = (index: number): PlanAnalysis => analyzePlan(exampleDxf(EXAMPLE_PLANS[index]));
const example = analyzeExample(0);
const scene = buildPlanScene(example);
const roomOf = (id: number) => example.rooms.find((room) => room.id === id);

/** Planos al azar, repartidos entre fáciles y difíciles. */
const RANDOM: Array<{ seed: number; hard: boolean }> = Array.from({ length: 24 }, (_, i) => ({ seed: 11 + i * 37, hard: i % 3 === 2 }));
const randomDxf = ({ seed, hard }: { seed: number; hard: boolean }): string => writeDxf(generatePlan(randomPlanSpec(seed, { hard })).drawing);

/** Datos de dibujo de una vivienda suelta. */
function dwelling(source: string): { base: FloorBase; install: FloorInstall } {
  const building = analyzeBuilding([{ name: "vivienda.dxf", source }]);
  const cache = new SceneCache(building);
  const base = buildFloorData(building, { floorIndex: 0, part: "base" }, cache);
  const install = buildFloorData(building, { floorIndex: 0, part: "electric" }, cache);
  if (!("base" in base) || !("install" in install)) throw new Error("Faltan datos");
  return { base: base.base, install: install.install };
}

function checkOpenings(analysis: PlanAnalysis, plan: PlanScene) {
  for (const opening of plan.openings) {
    const length = Math.hypot(opening.b.x - opening.a.x, opening.b.y - opening.a.y);
    expect(opening.widthM).toBeCloseTo(length, 3);
    expect(Math.hypot(opening.normal.x, opening.normal.y)).toBeCloseTo(1, 6);
    // La normal cruza el muro.
    expect(((opening.b.x - opening.a.x) * opening.normal.x + (opening.b.y - opening.a.y) * opening.normal.y) / length).toBeCloseTo(0, 2);
    expect(opening.sillM).toBeGreaterThanOrEqual(0);
    expect(opening.topM).toBeGreaterThan(opening.sillM + 0.3);
    expect(opening.topM).toBeLessThanOrEqual(plan.ceilingM);
    expect(opening.rooms[0] || opening.rooms[1]).toBeGreaterThan(0);
    if (opening.kind === "window") expect(opening.sillM).toBeGreaterThan(0);
    else expect(opening.sillM).toBe(0);
    if (opening.kind === "door") expect(opening.leaves.length).toBeGreaterThan(0);
    else expect(opening.leaves.length).toBe(0);
    // Al lado de la normal está de verdad la estancia que se dice.
    if (opening.rooms[0] > 0) {
      const reach = opening.thicknessM / 2 + 0.12;
      const middle = { x: (opening.a.x + opening.b.x) / 2, y: (opening.a.y + opening.b.y) / 2 };
      const seen = roomIdAt(analysis.floor, middle.x + opening.normal.x * reach, middle.y + opening.normal.y * reach);
      expect([0, opening.rooms[0]]).toContain(seen);
    }
  }
}

describe("huecos del modelo 3D", () => {
  it("el piso de ejemplo tiene sus puertas, ventanas y balconera", () => {
    checkOpenings(example, scene);
    const doors = scene.openings.filter((opening) => opening.kind === "door");
    expect(doors.flatMap((door) => door.leaves).length).toBe(example.geometry.doorLeaves.length);
    // Cada estancia con fachada tiene su ventana, y el salón, una balconera hasta el suelo.
    const glazed = scene.openings.filter((opening) => opening.kind === "window" || opening.kind === "balcony");
    expect(glazed.map((opening) => roomOf(opening.rooms[0])?.type).sort()).toEqual(["bathroom", "bedroom", "bedroom", "bedroom", "kitchen", "living"]);
    expect(glazed.find((opening) => roomOf(opening.rooms[0])?.type === "living")?.kind).toBe("balcony");
    // En el baño, la ventana va más alta.
    const sill = (type: string) => glazed.find((opening) => roomOf(opening.rooms[0])?.type === type)!.sillM;
    expect(sill("bathroom")).toBeGreaterThan(sill("bedroom"));
  });

  it("en planos al azar todos los huecos son coherentes", () => {
    let count = 0;
    for (const plan of RANDOM) {
      const analysis = analyzePlan(randomDxf(plan));
      const result = buildPlanScene(analysis);
      checkOpenings(analysis, result);
      count += result.openings.length;
    }
    expect(count).toBeGreaterThan(150);
  }, 60_000);
});

describe("luz del modelo 3D", () => {
  const bake = new LightBake(example, scene, scene.openings);

  it("junto a la ventana hay más luz de día que en el fondo, y bajo la lámpara más que en un rincón", () => {
    for (const opening of scene.openings) {
      if (opening.kind !== "window" && opening.kind !== "balcony") continue;
      const room = roomOf(opening.rooms[0])!;
      const middle = { x: (opening.a.x + opening.b.x) / 2, y: (opening.a.y + opening.b.y) / 2 };
      // El sol del techo no entra: bajo el antepecho hay sombra, así que se mira a metro y medio.
      const near = bake.around(room.id, middle.x + opening.normal.x * 1.2, middle.y + opening.normal.y * 1.2, 0);
      const depth = opening.normal.x !== 0 ? room.max.x - room.min.x : room.max.y - room.min.y;
      const far = bake.around(room.id, middle.x + opening.normal.x * (depth - 0.25), middle.y + opening.normal.y * (depth - 0.25), 0);
      expect(near.day).toBeGreaterThan(far.day + 0.03);
    }
    for (const lamp of scene.points.filter((point) => point.kind === "light")) {
      const room = roomIdAt(example.floor, lamp.position.x, lamp.position.y);
      const under = bake.around(room, lamp.position.x, lamp.position.y, 0);
      const corner = roomOf(room)!;
      const away = bake.around(room, corner.min.x + 0.1, corner.min.y + 0.1, 0);
      expect(under.lamp).toBeGreaterThan(away.lamp);
    }
  });

  it("todo queda entre 0 y 1, y por una puerta la luz cambia sin saltos", () => {
    const map = bake.map(0.08);
    expect(map.data.length).toBe(map.width * map.height * 4);
    const at = (x: number, y: number, k: number) => {
      const ix = Math.min(map.width - 1, Math.max(0, Math.floor((x - map.originX) / map.texel)));
      const iy = Math.min(map.height - 1, Math.max(0, Math.floor((y - map.originY) / map.texel)));
      return map.data[(iy * map.width + ix) * 4 + k];
    };
    for (const door of scene.openings.filter((opening) => opening.rooms[0] > 0 && opening.rooms[1] > 0)) {
      const middle = { x: (door.a.x + door.b.x) / 2, y: (door.a.y + door.b.y) / 2 };
      const reach = door.thicknessM / 2 + 0.3;
      const ends = [-1, 1].map((side) => at(middle.x + door.normal.x * reach * side, middle.y + door.normal.y * reach * side, 0));
      let previous: number | null = null;
      for (let s = -reach; s <= reach; s += map.texel) {
        const value = at(middle.x + door.normal.x * s, middle.y + door.normal.y * s, 0);
        // Entre dos casillas seguidas, como mucho la mitad de lo que cambia de una estancia a otra.
        if (previous !== null) expect(Math.abs(value - previous)).toBeLessThanOrEqual(Math.abs(ends[1] - ends[0]) * 0.5 + 6);
        previous = value;
      }
    }
  });

  it("sin ventanas el día es igual en todas partes, y sin lámparas no hay luz de noche", () => {
    const blind = new LightBake(example, { ...scene, points: [] }, scene.openings.filter((opening) => opening.rooms[0] > 0 && opening.rooms[1] > 0));
    expect(blind.hasDaylight).toBe(false);
    const values = example.rooms.map((room) => blind.around(room.id, room.center.x, room.center.y, 0));
    expect(new Set(values.map((light) => light.day.toFixed(6))).size).toBe(1);
    for (const light of values) expect(light.lamp).toBeCloseTo(0, 6);
  });

  it("una estancia sin ventana recibe la de las habitaciones por sus puertas", () => {
    const hall = example.rooms.find((room) => room.type === "hall")!;
    expect(bake.around(hall.id, hall.center.x, hall.center.y, 0).day).toBeGreaterThan(0.05);
  });
});

describe("canto exacto de los muros", () => {
  it("la distancia se hace cero justo en la cara del muro, y dentro es negativa", () => {
    // Cuarto de 3 × 2 m con muros de 15 cm, en casillas de 2 cm que no caen en la cara.
    const inner = { x0: 0.157, y0: 0.153, x1: 3.157, y1: 2.153 };
    const outer = { x0: 0.007, y0: 0.003, x1: 3.307, y1: 2.303 };
    const box = (b: typeof inner): Segment[] => [
      { a: { x: b.x0, y: b.y0 }, b: { x: b.x1, y: b.y0 } },
      { a: { x: b.x1, y: b.y0 }, b: { x: b.x1, y: b.y1 } },
      { a: { x: b.x1, y: b.y1 }, b: { x: b.x0, y: b.y1 } },
      { a: { x: b.x0, y: b.y1 }, b: { x: b.x0, y: b.y0 } },
    ];
    const within = (b: typeof inner, x: number, y: number) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1;
    const solid = (x: number, y: number) => within(outer, x, y) && !within(inner, x, y);
    const grid = { width: 172, height: 122, texel: 0.02, originX: -0.06, originY: -0.06 };
    const outline = signedOutline(grid, [...box(inner), ...box(outer)], solid, 0.02, 0.08);
    let checked = 0;
    for (let py = 0; py < grid.height; py++) {
      for (let px = 0; px < grid.width; px++) {
        const x = grid.originX + (px + 0.5) * grid.texel;
        const y = grid.originY + (py + 0.5) * grid.texel;
        // Lejos de las esquinas, la distancia a la cara más cercana se sabe.
        if (y < 0.4 || y > 1.9) continue;
        const gaps = [outer.x0, inner.x0, inner.x1, outer.x1].map((face) => Math.abs(x - face));
        const gap = Math.min(...gaps);
        if (gap > 0.07) continue;
        expect(outline[py * grid.width + px]).toBeCloseTo((solid(x, y) ? -1 : 1) * gap, 3);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(500);
    expect(Math.abs(packOutline(0, 0.08) - 127.5)).toBeLessThanOrEqual(0.5);
    expect(packOutline(-1, 0.08)).toBe(0);
    expect(packOutline(1, 0.08)).toBe(255);
  });
});

describe("paredes del modelo 3D", () => {
  const { base } = dwelling(exampleDxf(EXAMPLE_PLANS[0]));

  it("ninguna cara está repetida y los remates acaban en las puntas de los muros", () => {
    const faces = solidFaces(scene);
    const key = (x: number, y: number) => `${Math.round(x * 2000)}|${Math.round(y * 2000)}`;
    const corners = new Set(faces.filter((face) => face.fromM === 0 && face.toM === scene.ceilingM).flatMap((face) => [key(face.a.x, face.a.y), key(face.b.x, face.b.y)]));
    const seen = new Set<string>();
    for (const face of faces) {
      const ends = [key(face.a.x, face.a.y), key(face.b.x, face.b.y)].sort().join(" ");
      const id = `${ends} ${face.fromM} ${face.toM}`;
      expect(seen.has(id)).toBe(false);
      seen.add(id);
      if (face.fromM > 0) for (const end of [face.a, face.b]) expect(corners.has(key(end.x, end.y))).toBe(true);
    }
  });

  it("todas las paredes se parten a las mismas alturas, sin rendijas entre dos trozos", () => {
    const { position, aWall, aLight, normal } = base.walls.attributes;
    const heights = new Set<string>();
    for (let i = 0; i < base.walls.count; i++) {
      heights.add(position[i * 3 + 1].toFixed(4));
      expect(Number.isFinite(position[i * 3]) && Number.isFinite(position[i * 3 + 2])).toBe(true);
      expect(Math.hypot(normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2])).toBeCloseTo(1, 4);
      // Altura desde el suelo (en un muro cortado, ese sitio dice hacia dónde mira la cara de al lado).
      if (aLight[i * 4 + 3] < 12) expect(aWall[i * 4 + 1]).toBeGreaterThanOrEqual(0);
      for (const k of [0, 1]) {
        expect(aLight[i * 4 + k]).toBeGreaterThanOrEqual(0);
        expect(aLight[i * 4 + k]).toBeLessThanOrEqual(1);
      }
    }
    // Suelo, techo, dintel, los antepechos y unas pocas alturas para la luz.
    expect(heights.size).toBeLessThanOrEqual(10);
    // En una vertical, ningún triángulo se salta la altura de otro: por ahí se colaría la luz.
    const columnOf = (i: number) => `${position[i * 3].toFixed(4)}|${position[i * 3 + 2].toFixed(4)}`;
    const columns = new Map<string, number[]>();
    for (let i = 0; i < base.walls.count; i++) {
      if (!columns.has(columnOf(i))) columns.set(columnOf(i), []);
      columns.get(columnOf(i))!.push(position[i * 3 + 1]);
    }
    const index = base.walls.index!;
    let edges = 0;
    for (let i = 0; i < index.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const [a, b] = [index[i + k], index[i + ((k + 1) % 3)]];
        expect(a).toBeLessThan(base.walls.count);
        if (columnOf(a) !== columnOf(b)) continue;
        const [low, high] = [position[a * 3 + 1], position[b * 3 + 1]].sort((p, q) => p - q);
        expect(columns.get(columnOf(a))!.some((h) => h > low + 1e-4 && h < high - 1e-4)).toBe(false);
        edges++;
      }
    }
    expect(edges).toBeGreaterThan(1000);
  });

  it("cada cara de estancia mira hacia ella", () => {
    const { position, aLight, normal } = base.walls.attributes;
    const place = { x: scene.bounds.minX - base.bounds.minX, y: scene.bounds.maxY + base.bounds.minZ };
    let checked = 0;
    for (let i = 0; i < base.walls.count; i += 7) {
      const kind = aLight[i * 4 + 3] % 4;
      const room = aLight[i * 4 + 2];
      if (kind !== 0 || room === 0) continue;
      const x = position[i * 3] + place.x + normal[i * 3] * 0.09;
      const y = -position[i * 3 + 2] + place.y - normal[i * 3 + 2] * 0.09;
      const seen = roomIdAt(example.floor, x, y);
      if (seen === 0) continue;
      expect(seen).toBe(room);
      checked++;
    }
    expect(checked).toBeGreaterThan(200);
  });

  it("donde se corta un muro hay una tapa, dentro del muro y mirando hacia fuera de la estancia", () => {
    const check = (analysis: PlanAnalysis, plan: PlanScene): number => {
      const caps = sectionCaps(plan);
      for (const cap of caps) {
        const width = Math.hypot(cap.b.x - cap.a.x, cap.b.y - cap.a.y);
        expect(width).toBeGreaterThan(0.015);
        expect(width).toBeLessThan(0.61);
        expect(((cap.b.x - cap.a.x) * cap.outward.x + (cap.b.y - cap.a.y) * cap.outward.y) / width).toBeCloseTo(0, 2);
        const middle = { x: (cap.a.x + cap.b.x) / 2, y: (cap.a.y + cap.b.y) / 2 };
        expect(roomIdAt(analysis.floor, middle.x + cap.outward.x * 0.03, middle.y + cap.outward.y * 0.03)).toBe(0);
      }
      return caps.length;
    };
    // Los siete cuartos del ejemplo: un corte por cada esquina de fachada y por cada tabique que llega a un muro.
    expect(check(example, scene)).toBeGreaterThanOrEqual(20);
    for (const plan of RANDOM.slice(0, 8)) {
      const analysis = analyzePlan(randomDxf(plan));
      expect(check(analysis, buildPlanScene(analysis))).toBeGreaterThan(5);
    }
  }, 60_000);

  it("en planos al azar no sale ningún número raro", () => {
    for (const plan of RANDOM.slice(0, 8)) {
      const { base: data, install } = dwelling(randomDxf(plan));
      for (const list of [...Object.values(data.walls.attributes), ...Object.values(data.lines.attributes), ...Object.values(data.glass.attributes), data.surface.pieces, ...Object.values(install.conduits.attributes)]) {
        expect(list.every((value) => Number.isFinite(value))).toBe(true);
      }
      for (const chunk of [...Object.values(data.instances), ...Object.values(install.instances)]) expect(chunk!.matrices.every((value) => Number.isFinite(value))).toBe(true);
    }
  }, 60_000);
});

describe("tubos: camino desde el cuadro", () => {
  const segment = (a: [number, number, number], b: [number, number, number], part: number, pointId = -1): TubeSegment => ({ ax: a[0], ay: a[1], az: a[2], bx: b[0], by: b[1], bz: b[2], channel: 0, floorA: 0, floorB: 0, pointId, part });

  it("un tramo del que sale otro por el medio se parte, y todo se aleja del cuadro", () => {
    // Cuadro en (0, 1.5, 0); recorrido de 5 m a 2,4 m de altura al que se llega por el metro 2.
    const parts = withFlow([
      segment([2, 1.5, 0], [2, 2.4, 0], PART_CODE.riser, 7),
      segment([0, 2.4, 0], [5, 2.4, 0], PART_CODE.route),
      segment([5, 2.4, 0], [5, 0.3, 0], PART_CODE.drop, 9),
      segment([1, 2.4, 0], [1, 2.4, 3], PART_CODE.route),
    ]);
    expect(parts.length).toBe(6);
    const total = parts.reduce((sum, part) => sum + Math.hypot(part.bx - part.ax, part.by - part.ay, part.bz - part.az), 0);
    expect(total).toBeCloseTo(0.9 + 5 + 2.1 + 3, 6);
    for (const part of parts) expect(Math.abs(part.flowB - part.flowA)).toBeCloseTo(Math.hypot(part.bx - part.ax, part.by - part.ay, part.bz - part.az), 6);
    const socket = parts.find((part) => part.pointId === 9)!;
    expect(socket.flowB).toBeCloseTo(0.9 + 3 + 2.1, 6);
    const branch = parts.find((part) => part.bz === 3)!;
    expect(branch.flowB).toBeCloseTo(0.9 + 1 + 3, 6);
    expect(Math.min(...parts.flatMap((part) => [part.flowA, part.flowB]))).toBe(0);
  });

  it("en el ejemplo, cada circuito sale del cuadro y ningún punto queda más lejos que todo su tubo", () => {
    const { install } = dwelling(exampleDxf(EXAMPLE_PLANS[0]));
    const { aAlong, aChannel, aAxis } = install.conduits.attributes;
    const longest = new Map<number, number>();
    const nearest = new Map<number, number>();
    for (let i = 0; i < install.conduits.count; i++) {
      if (aAxis[i * 3] === 0 && aAxis[i * 3 + 1] === 0 && aAxis[i * 3 + 2] === 0) continue;
      longest.set(aChannel[i], Math.max(longest.get(aChannel[i]) ?? 0, aAlong[i]));
      nearest.set(aChannel[i], Math.min(nearest.get(aChannel[i]) ?? Infinity, aAlong[i]));
    }
    const drawn = new Map<number, number>();
    for (let i = 0; i < install.segments.length; i += 10) {
      const [ax, ay, az, bx, by, bz, channel] = install.segments.subarray(i, i + 7);
      drawn.set(channel, (drawn.get(channel) ?? 0) + Math.hypot(bx - ax, by - ay, bz - az));
    }
    expect(longest.size).toBe(example.circuits.length);
    for (const [channel, value] of longest) {
      expect(nearest.get(channel)).toBeCloseTo(0, 6);
      expect(value).toBeGreaterThan(1);
      expect(value).toBeLessThanOrEqual(drawn.get(channel)! + 1e-3);
    }
  });
});

describe("piezas y símbolos", () => {
  it("cada triángulo de las piezas mira hacia fuera, con el canto fino y con el grueso", () => {
    // El canto más grueso que cabe en cada pieza, respecto a su lado.
    const shapes: Array<[ReturnType<typeof bevelBox>, number]> = [[bevelBox(), 0.45], [bevelCylinder(24), 0.45], [socketFace(), 0.08], [lampDome(), 0]];
    for (const [geometry, thickest] of shapes) {
      const position = geometry.getAttribute("position");
      const normal = geometry.getAttribute("normal");
      const inset = geometry.getAttribute("aInset");
      const index = geometry.getIndex()!;
      for (const amount of [0.02, thickest]) {
        const at = (i: number) => [position.getX(i) + inset.getX(i) * amount, position.getY(i) + inset.getY(i) * amount, position.getZ(i) + inset.getZ(i) * amount];
        for (let i = 0; i < index.count; i += 3) {
          const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
          const [a, b, c] = ids.map(at);
          const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
          const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
          const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
          const out = ids.reduce((sum, id) => sum + normal.getX(id) * cross[0] + normal.getY(id) * cross[1] + normal.getZ(id) * cross[2], 0);
          expect(out).toBeGreaterThanOrEqual(-1e-9);
        }
      }
    }
  });

  it("una pared entre medias tapa el símbolo; por encima de ella o por su cara de atrás, no", () => {
    // Pared de 4 m en z = 0, de 0 a 2,5 m, que se pinta hacia +z.
    const wall = Float32Array.from([-2, 0, 2, 0, 0, 2.5, 0, 0, 1]);
    const hidden = (ex: number, ey: number, ez: number, x: number, y: number, z: number, interior = false) => hiddenByWalls(wall, 0, 1e6, interior, ex, ey, ez, x, y, z);
    expect(hidden(0, 1.6, 3, 0, 1, -1)).toBe(true);
    // Desde arriba se ve por encima.
    expect(hidden(0, 9, 3, 0, 1, -1)).toBe(false);
    // Desde el otro lado la cara no se pinta en la maqueta, pero por dentro sí tapa.
    expect(hidden(0, 1.6, -3, 0, 1, 1)).toBe(false);
    expect(hidden(0, 1.6, -3, 0, 1, 1, true)).toBe(true);
    // Fuera de la pared, o cortada por debajo, no tapa nada.
    expect(hidden(5, 1.6, 3, 5, 1, -1)).toBe(false);
    expect(hiddenByWalls(wall, 0, 1.2, false, 0, 1.6, 3, 0, 1.4, -1)).toBe(false);
  });

  it("los mecanismos caben pegados a su punto y ninguno baja del suelo", () => {
    const { install, base } = dwelling(exampleDxf(EXAMPLE_PLANS[0]));
    const spots = install.points;
    for (const chunk of Object.values(install.instances)) {
      for (let i = 0; i < chunk!.count; i++) {
        const [x, y, z] = [chunk!.matrices[i * 16 + 12], chunk!.matrices[i * 16 + 13], chunk!.matrices[i * 16 + 14]];
        expect(y).toBeGreaterThan(base.elevation);
        expect(Math.min(...spots.map((spot) => Math.hypot(spot.x - x, spot.y - y, spot.z - z)))).toBeLessThan(0.7);
      }
    }
  });
});
