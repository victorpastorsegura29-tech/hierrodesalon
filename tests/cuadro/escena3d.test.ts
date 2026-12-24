import { describe, expect, it } from "vitest";
import { addKit, autoWire } from "@/lib/cuadro/cablear";
import { setupOf } from "@/lib/cuadro/diseno";
import { wireKey, type Route3D, type Run3D } from "@/lib/cuadro/encaminado";
import { MM, modulesOf, type Scene3D } from "@/lib/cuadro/escena3d";
import { moduleCount, recommendEnclosure } from "@/lib/cuadro/material";
import { buildPanel, type ExtraItem, type Panel } from "@/lib/cuadro/modelo";
import { setupFromPremises } from "@/lib/cuadro/origen";
import { TEMPLATES } from "@/lib/cuadro/plantillas";
import { buildPanel3D, tracePath } from "@/lib/cuadro/recorrido3d";
import type { Wire } from "@/lib/cuadro/red";
import { circuitSection } from "@/lib/cuadro/secciones";

interface Case {
  name: string;
  panel: Panel;
  extras: ExtraItem[];
  wires: Wire[];
  modules: 1 | 2;
}

const premises = (count: number, mainBreakerA = 63) =>
  setupFromPremises({ mainBreakerA, rcdRatingA: null, circuits: Array.from({ length: count }, (_, index) => ({ id: `L${index + 1}`, use: `Uso ${index + 1}`, breakerA: [10, 16, 20, 25][index % 4], sectionMm2: [1.5, 2.5, 4, 6][index % 4] })) });

function withKits(count: number): Omit<Case, "name" | "modules"> {
  let panel = buildPanel(setupOf(TEMPLATES[0].build()), []);
  let extras: ExtraItem[] = [];
  let wires = autoWire(panel, []);
  let seq = 0;
  for (let index = 0; index < count; index++) ({ panel, extras, wires, seq } = addKit(panel, extras, wires, index % 2 ? "tel" : "esc", seq));
  return { panel, extras, wires };
}

const CASES: Case[] = [
  ...TEMPLATES.flatMap((template) =>
    ([1, 2] as const).map((modules) => {
      const panel = buildPanel(setupOf(template.build()), []);
      return { name: `${template.id}, PIA de ${modules}`, panel, extras: [], wires: autoWire(panel, []), modules };
    }),
  ),
  ...[1, 2, 3].map((count) => ({ name: `piso con ${count} ejemplos`, ...withKits(count), modules: 1 as const })),
  ...[3, 6, 9, 12, 15, 18, 22, 26, 32, 40].map((count) => {
    const panel = buildPanel(premises(count), []);
    return { name: `local de ${count} circuitos`, panel, extras: [], wires: autoWire(panel, []), modules: 1 as const };
  }),
];

const between = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.max(Math.min(a0, a1), Math.min(b0, b1)) - Math.min(Math.max(a0, a1), Math.max(b0, b1)));
/** Distancia entre dos tramos paralelos a los ejes. */
const apart = (a: Run3D, b: Run3D) => Math.hypot(between(a.from[0], a.to[0], b.from[0], b.to[0]), between(a.from[1], a.to[1], b.from[1], b.to[1]), between(a.from[2], a.to[2], b.from[2], b.to[2]));
/** Tramos de un cable con los saltos de plano de sus codos. */
const allRuns = (route: Route3D): Run3D[] => route.runs.flatMap((run, index) => (index === 0 ? [run] : [{ from: route.runs[index - 1].to, to: run.from }, run]));

function touching(routes: ReadonlyArray<Route3D | null>, wires: ReadonlyArray<Pick<Wire, "a" | "b">>): string[] {
  const runs = routes.map((route) => (route ? allRuns(route) : []));
  const out: string[] = [];
  for (let i = 0; i < routes.length; i++)
    for (let j = i + 1; j < routes.length; j++) {
      const [a, b] = [routes[i], routes[j]];
      if (!a || !b) continue;
      const need = a.radius + b.radius - 0.3;
      if (runs[i].some((x) => runs[j].some((y) => apart(x, y) < need))) out.push(`${wires[i].a}-${wires[i].b} con ${wires[j].a}-${wires[j].b}`);
    }
  return out;
}

