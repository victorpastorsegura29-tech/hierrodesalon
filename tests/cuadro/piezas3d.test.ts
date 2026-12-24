import type * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildWires, strandOf, waitingStrand, type Strand } from "@/app/cuadro/en-3d/cables";
import { WIRE_ORDER } from "@/app/cuadro/en-3d/materiales";
import { buildBody, buildCover, buildDoor, controlsOf, dialGeometry, leverGeometry, loadGeometry, pilotGeometry, pushGeometry, screwGeometry, testGeometry, UNIT } from "@/app/cuadro/en-3d/piezas";
import { packShelves } from "@/app/cuadro/en-3d/rotulos";
import { actionLabel, captionUnder, hoverText } from "@/app/cuadro/en-3d/textos";
import { helpLine, type HelpInput } from "@/lib/cuadro/ayuda";
import { addKit, autoWire } from "@/lib/cuadro/cablear";
import { setupOf } from "@/lib/cuadro/diseno";
import { buildPanel } from "@/lib/cuadro/modelo";
import { TEMPLATES } from "@/lib/cuadro/plantillas";
import { buildPanel3D } from "@/lib/cuadro/recorrido3d";
import { settle } from "@/lib/cuadro/simular";

const base = buildPanel(setupOf(TEMPLATES[1].build()), []);
const stairs = addKit(base, [], autoWire(base, []), "esc", 0);
const { panel, extras, wires } = addKit(stairs.panel, stairs.extras, stairs.wires, "tel", stairs.seq);
const built = buildPanel3D(panel, extras, 1);
const { scene } = built;

/** Triángulos cuya cara mira al revés que sus normales: se verían huecos. No cuentan los que no llegan a `minArea` milímetros cuadrados. */
function flipped(geometry: THREE.BufferGeometry, minArea = 0.03): number {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const index = geometry.getIndex()!;
  let wrong = 0;
  for (let at = 0; at < index.count; at += 3) {
    const ids = [0, 1, 2].map((corner) => index.getX(at + corner));
    const [a, b, c] = ids.map((id) => [position.getX(id), position.getY(id), position.getZ(id)]);
    const [u, v] = [b.map((value, axis) => value - a[axis]), c.map((value, axis) => value - a[axis])];
    const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const size = Math.hypot(...face);
    if (size / 2 / (UNIT * UNIT) < minArea) continue;
    const mean = [0, 1, 2].map((axis) => ids.reduce((sum, id) => sum + normal.getComponent(id, axis), 0));
    if (face.reduce((sum, value, axis) => sum + value * mean[axis], 0) / size / Math.hypot(...mean) < -0.2) wrong++;
  }
  return wrong;
}

function healthy(geometry: THREE.BufferGeometry) {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const index = geometry.getIndex()!;
  expect(position.count).toBeGreaterThan(3);
  for (let at = 0; at < position.count; at++) {
    expect(Number.isFinite(position.getX(at) + position.getY(at) + position.getZ(at))).toBe(true);
    expect(Math.abs(Math.hypot(normal.getX(at), normal.getY(at), normal.getZ(at)) - 1)).toBeLessThan(0.02);
  }
  for (let at = 0; at < index.count; at++) expect(index.getX(at)).toBeLessThan(position.count);
}

