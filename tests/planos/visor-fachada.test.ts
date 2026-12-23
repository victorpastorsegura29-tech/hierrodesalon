// La envolvente del edificio en el visor 3D (`fachada.ts`): que las mallas midan lo
// que mide el edificio, miren hacia fuera y lleven cada cosa donde toca (portal y
// escaparates en la baja, acera a ras de calle, cubierta en la última planta), y qué
// se ve según lo que haya a la vista (`fachada-vista.ts`).

import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { buildingFrame, SceneCache, shellWork } from "@/app/planos/visor/datos";
import { BAND_M, BAND_OUT_M, buildFacade, buildShell, SHELL_ROLE, type FloorFacade, type FloorShell } from "@/app/planos/visor/fachada";
import { BuildingShell, type ShellMaterials } from "@/app/planos/visor/fachada-vista";
import type { MeshChunk } from "@/app/planos/visor/piezas";
import { hiddenByWalls } from "@/app/planos/visor/simbolos-vista";
import { analyzeBuilding, type BuildingAnalysis } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { offsetRing, ringArea, type StoreyShape } from "@/lib/planos/envolvente";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { randomBuilding } from "./edificio-aleatorio";

interface Floor {
  shell: FloorShell;
  facade: FloorFacade;
  shape: StoreyShape;
  ceilingM: number;
  base: number;
}

function floorsOf(building: BuildingAnalysis): Floor[] {
  const cache = new SceneCache(building);
  const frame = buildingFrame(building);
  return building.floors.map((_, floorIndex) => {
    const work = shellWork(building, floorIndex, frame, cache);
    return { shell: buildShell(work), facade: buildFacade(work, floorIndex === building.floors.length - 1), shape: work.shape, ceilingM: work.scene.ceilingM, base: work.place.y(0) };
  });
}

interface Face {
  role: number;
  /** Lo que lleva en los decimales (persiana echada). */
  share: number;
  area: number;
  /** Normal que sale de los vértices (por el orden en que se dibuja) y la que lleva apuntada. */
  drawn: THREE.Vector3;
  normal: THREE.Vector3;
  centre: THREE.Vector3;
}

function facesOf({ attributes, index }: MeshChunk): Face[] {
  const { position, normal, aFace } = attributes;
  const at = (i: number) => new THREE.Vector3(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]);
  const faces: Face[] = [];
  for (let i = 0; i < index!.length; i += 3) {
    const [a, b, c] = [index![i], index![i + 1], index![i + 2]];
    const [pa, pb, pc] = [at(a), at(b), at(c)];
    const drawn = pb.clone().sub(pa).cross(pc.clone().sub(pa));
    const area = drawn.length() / 2;
    faces.push({ role: Math.floor(aFace[a * 4] + 0.001), share: aFace[a * 4] % 1, area, drawn: drawn.normalize(), normal: new THREE.Vector3(normal[a * 3], normal[a * 3 + 1], normal[a * 3 + 2]), centre: pa.add(pb).add(pc).divideScalar(3) });
  }
  return faces;
}

const areaOf = (faces: Face[], ...roles: number[]) => faces.filter((face) => roles.includes(face.role)).reduce((sum, face) => sum + face.area, 0);
const WALLS = [SHELL_ROLE.plaster, SHELL_ROLE.stone, SHELL_ROLE.basement];
const CLOSURES = [SHELL_ROLE.glass, SHELL_ROLE.door, SHELL_ROLE.garage];