/** Cables que atraviesan un aparato o se salen de la caja. */
function outOfPlace(scene: Scene3D, routes: ReadonlyArray<Route3D | null>, wires: ReadonlyArray<Pick<Wire, "a" | "b">>): string[] {
  const { box } = scene;
  return routes.flatMap((route, index) => {
    if (!route) return [`${wires[index].a}-${wires[index].b} sin recorrido`];
    const bad = allRuns(route).some((run) => {
      const [x0, x1] = [Math.min(run.from[0], run.to[0]), Math.max(run.from[0], run.to[0])];
      const [y0, y1] = [Math.min(run.from[1], run.to[1]), Math.max(run.from[1], run.to[1])];
      const [z0, z1] = [Math.min(run.from[2], run.to[2]), Math.max(run.from[2], run.to[2])];
      const r = route.radius;
      if (x0 - r < box.left - 0.01 || x1 + r > box.right + 0.01 || y0 < box.bottom || y1 + r > box.top || z0 - r < 0 || z1 + r > MM.cover) return true;
      return scene.devices.some((device) => x1 > device.x0 + 0.5 && x0 < device.x1 - 0.5 && y1 > device.y - MM.deviceHeight / 2 + 0.01 && y0 < device.y + MM.deviceHeight / 2 - 0.01);
    });
    return bad ? [`${wires[index].a}-${wires[index].b}`] : [];
  });
}

describe.each(CASES)("cuadro en 3D: $name", ({ panel, extras, wires, modules }) => {
  const { scene, route } = buildPanel3D(panel, extras, modules);

  it("tiene los mismos aparatos, bornas y tubos que el esquema", () => {
    expect(scene.devices.map((item) => item.device.id)).toEqual(panel.devices.map((device) => device.id));
    expect(Object.keys(scene.terminals).sort()).toEqual(Object.keys(panel.terminals).sort());
    for (const [id, terminal] of Object.entries(scene.terminals)) expect(terminal.role, id).toBe(panel.terminals[id].role);
    expect(scene.outlets.map((outlet) => outlet.id).sort()).toEqual([...panel.setup.circuits.map((circuit) => `O-${circuit.id}`), ...panel.field.map((item) => item.id)].sort());
  });

  it("usa la caja de la lista de material y mete dentro todos los aparatos, en orden y sin pisarse", () => {
    const advice = recommendEnclosure(panel, modules);
    if (advice.box) expect([scene.box.rows, scene.box.perRow]).toEqual([advice.box.rows, advice.box.perRow]);
    expect(scene.devices.reduce((sum, item) => sum + item.modules, 0)).toBe(moduleCount(panel, modules));
    expect(scene.rows).toHaveLength(scene.box.rows);
    scene.devices.forEach((item, index) => {
      const row = scene.rows[item.row];
      expect(item.x1 - item.x0).toBeCloseTo(modulesOf(item.device, modules) * MM.module);
      expect(item.x0).toBeGreaterThanOrEqual(row.x0 - 1e-6);
      expect(item.x1).toBeLessThanOrEqual(row.x1 + 1e-6);
      const next = scene.devices[index + 1];
      if (next) expect(next.row > item.row || (next.row === item.row && next.x0 >= item.x1 - 1e-6)).toBe(true);
      // Donde hay un aparato no hay tapa ciega
      expect(row.free.some(([x0, x1]) => x1 > item.x0 + 0.1 && x0 < item.x1 - 0.1)).toBe(false);
    });
  });

  it("separa los tubos y los deja dentro de la caja", () => {
    scene.outlets.forEach((outlet, index) => {
      expect(outlet.x).toBeGreaterThan(scene.box.left + 8);
      expect(outlet.x).toBeLessThan(scene.box.right - 8);
      if (index > 0) expect(outlet.x - scene.outlets[index - 1].x).toBeGreaterThan(MM.module - 0.01);
    });
  });

  it("lleva cada cable de su borna a su borna, sin atravesar nada ni tocar a otro", () => {
    const routes = route(wires);
    routes.forEach((item, index) => {
      const wire = wires[index];
      expect(item, wireKey(wire)).not.toBeNull();
      if (!item) return;
      const [first, last] = [item.runs[0].from, item.runs[item.runs.length - 1].to];
      for (const [point, id] of [
        [first, wire.a],
        [last, wire.b],
      ] as const) {
        const { mouth, room } = scene.terminals[id];
        expect(Math.abs(point[0] - mouth[0]), id).toBeLessThanOrEqual(room / 2);
        expect([point[1], point[2]], id).toEqual([mouth[1], mouth[2]]);
      }
      const points = tracePath(item);
      expect(points[0]).toEqual(first);
      expect(points[points.length - 1]).toEqual(last);
      expect(points.flat().every(Number.isFinite)).toBe(true);
    });
    expect(outOfPlace(scene, routes, wires)).toEqual([]);
    expect(touching(routes, wires)).toEqual([]);
  });

  it("pone cada cable del reparto siempre en el mismo sitio", () => {
    const whole = route(wires);
    const some = wires.filter((_, index) => index % 3 !== 1).reverse();
    const again = buildPanel3D(panel, extras, modules).route(some);
    some.forEach((wire, index) => expect(again[index]).toEqual(whole[wires.indexOf(wire)]));
    // Y también si se tiende empezando por la otra punta
    const [flipped] = route([{ a: wires[0].b, b: wires[0].a }]);
    expect(flipped?.runs[0].from).toEqual(whole[0]?.runs[whole[0].runs.length - 1].to);
  });
});

