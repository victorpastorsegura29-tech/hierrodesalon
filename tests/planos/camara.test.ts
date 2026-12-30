import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { gapM, wallYaw } from "@/app/planos/camara/dos-puntos";
import { frameOf, sheetSpot, SHEET } from "@/app/planos/camara/colocar";
import sheet from "@/app/planos/camara/hoja.json";
import { buildCameraModel, shownChannels, type ModelRequest } from "@/app/planos/camara/modelo";
import { cameraRooms, firstSpot, standBackM, wallAhead, type CameraSpot } from "@/app/planos/camara/referencias";
import { channelFilter } from "@/app/planos/visor/canales";
import { buildFloorData, buildingFrame, placerOf, SceneCache, type FloorInstall } from "@/app/planos/visor/datos";
import { buildUsdz, sheetWidthUnit, usdScene, type CameraMesh } from "@/lib/planos/camara/usdz";
import { analyzeBuilding, type BuildingAnalysis } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { linearRgb } from "@/app/planos/visor/piezas";


const NOTHING: ReadonlySet<string> = new Set();

function installOf(building: BuildingAnalysis, floorIndex: number, part: "electric" | "telecom"): FloorInstall {
  const data = buildFloorData(building, { floorIndex, part }, new SceneCache(building));
  if (!("install" in data)) throw new Error("Sin instalación");
  return data.install;
}

const flat = analyzeBuilding([{ name: EXAMPLE_PLANS[0].fileName, source: exampleDxf(EXAMPLE_PLANS[0]) }]);
const flatInstall = installOf(flat, 0, "electric");
const flatSpots = cameraRooms(flat, flatInstall).flatMap((room) => room.spots);
const panel = flatSpots.find((spot) => spot.symbol === "panel")!;

function request(building: BuildingAnalysis, install: FloorInstall, spot: CameraSpot, changes: Partial<ModelRequest> & { sheetHeightM?: number } = {}): ModelRequest {
  const { sheetHeightM = null, ...rest } = changes;
  const place = placerOf(building.floors[install.floorIndex], buildingFrame(building));
  return { building, install, roomId: null, hidden: NOTHING, filterBy: "circuit", hiddenSymbols: NOTHING, frame: frameOf(spot, place, sheetHeightM), mount: sheetHeightM === null ? "floor" : "sheet", ...rest };
}

const vertices = (meshes: readonly CameraMesh[]): Array<[number, number, number]> =>
  meshes.flatMap(({ positions }) => Array.from({ length: positions.length / 3 }, (_, i): [number, number, number] => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]));

const nearest = (all: ReadonlyArray<readonly number[]>, to: readonly number[]) => Math.min(...all.map((at) => Math.hypot(at[0] - to[0], at[1] - to[1], at[2] - to[2])));

/** Dónde tiene que caer un punto del plano visto desde el mecanismo: a su derecha, hacia arriba y hacia fuera de la pared. */
function seenFrom(spot: CameraSpot, x: number, y: number, heightM: number): [number, number, number] {
  const [dx, dy] = [x - spot.at.x, y - spot.at.y];
  // De frente a la pared, la derecha es la dirección de fuera girada 90° a izquierdas en planta.
  return [dx * -spot.facing.y + dy * spot.facing.x, heightM, dx * spot.facing.x + dy * spot.facing.y];
}