/** Lo que tiene que cumplir la envolvente de cualquier edificio. */
function checkEnvelope(building: BuildingAnalysis): string[] {
  const wrong: string[] = [];
  floorsOf(building).forEach(({ shell, facade, shape, ceilingM }, i) => {
    const { name, repeat, elevationM } = building.floors[i];
    const say = (text: string) => wrong.push(`${name}: ${text}`);
    const near = (one: number, other: number, what: string) => {
      if (Math.abs(one - other) > 0.02 + other * 0.002) say(`${what}: ${one.toFixed(2)} m² y son ${other.toFixed(2)}`);
    };
    const chunks = [shell.slab, shell.street, facade.walls, facade.copies, facade.roof].filter((chunk): chunk is MeshChunk => chunk !== null);
    for (const chunk of chunks) {
      if (Object.values(chunk.attributes).some((values) => values.some((value) => !Number.isFinite(value)))) say("un número que no lo es");
      const turned = facesOf(chunk).filter((face) => face.area > 1e-6 && face.drawn.dot(face.normal) < 0.99).length;
      if (turned > 0) say(`${turned} caras del revés`);
    }
    // El muro y lo que cierra sus huecos cubren cada paño entero, una vez.
    const wanted = shape.facade.reduce((sum, { a, b }) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0) * ceilingM;
    const holes = shape.facade.flatMap((panel) => panel.holes).reduce((sum, hole) => sum + (hole.to - hole.from) * (Math.min(hole.opening.topM, ceilingM) - hole.opening.sillM), 0);
    const walls = facesOf(facade.walls);
    near(areaOf(walls, ...WALLS), wanted - holes, "muro");
    near(areaOf(walls, ...CLOSURES), holes, "huecos");
    if ((facade.copies !== null) !== repeat > 1) say("copias que no tocan");
    if (facade.copies) near(areaOf(facesOf(facade.copies), ...WALLS, ...CLOSURES), wanted * (repeat - 1), "fachada de las copias");
    // Cada cosa en su planta.
    const cladding = elevationM < -0.01 ? SHELL_ROLE.basement : elevationM < 0.01 ? SHELL_ROLE.stone : SHELL_ROLE.plaster;
    if (walls.some((face) => WALLS.includes(face.role as never) && face.role !== cladding)) say("la fachada no es del material de su planta");
    if ((shell.street !== null) !== Math.abs(elevationM) < 0.01) say("la acera no está en la calle");
    if ((facade.roof !== null) !== (i === building.floors.length - 1)) say("la cubierta no está en la última planta");
    if (facade.roof) near(areaOf(facesOf(facade.roof), SHELL_ROLE.roof), shape.covered.reduce((sum, ring) => sum + ringArea(offsetRing(ring, BAND_OUT_M)), 0), "cubierta");
  });
  return wrong;
}

const example = analyzeBuilding([{ name: "edificio", source: exampleBuildingDxf(EXAMPLE_BUILDINGS[0]) }]);
const exampleFloors = floorsOf(example);

