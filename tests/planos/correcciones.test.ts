// Correcciones a mano sobre lo leído del plano: puntos que sobran, que faltan,
// mal reconocidos o mal colocados, estancias con otro nombre o tipo y puntos
// obligados a un circuito. Todo se tiene que recalcular con ellas.

import { describe, expect, it } from "vitest";
import { analyzePlan } from "@/lib/planos/analizar";
import { addedPointKey, countFloorEdits, roomEditKey, type FloorEdits } from "@/lib/planos/correcciones";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { EXAMPLE_BUILDINGS, exampleBuildingDxf } from "@/lib/planos/ejemplo-edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";

const source = exampleDxf(EXAMPLE_PLANS[0]);
const base = analyzePlan(source);
const pointsOf = (kind: string) => base.points.filter((point) => point.kind === kind);

describe("correcciones a mano en una vivienda", () => {
  it("sin correcciones da lo mismo que antes", () => {
    const same = analyzePlan(source, {}, {});
    expect(same.totals.cableM).toBe(base.totals.cableM);
    expect(same.points.map((point) => point.editKey)).toEqual(base.points.map((point) => point.editKey));
    expect(new Set(base.points.map((point) => point.editKey)).size).toBe(base.points.length);
    expect(same.warnings.some((warning) => warning.code === "manual-edits")).toBe(false);
  });

  it("quitar un punto lo saca de su circuito y de los metros", () => {
    const socket = pointsOf("socket")[0];
    const edited = analyzePlan(source, {}, { points: { [socket.editKey]: { removed: true } } });
    expect(edited.points).toHaveLength(base.points.length - 1);
    expect(edited.points.some((point) => point.editKey === socket.editKey)).toBe(false);
    // Los números siguen seguidos y los circuitos los encuentran.
    expect(edited.points.map((point) => point.id)).toEqual(edited.points.map((_, index) => index + 1));
    const ids = new Set(edited.points.map((point) => point.id));
    expect(edited.circuits.every((circuit) => circuit.pointIds.every((id) => ids.has(id)))).toBe(true);
    const before = base.circuits.filter((circuit) => circuit.code === "C2").reduce((sum, circuit) => sum + circuit.pointIds.length, 0);
    const after = edited.circuits.filter((circuit) => circuit.code === "C2").reduce((sum, circuit) => sum + circuit.pointIds.length, 0);
    expect(after).toBe(before - 1);
    expect(edited.warnings.find((warning) => warning.code === "manual-edits")?.message).toContain("1 punto quitado");
  });

  it("cambiar el tipo de un punto lo cambia de circuito y de altura", () => {
    const socket = pointsOf("socket").find((point) => !point.wet)!;
    const edited = analyzePlan(source, {}, { points: { [socket.editKey]: { kind: "washer" } } });
    const point = edited.points.find((item) => item.editKey === socket.editKey)!;
    expect(point.kind).toBe("washer");
    expect(point.edited).toBe("changed");
    expect(point.circuitId).toBe("C4");
    expect(point.heightM).toBe(edited.options.heightsM.washer);
  });

  it("añadir un punto lo cablea desde el cuadro, en su estancia", () => {
    const room = base.rooms.find((item) => item.type === "bedroom")!;
    const edited = analyzePlan(source, {}, { added: [{ id: 1, kind: "socket", position: room.center }] });
    expect(edited.points).toHaveLength(base.points.length + 1);
    const point = edited.points.find((item) => item.editKey === addedPointKey(1))!;
    expect(point.edited).toBe("added");
    expect(point.matchedBy).toBe("manual");
    expect(point.roomId).toBe(room.id);
    expect(point.circuitId?.startsWith("C2")).toBe(true);
    expect(point.lengthM).toBeGreaterThan(0);
    expect(edited.totals.cableM).toBeGreaterThan(base.totals.cableM);
  });

  it("mover un punto lejos del cuadro alarga su circuito", () => {
    const panel = pointsOf("panel")[0];
    const light = pointsOf("light").find((point) => point.lengthM !== null)!;
    // La estancia más alejada del cuadro.
    const far = [...base.rooms].sort(
      (a, b) => Math.hypot(b.center.x - panel.position.x, b.center.y - panel.position.y) - Math.hypot(a.center.x - panel.position.x, a.center.y - panel.position.y),
    )[0];
    const edited = analyzePlan(source, {}, { points: { [light.editKey]: { position: far.center } } });
    const moved = edited.points.find((point) => point.editKey === light.editKey)!;
    expect(moved.position).toEqual(far.center);
    expect(moved.roomId).toBe(far.id);
    expect(moved.roomName).toBe(far.name);
  });

  it("obligar un punto a otro circuito crea ese circuito", () => {
    const light = pointsOf("light")[0];
    const edited = analyzePlan(source, {}, { points: { [light.editKey]: { circuit: "C6" } } });
    const c6 = edited.circuits.find((circuit) => circuit.id === "C6")!;
    expect(c6).toBeDefined();
    expect(c6.baseCode).toBe("C1");
    expect(c6.pointIds).toEqual([edited.points.find((point) => point.editKey === light.editKey)!.id]);
  });

  it("una estancia de otro tipo cambia las tomas de circuito (C2 ↔ C5)", () => {
    const bedroom = base.rooms.find((room) => room.type === "bedroom" && base.points.some((point) => point.roomId === room.id && point.kind === "socket"))!;
    const sockets = base.points.filter((point) => point.roomId === bedroom.id && point.kind === "socket").length;
    const edits: FloorEdits = { rooms: { [roomEditKey(bedroom.center)]: { at: bedroom.center, name: "Cocina office", type: "kitchen" } } };
    const edited = analyzePlan(source, {}, edits);
    const room = edited.rooms.find((item) => item.id === bedroom.id)!;
    expect(room.name).toBe("Cocina office");
    expect(room.type).toBe("kitchen");
    const inRoom = edited.points.filter((point) => point.roomId === bedroom.id && point.kind === "socket");
    expect(inRoom.every((point) => point.wet && point.roomName === "Cocina office")).toBe(true);
    const wet = (analysis: typeof base) => analysis.points.filter((point) => point.kind === "socket" && point.wet).length;
    expect(wet(edited)).toBe(wet(base) + sockets);
    // La estancia original no cambia (la lectura no se toca).
    expect(base.rooms.find((item) => item.id === bedroom.id)!.name).not.toBe("Cocina office");
    expect(countFloorEdits(edits)).toBe(1);
  });

  it("en el edificio de una planta da lo mismo que en la vivienda suelta", () => {
    const socket = pointsOf("socket")[0];
    const edits: FloorEdits = { points: { [socket.editKey]: { removed: true } }, added: [{ id: 3, kind: "light", position: base.rooms[0].center }] };
    const plan = analyzePlan(source, {}, edits);
    const building = analyzeBuilding([{ name: EXAMPLE_PLANS[0].fileName, source }], { edits: { [`0.0`]: edits } });
    expect(building.single).toBe(true);
    expect(building.totals.cableM).toBeCloseTo(plan.totals.cableM, 9);
    expect(building.floors[0].analysis.points).toHaveLength(plan.points.length);
  });
});