describe("el modelo queda a tamaño real y en su sitio", () => {
  // Mecanismos que miran a los cuatro lados: un signo cambiado se ve en alguno.
  const byFacing = new Map(flatSpots.map((spot) => [`${Math.round(spot.facing.x)},${Math.round(spot.facing.y)}`, spot]));

  it("hay referencias en las cuatro direcciones", () => expect(byFacing.size).toBe(4));

  it.each([...byFacing])("en el suelo, con la pared mirando a %s, cada mecanismo está donde dice el plano", (_, spot) => {
    const all = vertices(buildCameraModel(request(flat, flatInstall, spot)));
    for (const point of flat.floors[0].analysis.points) {
      // En el modelo eléctrico las tomas de telecomunicaciones no se cablean y el plano no les pone altura.
      if (point.kind === "telecom") continue;
      const expected = seenFrom(spot, point.position.x, point.position.y, point.heightM);
      expect(nearest(all, expected), `${point.kind} ${point.id}`).toBeLessThan(0.12);
    }
  });

  it("el propio mecanismo queda encima del origen, a su altura y pegado a la pared", () => {
    for (const spot of byFacing.values()) {
      const near = vertices(buildCameraModel(request(flat, flatInstall, spot))).filter(([x, y, z]) => Math.abs(x) < 0.04 && Math.abs(y - spot.heightM) < 0.04 && Math.abs(z) < 0.2);
      expect(near.length).toBeGreaterThan(0);
      // Nada de él se mete más que un tubo en la pared.
      expect(Math.min(...near.map(([, , z]) => z))).toBeGreaterThan(-0.08);
    }
  });

  it("con la hoja es lo mismo, con la Y hacia fuera del papel y la Z hacia abajo", () => {
    const heightM = 1.37;
    const floor = buildCameraModel(request(flat, flatInstall, panel));
    const onSheet = buildCameraModel(request(flat, flatInstall, panel, { sheetHeightM: heightM }));
    // La primera pieza de cada uno es la misma; las marcas del final cambian.
    expect(onSheet[0].positions.length).toBe(floor[0].positions.length);
    for (let i = 0; i < floor[0].positions.length; i += 3) {
      const [x, y, z] = floor[0].positions.subarray(i, i + 3);
      const [sx, sy, sz] = onSheet[0].positions.subarray(i, i + 3);
      expect(Math.max(Math.abs(sx - x), Math.abs(sy - z), Math.abs(sz - (heightM - y)))).toBeLessThan(1e-4);
    }
  });

  it("los tubos tienen el diámetro de su circuito", () => {
    for (const circuit of flat.circuits) {
      const channel = flatInstall.channels.find(({ key }) => key === `c:${circuit.id}`);
      if (channel) expect(channel.radiusM * 2000, circuit.code).toBeCloseTo(circuit.conduitMm, 5);
    }
    // Y así salen: el tubo del punto de luz que baja al interruptor.
    const all = buildCameraModel(request(flat, flatInstall, panel, { hiddenSymbols: new Set() }));
    const light = flat.circuits.find((circuit) => circuit.code === "C1")!;
    const color = linearRgb(flatInstall.channels.find(({ key }) => key === `c:${light.id}`)!.color);
    const own = vertices(all.filter((mesh) => mesh.glow === 0.25 && color.every((value, i) => Math.abs(value - mesh.color[i]) < 1e-3)));
    const heights = own.map(([, y]) => y);
    expect(Math.max(...heights)).toBeLessThan(flat.floors[0].analysis.options.ceilingHeightM + 0.35);
    expect(Math.min(...heights)).toBeGreaterThan(0.8);
  });

  it("los triángulos miran hacia fuera y las normales miden 1", () => {
    for (const { positions, normals, index } of buildCameraModel(request(flat, flatInstall, panel, { roomId: panel.roomId }))) {
      expect(index.every((vertex) => vertex < positions.length / 3)).toBe(true);
      expect(positions.every(Number.isFinite)).toBe(true);
      let against = 0;
      for (let i = 0; i < index.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromArray(positions, index[i + k] * 3));
        const face = b.clone().sub(a).cross(c.clone().sub(a));
        const facing = new THREE.Vector3().fromArray(normals, index[i] * 3);
        expect(facing.length()).toBeCloseTo(1, 2);
        if (face.length() > 1e-9 && face.dot(facing) < 0) against++;
      }
      expect(against).toBe(0);
    }
  });
});