describe("fachada del edificio de ejemplo", () => {
  it("cubre todos los paños, mira hacia fuera y lleva cada cosa en su planta", () => {
    expect(checkEnvelope(example)).toEqual([]);
    const box = new THREE.Box3().setFromPoints(facesOf(exampleFloors[0].facade.walls).map((face) => face.centre));
    const centre = box.getCenter(new THREE.Vector3());
    for (const { facade } of exampleFloors) {
      for (const face of facesOf(facade.walls).filter(({ role }) => WALLS.includes(role as never))) {
        expect(face.normal.x * (face.centre.x - centre.x) + face.normal.z * (face.centre.z - centre.z)).toBeGreaterThan(0);
      }
    }
  });

  it("el portal es una puerta, los locales llevan escaparate y arriba solo hay ventanas", () => {
    const [ground, ...upper] = exampleFloors.map(({ facade }) => facesOf(facade.walls));
    expect(areaOf(ground, SHELL_ROLE.door)).toBeGreaterThan(1.5);
    expect(Math.max(...ground.filter((face) => face.role === SHELL_ROLE.glass).map((face) => face.area))).toBeGreaterThan(2);
    for (const faces of upper) expect(areaOf(faces, SHELL_ROLE.door, SHELL_ROLE.garage)).toBe(0);
  });

  it("las persianas, solo a medio echar y no en todas las ventanas", () => {
    const glass = exampleFloors.flatMap(({ facade }) => facesOf(facade.walls).filter((face) => face.role === SHELL_ROLE.glass));
    const lowered = glass.filter((face) => face.share > 0.03);
    expect(lowered.length).toBeGreaterThan(0);
    expect(lowered.length).toBeLessThan(glass.length / 2);
    for (const face of lowered) expect(face.share).toBeLessThan(0.75);
  });

  it("entre el techo de una planta y el forjado de la de encima no queda rendija", () => {
    exampleFloors.forEach(({ shell, ceilingM, base }, i) => {
      const heights = facesOf(shell.slab).filter((face) => face.role === SHELL_ROLE.infill).map((face) => face.centre.y - base);
      expect(heights.length).toBeGreaterThan(0);
      expect(Math.min(...heights)).toBeGreaterThan(ceilingM);
      expect(Math.max(...heights)).toBeLessThan(example.floors[i].heightM - BAND_M);
    });
  });

  it("la acera rodea el edificio y no se mete debajo", () => {
    const pavement = facesOf(exampleFloors[0].shell.street!).filter((face) => face.role === SHELL_ROLE.pavement);
    // 1,70 m por cada lado menos el bordillo y las esquinas redondeadas.
    const area = pavement.reduce((sum, face) => sum + face.area, 0);
    expect(area).toBeGreaterThan(100);
    expect(area).toBeLessThan((16.15 + 3.4) * (17.55 + 3.4) - 16.15 * 17.55);
    for (const face of pavement) expect(face.normal.y).toBe(1);
  });

  it("tapa lo que tiene detrás visto desde la calle, y no lo que se ve por arriba", () => {
    const { facade, base, ceilingM } = exampleFloors[1];
    const xs = [...facade.faces].filter((_, i) => i % 9 === 0);
    const zs = [...facade.faces].filter((_, i) => i % 9 === 1);
    // Un enchufe en la cara de dentro de la fachada principal (la de Z grande).
    const [x, y, z] = [(Math.min(...xs) + Math.max(...xs)) / 2, base + 0.3, Math.max(...zs) - 0.2];
    const hidden = (ey: number, ez: number) => hiddenByWalls(facade.faces, base, 1e6, false, x, base + ey, z + ez, x, y, z);
    expect(hidden(1.6, 12)).toBe(true);
    expect(hidden(8, 12)).toBe(true);
    // Casi a plomo, se asoma por encima del muro; y desde el otro lado, la fachada de detrás no estorba.
    expect(hidden(ceilingM * 8, 1)).toBe(false);
    expect(hidden(8, -30)).toBe(false);
  });
});

describe("fachadas de edificios al azar", () => {
  it("con sótano, plantas repetidas, áticos y casas de dos plantas", { timeout: 120_000 }, () => {
    const wrong: string[] = [];
    const seen = { basement: 0, repeated: 0, house: 0 };
    for (let seed = 1; seed <= 8; seed++) {
      const kind = (["residential", "residential", "offices", "house"] as const)[seed % 4];
      const { generated } = randomBuilding(seed, { kind, arrangement: "row" });
      const building = analyzeBuilding([{ name: "edificio", source: writeDxf(generated.files[0].drawing) }]);
      if (building.single) continue;
      if (building.floors[0].elevationM < 0) seen.basement++;
      if (building.floors.some((floor) => floor.repeat > 1)) seen.repeated++;
      if (kind === "house") seen.house++;
      wrong.push(...checkEnvelope(building).map((text) => `edificio ${seed}, ${text}`));
    }
    expect(wrong).toEqual([]);
    for (const [what, count] of Object.entries(seen)) expect(count, what).toBeGreaterThan(1);
  });
});

