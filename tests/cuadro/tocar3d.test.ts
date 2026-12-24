import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { controlsOf, PLATE, TUBE_Z, UNIT } from "@/app/cuadro/en-3d/piezas";
import { MOUSE_REACH, pickTarget, TOUCH_REACH, type PanelView, type PickInput, type Target } from "@/app/cuadro/en-3d/tocar";
import { CameraRig } from "@/app/planos/visor/camara";
import { addKit, autoWire } from "@/lib/cuadro/cablear";
import { setupOf } from "@/lib/cuadro/diseno";
import type { Point3 } from "@/lib/cuadro/encaminado";
import { MM } from "@/lib/cuadro/escena3d";
import { buildPanel, type ExtraItem, type Panel } from "@/lib/cuadro/modelo";
import { setupFromPremises } from "@/lib/cuadro/origen";
import { TEMPLATES } from "@/lib/cuadro/plantillas";
import { buildPanel3D, tracePath } from "@/lib/cuadro/recorrido3d";
import type { Wire } from "@/lib/cuadro/red";

interface Case {
  name: string;
  panel: Panel;
  extras: ExtraItem[];
  wires: Wire[];
  modules: 1 | 2;
}

const wired = (name: string, panel: Panel, modules: 1 | 2 = 1): Case => ({ name, panel, extras: [], wires: autoWire(panel, []), modules });

function withKits(name: string, template: number, modules: 1 | 2): Case {
  const panel = buildPanel(setupOf(TEMPLATES[template].build()), []);
  const first = addKit(panel, [], autoWire(panel, []), "esc", 0);
  const second = addKit(first.panel, first.extras, first.wires, "tel", first.seq);
  return { name, panel: second.panel, extras: second.extras, wires: second.wires, modules };
}

const premises = (count: number) =>
  setupFromPremises({ mainBreakerA: 63, rcdRatingA: null, circuits: Array.from({ length: count }, (_, index) => ({ id: `L${index + 1}`, use: `Uso ${index + 1}`, breakerA: 16, sectionMm2: 2.5 })) });

const CASES: Case[] = [
  ...TEMPLATES.map((template) => wired(template.id, buildPanel(setupOf(template.build()), []))),
  withKits("piso con escalera y telerruptor", 0, 1),
  withKits("clima con mandos y PIA de dos módulos", 1, 2),
  wired("local de 40 circuitos", buildPanel(premises(40), [])),
];

interface Look {
  yaw: number;
  pitch: number;
  width: number;
  height: number;
  view: PanelView;
}

const FRONT: Look = { yaw: 0, pitch: 0, width: 1000, height: 760, view: "abierto" };
/** Como se abre en el ordenador y en el móvil. */
const HOME: Look = { ...FRONT, yaw: 0.36, pitch: 0.2 };
const PHONE: Look = { yaw: 0.24, pitch: 0.13, width: 340, height: 530, view: "abierto" };

/** El cuadro entero en una pantalla, como lo encuadra el motor. */
function lookAt(item: Case, { yaw, pitch, width, height, view }: Look): PickInput {
  const { scene, route } = buildPanel3D(item.panel, item.extras, item.modules);
  const { box } = scene;
  const rig = new CameraRig();
  rig.width = width;
  rig.height = height;
  rig.sceneCenter.set(0, ((box.top + box.bottom) / 2) * UNIT, 0.45);
  rig.sceneRadius = Math.hypot(box.width, box.height) * UNIT;
  const bounds = new THREE.Box3(new THREE.Vector3(box.left * UNIT, (PLATE.y - 20) * UNIT, 0), new THREE.Vector3(box.right * UNIT, (box.top + 40) * UNIT, MM.nose * UNIT));
  rig.setPose(rig.frame(bounds, yaw, pitch, false, 0.96, 26));
  rig.apply();
  const controls = controlsOf(scene);
  const routes = route(item.wires);
  return {
    scene,
    levers: controls.levers.map((spot) => ({ id: spot.device.device.id, x: spot.x, y: spot.y, half: spot.shape === "double" ? 14 : spot.shape === "single" ? 5.5 : 4 })),
    tests: controls.tests.map((spot) => ({ id: spot.device.device.id, x: spot.x, y: spot.y })),
    plate: { y: PLATE.y, half: PLATE.half, z: TUBE_Z + PLATE.depth / 2 },
    wires: routes.map((found) => found && { points: tracePath(found, 5), radius: found.radius }),
    view,
    wiring: false,
    camera: [rig.position.x / UNIT, rig.position.y / UNIT, rig.position.z / UNIT],
    project: ([x, y, z]) => {
      const world = new THREE.Vector3(x * UNIT, y * UNIT, z * UNIT);
      const depth = world.clone().sub(rig.position).dot(rig.forward());
      const at = depth > 0.05 ? rig.project(world) : null;
      return at && { ...at, scale: UNIT / rig.metersPerPixel(depth) };
    },
  };
}

const name = (target: Target | null) => (target === null ? "nada" : target.kind === "wire" ? `cable ${target.index}` : target.kind === "door" ? "puerta" : `${target.kind} ${target.id}`);
const pickAt = (input: PickInput, point: Point3, reach = MOUSE_REACH, [dx, dy]: readonly [number, number] = [0, 0]) => {
  const at = input.project(point)!;
  return pickTarget(input, at.x + dx, at.y + dy, reach);
};