describe("piezas del cuadro en 3D", () => {
  const door = buildDoor(scene);
  const pieces: Array<readonly [string, THREE.BufferGeometry]> = [
    ["caja, aparatos y tubos", buildBody(scene, 20)],
    ["tapa", buildCover(scene)],
    ["marco de la puerta", door.frame],
    ["cristal de la puerta", door.glass],
    ["palanca sola", leverGeometry("single")],
    ["palanca doble", leverGeometry("double")],
    ["palanca pequeña", leverGeometry("small")],
    ["botón de prueba", testGeometry()],
    ["ruleta", dialGeometry()],
    ["piloto", pilotGeometry()],
    ["bombilla", loadGeometry("light")],
    ["enchufe", loadGeometry("socket")],
    ["pulsador", pushGeometry()],
    ["tornillo", screwGeometry()],
  ];
  for (const [name, geometry] of pieces)
    it(`${name}: bien cerrada y con las caras hacia fuera`, () => {
      healthy(geometry);
      expect(flipped(geometry)).toBe(0);
    });

  it("cada protección tiene su palanca, y cada diferencial su botón de prueba", () => {
    const controls = controlsOf(scene);
    const levers = controls.levers.map((spot) => spot.device.device.id);
    for (const device of panel.devices) {
      expect(levers.includes(device.id), device.name).toBe(["iga", "id", "pia", "tele"].includes(device.kind));
      expect(controls.tests.some((spot) => spot.device.device.id === device.id), device.name).toBe(device.kind === "id");
    }
  });

  it("los rótulos no se pisan en su lámina", () => {
    const cells = Array.from({ length: 60 }, (_, index) => ({ width: [18, 36, 92, 210][index % 4], height: [84, 84, 31, 15][index % 4], x: 0, y: 0 }));
    const height = packShelves(cells, 420);
    cells.forEach((a, at) => {
      expect(a.x + a.width).toBeLessThanOrEqual(420);
      expect(a.y + a.height).toBeLessThanOrEqual(height);
      for (const b of cells.slice(at + 1)) expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
    });
  });
});

describe("cables del cuadro en 3D", () => {
  const routes = built.route(wires);
  const strands: Strand[] = wires.map((wire, index) => strandOf(scene, wire, routes[index]!, 7));
  const { geometry, looks } = buildWires(strands, 10);

  it("todos se dibujan, enteros y con las caras hacia fuera", () => {
    expect(routes.every((route) => route !== null)).toBe(true);
    healthy(geometry);
    // Por dentro de los codos más cerrados el tubo se pliega un poco: tres décimas de milímetro cuadrado
    expect(flipped(geometry, 0.3)).toBe(0);
    const owners = geometry.getAttribute("aWire");
    expect(new Set(Array.from({ length: owners.count }, (_, at) => owners.getX(at))).size).toBe(wires.length);
  });

  it("cada uno lleva su color, su largo y punteras solo donde va a una borna", () => {
    strands.forEach((strand, index) => {
      const [color, length, radius, tips] = looks.slice(index * 4, index * 4 + 4);
      expect(WIRE_ORDER[color]).toBe(wires[index].color);
      expect(length).toBeGreaterThan(20 * UNIT);
      expect(radius).toBeCloseTo(strand.radius * UNIT, 5);
      const kinds = [wires[index].a, wires[index].b].map((id) => scene.terminals[id].kind);
      expect(tips).toBe((kinds[0] === "device" || kinds[0] === "bar" ? 1 : 0) + (kinds[1] === "device" || kinds[1] === "bar" ? 2 : 0));
    });
  });

  it("los conductores sin conectar asoman del tubo con la punta pelada", () => {
    const waiting = Object.values(scene.terminals).filter((terminal) => terminal.kind === "outlet" || terminal.kind === "arrival");
    const made = buildWires(waiting.map((terminal) => waitingStrand(scene, terminal, 1.75)), 8);
    healthy(made.geometry);
    expect(flipped(made.geometry)).toBe(0);
    waiting.forEach((terminal, index) => {
      expect(made.looks[index * 4 + 3]).toBe(4);
      const strand = waitingStrand(scene, terminal, 1.75);
      const tip = strand.points[strand.points.length - 1];
      expect(Math.hypot(tip[0] - terminal.face[0], tip[1] - terminal.face[1])).toBeLessThan(8);
    });
  });
});