describe("solo lo de una estancia", () => {
  const { walls } = flat.floors[0].analysis.geometry;
  const rooms = flat.floors[0].analysis.rooms;

  it.each(rooms.filter((room) => flatSpots.some((spot) => spot.roomId === room.id)))("$name: nada se sale de ella", (room) => {
    const spot = flatSpots.find((item) => item.roomId === room.id)!;
    const corners = [
      [room.min.x, room.min.y],
      [room.max.x, room.max.y],
    ].map(([x, y]) => seenFrom(spot, x, y, 0));
    const [low, high] = [0, 2].map((axis) => [Math.min(corners[0][axis], corners[1][axis]), Math.max(corners[0][axis], corners[1][axis])]);
    const all = vertices(buildCameraModel(request(flat, flatInstall, spot, { roomId: room.id })));
    for (const [x, , z] of all) {
      // Un muro de aire y el grueso del tubo; la flecha del suelo puede asomar un poco más en un pasillo.
      expect(x).toBeGreaterThan(low[0] - 0.35);
      expect(x).toBeLessThan(low[1] + 0.35);
      expect(z).toBeGreaterThan(high[0] - 0.35);
      expect(z).toBeLessThan(high[1] + 0.35);
    }
    for (const other of flatSpots.filter((item) => item.roomId === room.id)) expect(nearest(all, seenFrom(spot, other.at.x, other.at.y, other.heightM)), other.name).toBeLessThan(0.12);
  });

  it("la planta entera tiene más tubo que una estancia", () => {
    const whole = buildCameraModel(request(flat, flatInstall, panel));
    const one = buildCameraModel(request(flat, flatInstall, panel, { roomId: panel.roomId }));
    expect(vertices(whole).length).toBeGreaterThan(vertices(one).length * 2);
  });

  it("la distancia a la pared de al lado es la del plano", () => {
    for (const spot of flatSpots) {
      if (!spot.side) continue;
      const room = rooms.find((item) => item.id === spot.roomId);
      if (!room) continue;
      // El punto de esa pared, medido desde el mecanismo, tiene que caer en un muro.
      const sign = spot.side.toward === "right" ? 1 : -1;
      const [x, y] = [spot.at.x + spot.facing.x * 0.04 - spot.facing.y * sign * spot.side.distanceM, spot.at.y + spot.facing.y * 0.04 + spot.facing.x * sign * spot.side.distanceM];
      const toWall = Math.min(
        ...walls.map(({ a, b }) => {
          const [ex, ey] = [b.x - a.x, b.y - a.y];
          const share = Math.min(1, Math.max(0, ((x - a.x) * ex + (y - a.y) * ey) / (ex * ex + ey * ey || 1)));
          return Math.hypot(x - a.x - ex * share, y - a.y - ey * share);
        }),
      );
      expect(toWall, spot.name).toBeLessThan(1e-6);
    }
  });

  it("quien mira se queda dentro de la estancia", () => {
    for (const spot of flatSpots) {
      const back = standBackM(walls, spot);
      expect(back).toBeGreaterThan(0.3);
      expect(back).toBeLessThanOrEqual(2);
      expect(wallAhead(walls, { x: spot.at.x + spot.facing.x * 0.04, y: spot.at.y + spot.facing.y * 0.04 }, spot.facing)).toBeGreaterThan(back - 0.04);
    }
  });
});

describe("lo que está apagado en el 3D tampoco sale con la cámara", () => {
  it("un circuito", () => {
    const [circuit] = flat.circuits;
    const hidden = new Set([circuit.id]);
    const channel = flatInstall.channels.findIndex(({ key }) => key === `c:${circuit.id}`);
    expect(shownChannels(request(flat, flatInstall, panel))).toContain(channel);
    expect(shownChannels(request(flat, flatInstall, panel, { hidden }))).not.toContain(channel);
    expect(vertices(buildCameraModel(request(flat, flatInstall, panel, { hidden }))).length).toBeLessThan(vertices(buildCameraModel(request(flat, flatInstall, panel))).length);
  });

  it("un tipo de mecanismo", () => {
    const outlet = flatSpots.find((spot) => spot.symbol !== "panel")!;
    const all = (hiddenSymbols: ReadonlySet<string>) => vertices(buildCameraModel(request(flat, flatInstall, outlet, { hiddenSymbols }))).length;
    expect(all(new Set([outlet.symbol]))).toBeLessThan(all(NOTHING));
  });

  it("cada canal se apaga con su botón de la leyenda", () => {
    const codeOf = (id: string) => (id === "v1-c2" ? "C2" : undefined);
    expect(channelFilter("c:v1-c2", "circuit", codeOf)).toBe("v1-c2");
    expect(channelFilter("c:v1-c2", "code", codeOf)).toBe("C2");
    expect(channelFilter("link:shaft", "code", codeOf)).toBe("di");
    expect(channelFilter("link:general", "code", codeOf)).toBe("lga");
    expect(channelFilter("tel:principal", "network", codeOf)).toBe("canalizaciones");
    expect(channelFilter("tel:rtv", "network", codeOf)).toBe("coax");
    expect(channelFilter("tel:fiber", "network", codeOf)).toBe("fiber");
    expect(channelFilter("otra", "network", codeOf)).toBeNull();
  });
});