describe("tocar el cuadro en 3D", () => {
  for (const item of CASES)
    describe(item.name, () => {
      for (const [from, look] of [
        ["de frente", FRONT],
        ["como se abre en el ordenador", HOME],
        ["como se abre en el móvil", PHONE],
      ] as const) {
        const input = lookAt(item, look);
        it(`${from}, cada borna se puede tocar`, () => {
          const wrong = Object.values(input.scene.terminals)
            .map((terminal) => [`terminal ${terminal.id}`, name(pickAt(input, terminal.face))])
            .filter(([want, got]) => want !== got);
          expect(wrong).toEqual([]);
        });
        it(`${from}, cada palanca, botón y placa responde a lo suyo`, () => {
          const wrong: string[][] = [];
          const want = (label: string, point: Point3) => {
            const got = name(pickAt(input, point));
            if (got !== label) wrong.push([label, got]);
          };
          for (const lever of input.levers) want(`lever ${lever.id}`, [lever.x, lever.y, MM.lever - 4]);
          for (const test of input.tests) want(`test ${test.id}`, [test.x, test.y, MM.nose + 3]);
          for (const outlet of input.scene.outlets) want(outlet.kind === "push" ? `push ${outlet.id}` : outlet.circuit ? `outlet ${outlet.circuit.id}` : `lamp ${outlet.id}`, [outlet.x, input.plate.y, input.plate.z]);
          expect(wrong).toEqual([]);
        });
      }
    });

  const home = CASES[0];

  it("con la puerta cerrada, tocar la caja abre la puerta y las placas siguen respondiendo", () => {
    const input = lookAt(home, { ...HOME, view: "puerta" });
    const { terminals, outlets } = input.scene;
    expect(name(pickAt(input, terminals["IGA.Lt"].face))).toBe("puerta");
    expect(name(pickAt(input, [input.levers[0].x, input.levers[0].y, MM.lever]))).toBe("puerta");
    expect(name(pickAt(input, [outlets[0].x, input.plate.y, input.plate.z]))).toBe(`outlet ${outlets[0].circuit!.id}`);
    expect(pickTarget(input, 3, 3, MOUSE_REACH)).toBeNull();
  });

  it("con la tapa puesta se manejan las palancas, pero no hay bornas ni cables que tocar", () => {
    const input = lookAt(home, { ...FRONT, view: "tapa" });
    expect(name(pickAt(input, [input.levers[0].x, input.levers[0].y, MM.lever - 4]))).toBe("lever IGA");
    expect(name(pickAt(input, [input.tests[0].x, input.tests[0].y, MM.nose + 3]))).toBe("test ID1");
    for (const terminal of Object.values(input.scene.terminals)) expect(["terminal", "wire"]).not.toContain(pickAt(input, terminal.face)?.kind);
  });

  it("al señalar un cable se elige ese, o el que pasa por delante", () => {
    for (const item of CASES.slice(0, 4)) {
      const input = lookAt(item, FRONT);
      let own = 0;
      let seen = 0;
      input.wires.forEach((wire, index) => {
        if (!wire) return;
        // A mitad de su tramo más largo
        let best = 0;
        let point: Point3 = wire.points[0];
        for (let at = 1; at < wire.points.length; at++) {
          const [a, b] = [wire.points[at - 1], wire.points[at]];
          const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
          if (length <= best) continue;
          best = length;
          point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
        }
        const target = pickAt(input, point);
        seen++;
        if (target?.kind === "wire" && target.index === index) own++;
        // Si no sale él, es que lo tapa otra cosa que está más adelante
        else expect(target, `${item.wires[index].a} a ${item.wires[index].b}`).not.toBeNull();
      });
      expect(own / seen).toBeGreaterThan(0.8);
    }
  });

  it("junto a una borna, sobre un cable, se elige el cable; con una borna cogida, la borna", () => {
    const input = lookAt(home, FRONT);
    const index = home.wires.findIndex((wire) => wire.a === "P-C1.Lb" && wire.b === "O-C1.L");
    // El cable de fase pasa a 4 mm de la borna de tierra de su salida
    const at: Point3 = [input.scene.terminals["O-C1.L"].face[0], input.scene.terminals["O-C1.PE"].face[1], input.scene.terminals["O-C1.L"].face[2]];
    expect(name(pickAt(input, at))).toBe(`cable ${index}`);
    expect(pickAt({ ...input, wiring: true }, at)?.kind).toBe("terminal");
  });

  it("con el dedo se acierta aunque se toque al lado", () => {
    const input = lookAt(home, FRONT);
    const face = input.scene.terminals["S.L"].face;
    expect(name(pickAt(input, face, TOUCH_REACH, [-14, 10]))).toBe("terminal S.L");
    expect(name(pickAt(input, face, MOUSE_REACH, [-14, 10]))).not.toBe("terminal S.L");
  });

  it("desde muy de lado no se toca lo que tapa un aparato", () => {
    // Mirando casi desde abajo, las bornas de arriba quedan detrás de su aparato
    const input = lookAt(home, { ...FRONT, pitch: -1.2 });
    expect(name(pickAt(input, input.scene.terminals["P-C3.Lt"].face))).not.toBe("terminal P-C3.Lt");
  });
});