describe("qué se ve de la envolvente", () => {
  const materials = (): ShellMaterials => ({ slabs: new THREE.MeshLambertMaterial(), facade: new THREE.MeshLambertMaterial(), rise: { uShellTop: { value: 0 }, uShellEdge: { value: new THREE.Color() }, uShellNear: { value: 0 } } });
  /** Vértices que se dibujan de cada malla del grupo: la fachada y los forjados. */
  const drawn = (shell: BuildingShell): [walls: number, slabs: number] => {
    const [walls, slabs] = shell.group.children.map((object) => {
      const mesh = object as THREE.Mesh;
      return mesh.visible ? mesh.geometry.groups.reduce((sum, group) => sum + group.count, 0) : 0;
    });
    return [walls, slabs];
  };
  const { generated } = randomBuilding(5, { kind: "residential", arrangement: "row" });
  const building = analyzeBuilding([{ name: "edificio", source: writeDxf(generated.files[0].drawing) }]);
  const floors = floorsOf(building);
  const count = (chunk: MeshChunk | null) => chunk?.index?.length ?? 0;

  it("la fachada sube y baja, y solo se adelanta mientras se ve lo de dentro", () => {
    const given = materials();
    const shell = new BuildingShell(given);
    floors.forEach(({ shell: floor, facade }, i) => {
      shell.addSlab(i, floor);
      shell.addFacade(facade);
    });
    expect(shell.shown).toBe(false);
    expect(drawn(shell)[0]).toBe(0);
    expect(shell.facesOf(1)).toBeNull();
    let steps = 0;
    let before = -Infinity;
    while (shell.update(true, -3, 12, 1 / 30, false)) {
      const top = given.rise.uShellTop.value;
      expect(top).toBeGreaterThan(before);
      before = top;
      steps++;
    }
    expect(steps).toBeGreaterThan(20);
    expect(shell.raised).toBe(true);
    expect(given.rise.uShellNear.value).toBeGreaterThan(0.3);
    expect(shell.facesOf(1)).toBe(floors[1].facade.faces);
    shell.setSealed(true);
    expect(given.rise.uShellNear.value).toBe(0);
    shell.setSealed(false);
    // Quien ha pedido menos movimiento la ve bajar de golpe.
    shell.update(false, -3, 12, 1 / 30, true);
    expect(shell.shown).toBe(false);
    expect(given.rise.uShellNear.value).toBe(0);
  });

  it("la acera solo si no se ve nada bajo la calle, la cubierta en la última y las copias si tienen algo encima", () => {
    expect(building.floors.map(({ name, repeat }) => [name, repeat])).toEqual([["Sótano", 1], ["Planta baja", 1], ["Planta tipo", 3]]);
    const shell = new BuildingShell(materials());
    floors.forEach(({ shell: floor, facade }, i) => {
      shell.addSlab(i, floor);
      shell.addFacade(facade);
    });
    shell.update(true, -3, 12, 1, true);
    const [basement, ground, typical] = floors;
    const walls = [basement, ground, typical].map(({ facade }) => count(facade.walls));
    const slabs = [basement, ground, typical].map(({ shell: floor }) => count(floor.slab));
    // Separadas: cada planta con su fachada y abierta por arriba. De la que se repite, ni copias ni cubierta.
    shell.setRange(0, 2, -1, []);
    expect(drawn(shell)).toEqual([walls[0] + walls[1] + walls[2], slabs[0] + slabs[1] + slabs[2]]);
    // Cerrado: del sótano no se ve nada y aparece la acera.
    shell.setRange(1, 2, 2, [1]);
    expect(drawn(shell)).toEqual([walls[1] + walls[2] + count(typical.facade.copies) + count(typical.facade.roof), slabs[1] + slabs[2] + count(ground.shell.street)]);
    // Otra planta apoyada encima también las cierra.
    shell.setRange(0, 2, -1, [0, 2]);
    expect(drawn(shell)[0]).toBe(walls[0] + walls[1] + walls[2] + count(typical.facade.copies));
  });
});