describe("nombres de lo que se toca en 3D", () => {
  const { sim, states } = settle(panel, wires, {}, 0);
  const input = { panel, wires, states, sim, now: 0 };

  it("dicen qué es y qué pasa al tocarlo", () => {
    expect(actionLabel({ kind: "terminal", id: "S.L" }, input)).toBe("Llegada, fase");
    expect(actionLabel({ kind: "lever", id: "IGA" }, input)).toBe("IGA: subido, bajarlo");
    expect(actionLabel({ kind: "test", id: "ID1" }, input)).toBe("Botón de prueba de ID1");
    expect(actionLabel({ kind: "outlet", id: "C1" }, input)).toBe("C1, Iluminación: ver su recorrido");
    expect(actionLabel({ kind: "device", id: "ID1" }, input)).toMatch(/^ID1 \d+ A 30 mA.*: Interruptor diferencial\. Ver sus cables$/);
    expect(hoverText({ kind: "lever", id: "IGA" }, input)).toBe("IGA: subido, toca para bajarlo");
    expect(hoverText({ kind: "wire", index: 0 }, input)).toMatch(/^.+ → .+ \(.+\)$/);
    expect(hoverText({ kind: "door" }, input)).toBe("Abrir la puerta");
  });
});

describe("línea de ayuda de debajo del dibujo", () => {
  const { sim } = settle(panel, wires, {}, 0);
  const calm: HelpInput = { panel, wires, sim, selected: null, selectedWire: -1, focused: false, guide: null, left: 0, missing: 0, message: null };

  it("ofrece el botón que toca en cada momento", () => {
    expect(helpLine(calm)).toMatchObject({ tone: "plain", action: null });
    expect(helpLine({ ...calm, missing: 3 })).toMatchObject({ text: "Toca una borna y luego otra para poner un cable.", action: "next" });
    expect(helpLine({ ...calm, missing: 3, guide: { a: "S.N", b: "IGA.Nt", color: "N" }, left: 3 })).toEqual({ text: "De «Llegada, neutro» a «IGA, N de arriba», azul. Quedan 2 más.", tone: "plain", action: "place" });
    expect(helpLine({ ...calm, missing: 1, guide: { a: "S.N", b: "IGA.Nt", color: "N" }, left: 1 }).text).toMatch(/Es el último\.$/);
    expect(helpLine({ ...calm, selected: "S.L", missing: 3 })).toMatchObject({ text: "Has cogido «Llegada, fase». Toca ahora la otra borna del cable.", action: null });
    expect(helpLine({ ...calm, selectedWire: 0 })).toMatchObject({ action: "remove" });
    expect(helpLine({ ...calm, closed: true, missing: 3 })).toMatchObject({ text: "Toca la puerta para abrirla.", action: null });
  });

  it("un fallo se dice antes que lo demás, y sin botón que despiste", () => {
    const trip = { tone: "err", text: "Ha saltado C1." } as const;
    expect(helpLine({ ...calm, missing: 3, message: trip, guide: { a: "S.N", b: "IGA.Nt", color: "N" }, left: 2 })).toEqual({ text: "Ha saltado C1.", tone: "err", action: null });
    const fatal = settle(panel, [...wires, { a: "S.L", b: "S.N", color: "L" as const }], {}, 0).sim;
    expect(fatal.fatal).not.toBeNull();
    expect(helpLine({ ...calm, sim: fatal, missing: 3 })).toMatchObject({ tone: "err", action: null });
    // Elegido el cable culpable, se puede quitar
    expect(helpLine({ ...calm, sim: fatal, selectedWire: 0 }).action).toBe("remove");
  });
});

describe("pie de la imagen del cuadro", () => {
  it("no repite el nombre del cuadro", () => {
    expect(captionUnder("Vivienda de 85 m²", "Vivienda de 85 m² · electrificación básica")).toBe("Electrificación básica");
    expect(captionUnder("Piso de Ana", "Vivienda de 85 m² · electrificación básica")).toBe("Vivienda de 85 m² · electrificación básica");
    expect(captionUnder("Local", "Local")).toBe("");
    expect(captionUnder("Vivienda de 8", "Vivienda de 85 m²")).toBe("Vivienda de 85 m²");
    expect(captionUnder("", "Vivienda")).toBe("Vivienda");
  });
});