describe("en un edificio", () => {
  const building = analyzeBuilding([{ name: EXAMPLE_BUILDINGS[0].fileName, source: exampleBuildingDxf(EXAMPLE_BUILDINGS[0]) }]);

  it.each(["electric", "telecom"] as const)("la planta de arriba se cuelga de su propio suelo (%s)", (part) => {
    const floorIndex = building.floors.length - 2;
    const install = installOf(building, floorIndex, part);
    const rooms = cameraRooms(building, install);
    const spot = firstSpot(rooms, null)!;
    expect(spot).not.toBeNull();
    expect(spot.heightM).toBeGreaterThan(0);
    expect(spot.heightM).toBeLessThan(building.floors[floorIndex].clearHeightM);
    const all = vertices(buildCameraModel(request(building, install, spot, { filterBy: part === "electric" ? "code" : "network" })));
    const heights = all.map(([, y]) => y);
    // Ni rastro de las plantas de abajo: su suelo es el cero.
    expect(Math.min(...heights)).toBeGreaterThan(-0.5);
    expect(Math.max(...heights)).toBeLessThan(building.floors[floorIndex].clearHeightM + 0.4);
    expect(nearest(all, [0, spot.heightM, 0])).toBeLessThan(0.12);
    // Los nombres dicen de qué vivienda son.
    expect(new Set(rooms.map((room) => room.id)).size).toBe(rooms.length);
  });
});

describe("la hoja impresa", () => {
  it("se pega en su sitio, encima o, si no cabe, debajo", () => {
    const at = (heightM: number, symbol: CameraSpot["symbol"] = "switch") => ({ symbol, heightM });
    expect(sheetSpot(at(1.1), "centre", 2.5)).toEqual({ heightM: 1.1, side: "centre" });
    const above = sheetSpot(at(1.1), "beside", 2.5);
    expect(above.side).toBe("above");
    // El borde de abajo del papel, justo por encima del mecanismo.
    expect(above.heightM - (sheet.paperHeightMm - sheet.topMm - sheet.heightMm / 2) / 1000).toBeGreaterThanOrEqual(1.1 + 0.05 - 1e-9);
    const below = sheetSpot(at(2.3), "beside", 2.5);
    expect(below.side).toBe("below");
    expect(below.heightM + (sheet.topMm + sheet.heightMm / 2) / 1000).toBeLessThanOrEqual(2.3 - 0.05 + 1e-9);
  });

  it("la imagen, el PDF y las medidas van a la par", async () => {
    expect(SHEET).toEqual({ widthM: 0.18, heightM: 0.2 });
    const png = readFileSync("app/planos/camara/hoja-camara.png");
    const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    expect(width / height).toBeCloseTo(sheet.widthMm / sheet.heightMm, 3);
    const pdf = await PDFDocument.load(new Uint8Array(readFileSync("public/planos/hoja-camara.pdf")));
    expect(pdf.getPageCount()).toBe(1);
    const page = pdf.getPage(0).getSize();
    const mm = (points: number) => (points / 72) * 25.4;
    expect(Math.abs(mm(page.width) - sheet.paperWidthMm)).toBeLessThan(0.5);
    expect(Math.abs(mm(page.height) - sheet.paperHeightMm)).toBeLessThan(0.5);
  });
});