describe("correcciones guardadas cuando el plano se lee de otra manera", () => {
  const sockets = pointsOf("socket");
  // Guardadas con el tipo que tenía el símbolo entonces, como están en las cuentas
  const edits: FloorEdits = { points: { [sockets[0].editKey]: { removed: true }, [sockets[1].editKey]: { kind: "washer" } } };
  const codes = (analysis: typeof base) => analysis.warnings.map((warning) => warning.code);
  const blocks = Object.fromEntries([...new Set(sockets.map((point) => point.block!))].map((name) => [name, "wetSocket" as const]));

  it("siguen valiendo si el símbolo pasa a ser otra cosa, y se pueden deshacer", () => {
    const edited = analyzePlan(source, { blockKinds: blocks }, edits);
    expect(edited.points).toHaveLength(base.points.length - 1);
    const washer = edited.points.find((point) => point.kind === "washer" && point.edited === "changed")!;
    expect(washer.position).toEqual(sockets[1].position);
    // La clave es la guardada: con ella la pantalla encuentra la corrección para cambiarla o quitarla
    expect(washer.editKey).toBe(sockets[1].editKey);
    expect(codes(edited)).toContain("manual-edits");
    expect(codes(edited)).not.toContain("manual-edits-lost");
  });

  it("una corrección hecha con cada tipo en el mismo sitio: manda la del tipo que se lee", () => {
    const both: FloorEdits = { points: { ...edits.points, [sockets[1].editKey.replace(/^\w+@/, "wetSocket@")]: { kind: "dryer" } } };
    const kindAt = (analysis: typeof base) => analysis.points.find((point) => point.position.x === sockets[1].position.x && point.position.y === sockets[1].position.y)!.kind;
    expect(kindAt(analyzePlan(source, {}, both))).toBe("washer");
    const asWet = analyzePlan(source, { blockKinds: blocks }, both);
    expect(kindAt(asWet)).toBe("dryer");
    expect(codes(asWet)).not.toContain("manual-edits-lost");
  });

  it("si se cambia la unidad y no encuentran su punto, se avisa", () => {
    const other = base.unit === "cm" ? "mm" : "cm";
    const moved = analyzePlan(source, { unit: other }, edits);
    expect(moved.points.some((point) => point.edited)).toBe(false);
    expect(moved.warnings.find((warning) => warning.code === "manual-edits-lost")?.message).toContain("2 correcciones a mano no encuentran");
  }, 30_000);
});

describe("correcciones a mano en un edificio", () => {
  it("un punto quitado en una planta deja de contar en el edificio", () => {
    const example = EXAMPLE_BUILDINGS[0];
    const dxf = exampleBuildingDxf(example);
    const building = analyzeBuilding([{ name: example.fileName, source: dxf }]);
    const floor = building.floors[1];
    const target = floor.analysis.points.find((point) => point.kind === "socket" && point.circuitId !== null)!;
    const edited = analyzeBuilding([{ name: example.fileName, source: dxf }], { edits: { [floor.key]: { points: { [target.editKey]: { removed: true } } } } });
    const after = edited.floors.find((item) => item.key === floor.key)!;
    expect(after.analysis.points).toHaveLength(floor.analysis.points.length - 1);
    expect(edited.totals.cableM).toBeLessThan(building.totals.cableM);
    // Las demás plantas no cambian.
    for (const other of edited.floors.filter((item) => item.key !== floor.key)) {
      expect(other.analysis.points.length).toBe(building.floors.find((item) => item.key === other.key)!.analysis.points.length);
    }
  }, 120_000);
});