describe("cables puestos a mano", () => {
  /** Azar repetible. */
  const random = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  it("van de borna a borna sin atravesar aparatos ni salirse de la caja, se unan las que se unan", () => {
    for (const { panel, extras, wires, modules, name } of CASES.slice(0, 18)) {
      const next = random(name.length * 7919 + wires.length);
      const { scene, route } = buildPanel3D(panel, extras, modules);
      const ids = Object.keys(panel.terminals);
      const mixed: Array<Pick<Wire, "a" | "b">> = wires.filter(() => next() < 0.5);
      for (let index = 0; index < 25; index++) {
        const a = ids[Math.floor(next() * ids.length)];
        const b = ids[Math.floor(next() * ids.length)];
        if (a !== b && !mixed.some((wire) => wireKey(wire) === wireKey({ a, b }))) mixed.push({ a, b });
      }
      const routes = route(mixed);
      expect(outOfPlace(scene, routes, mixed), name).toEqual([]);
      for (const item of routes) if (item) expect(tracePath(item).flat().every(Number.isFinite), name).toBe(true);
    }
  });

  it("un cable a una borna que ya no está no se dibuja", () => {
    const { panel, extras, modules } = CASES[0];
    expect(buildPanel3D(panel, extras, modules).route([{ a: "IGA.Lb", b: "NO.Lt" }])).toEqual([null]);
  });
});

describe("grueso de los cables", () => {
  it("sale de la sección del circuito y no engorda en la borna", () => {
    const { panel, extras, wires, modules } = CASES[0];
    const { scene, route } = buildPanel3D(panel, extras, modules);
    const routes = route(wires);
    const bySection = new Map<number, number>();
    wires.forEach((wire, index) => {
      const section = circuitSection(panel, wire);
      const item = routes[index];
      if (!item) return;
      if (section !== null) bySection.set(section, item.radius);
      for (const id of [wire.a, wire.b]) expect(item.radius * 2).toBeLessThanOrEqual(scene.terminals[id].room);
    });
    const sorted = [...bySection].sort((a, b) => a[0] - b[0]);
    expect(sorted.length).toBeGreaterThan(2);
    for (let index = 1; index < sorted.length; index++) expect(sorted[index][1]).toBeGreaterThan(sorted[index - 1][1]);
  });
});

describe("cuadros enormes", () => {
  it("con muchos circuitos y muchos aparatos añadidos sigue saliendo, y en poco tiempo", { timeout: 30_000 }, () => {
    const extras: ExtraItem[] = Array.from({ length: 60 }, (_, index) => ({ id: `X${index + 1}`, kind: (["tele", "mint", "rele", "cont", "push", "lamp"] as const)[index % 6] }) as ExtraItem);
    const panel = buildPanel(premises(40), extras);
    const start = performance.now();
    const { scene, route } = buildPanel3D(panel, extras, 2);
    const wires = autoWire(panel, extras);
    const routes = route(wires);
    // Tarda menos de 2 s; el tope deja sitio a un ordenador cargado con otras pruebas
    expect(performance.now() - start).toBeLessThan(12_000);
    expect(scene.devices).toHaveLength(panel.devices.length);
    expect(outOfPlace(scene, routes, wires)).toEqual([]);
  });
});