describe("archivo para el iPhone", () => {
  const meshes = buildCameraModel(request(flat, flatInstall, panel, { roomId: panel.roomId }));
  const png = new Uint8Array(readFileSync("app/planos/camara/hoja-camara.png"));

  /** Archivos del zip leídos de sus cabeceras: nombre, si va comprimido y dónde empieza. */
  function entries(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const result: Array<{ name: string; method: number; start: number; size: number }> = [];
    for (let at = 0; view.getUint32(at, true) === 0x04034b50; ) {
      const [size, nameLength, extraLength] = [view.getUint32(at + 18, true), view.getUint16(at + 26, true), view.getUint16(at + 28, true)];
      const start = at + 30 + nameLength + extraLength;
      result.push({ name: new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength)), method: view.getUint16(at + 8, true), start, size });
      at = start + size;
    }
    return result;
  }

  it("va sin comprimir, con la escena la primera y cada archivo en un múltiplo de 64", async () => {
    const blob = buildUsdz(meshes, { kind: "image", image: { png, widthM: 0.18, unit: "m" } });
    expect(blob.type).toBe("model/vnd.usdz+zip");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const files = entries(bytes);
    expect(files.map((file) => file.name)).toEqual(["modelo.usda", "hoja/hoja.png"]);
    for (const file of files) expect([file.method, file.start % 64]).toEqual([0, 0]);
    expect(Buffer.from(bytes.subarray(files[1].start, files[1].start + files[1].size)).equals(Buffer.from(png))).toBe(true);
    expect(entries(new Uint8Array(await buildUsdz(meshes).arrayBuffer())).map((file) => file.name)).toEqual(["modelo.usda"]);
  });

  it("dice de qué se cuelga y en qué unidad", () => {
    const floor = usdScene(meshes, { kind: "floor" });
    expect(floor).toContain("metersPerUnit = 1\n");
    expect(floor).toContain('upAxis = "Y"');
    expect(floor).toContain('preliminary:anchoring:type = "plane"');
    expect(floor).not.toContain("ReferenceImage");
    expect(usdScene(meshes, { kind: "image", image: { png, widthM: 0.18, unit: "m" } })).toContain("physicalWidth = 0.18\n");
    expect(usdScene(meshes, { kind: "image", image: { png, widthM: 0.18, unit: "cm" } })).toContain("physicalWidth = 18\n");
    // Ni un número roto, y cada pieza con su material.
    expect(floor).not.toMatch(/NaN|Infinity|undefined|e-\d/);
    expect(floor.match(/def Mesh /g)?.length).toBe(meshes.length);
    expect(floor.match(/def Material /g)?.length).toBe(meshes.length);
  });

  it("el ancho de la hoja, en centímetros hasta iOS 17 y en metros desde iOS 18", () => {
    const iphone = (os: string, safari: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${safari} Mobile/15E148 Safari/604.1`;
    expect(sheetWidthUnit(iphone("17_6_1", "17.6"))).toBe("cm");
    expect(sheetWidthUnit(iphone("18_0", "18.0"))).toBe("m");
    expect(sheetWidthUnit(iphone("18_7", "26.1"))).toBe("m");
    // El iPad se hace pasar por un Mac.
    expect(sheetWidthUnit("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15")).toBe("cm");
    expect(sheetWidthUnit("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15")).toBe("m");
    expect(sheetWidthUnit("otra cosa")).toBe("m");
  });
});

describe("colocarlo tocando dos puntos (Android)", () => {
  it("el modelo sigue la pared y mira hacia quien lo coloca, se toque hacia el lado que se toque", () => {
    for (let i = 0; i < 48; i++) {
      const wall = (i / 48) * Math.PI * 2;
      const along = new THREE.Vector3(Math.cos(wall), 0, Math.sin(wall));
      const out = new THREE.Vector3(-along.z, 0, along.x);
      const first = new THREE.Vector3(1.3, -1.4, -2.1);
      for (const [length, side] of [[0.8, 1], [-1.7, 1], [0.8, -1], [-1.7, -1]]) {
        const second = first.clone().addScaledVector(along, length);
        const viewer = first.clone().addScaledVector(out, side * 1.6).addScaledVector(along, 0.7).setY(0.1);
        expect(gapM(first, second)).toBeCloseTo(Math.abs(length), 6);
        const model = new THREE.Object3D();
        model.rotation.y = wallYaw(first, second, viewer);
        const [x, , z] = [0, 1, 2].map((axis) => new THREE.Vector3().setComponent(axis, 1).applyEuler(model.rotation));
        expect(Math.abs(x.dot(along))).toBeCloseTo(1, 6);
        expect(z.dot(out) * side).toBeCloseTo(1, 6);
      }
    }
  });
});
