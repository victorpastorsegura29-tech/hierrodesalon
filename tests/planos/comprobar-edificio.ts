// Comprobación completa de un edificio generado: lo escribe en DXF, lo analiza
// y compara el resultado con la «verdad» que conoce el generador. Devuelve la
// lista de diferencias encontradas (vacía si todo cuadra).

import { CIRCUIT_BY_KIND, type PointKind } from "@/lib/planos/clasificar";
import type { Point2 } from "@/lib/planos/dxf";
import { analyzeBuilding, selectionTotals, type BuildingAnalysis, type BuildingFloor, type BuildingUnit } from "@/lib/planos/edificio";
import { roomAt } from "@/lib/planos/estancias";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import type { LayoutPointKind } from "@/lib/planos/generador-edificio";
import type { RandomBuilding } from "./edificio-aleatorio";

const BUILDING_SYMBOLS = new Set<LayoutPointKind>(["meters", "cgp", "riti", "rits", "ritu"]);
const TELECOM_OUTLETS = new Set<LayoutPointKind>(["data", "rtv", "tba", "fiber", "configurable"]);

/** Tipo de punto que tiene que salir de cada símbolo dibujado (`null` = no es un punto: es un símbolo de edificio). */
function expectedKind(kind: LayoutPointKind): PointKind | null {
  if (BUILDING_SYMBOLS.has(kind)) return null;
  if (kind === "emergency") return "light";
  if (kind === "pau" || TELECOM_OUTLETS.has(kind)) return "telecom";
  return kind as PointKind;
}

const distance = (a: Point2, b: Point2): number => Math.hypot(a.x - b.x, a.y - b.y);

export interface BuildingCheck {
  problems: string[];
  building: BuildingAnalysis;
}

/** Tolerancias: alineación de plantas, superficies y recorridos fuera de su unidad. */
const ALIGN_TOLERANCE_M = 0.03;
const AREA_TOLERANCE = { absM2: 0.03, relative: 0.004 };
const OUTSIDE_TOLERANCE_M = 0.05;

export function checkBuilding(input: RandomBuilding): BuildingCheck {
  const { generated, kind } = input;
  const truth = generated.truth;
  const files = generated.files.map((file) => ({ name: file.name, source: writeDxf(file.drawing) }));
  const building = analyzeBuilding(files);
  const problems: string[] = [];
  const fail = (message: string) => {
    if (problems.length < 30) problems.push(message);
  };

  // ----- Plantas: cuántas, en qué orden, cómo se llaman y dónde están -----
  if (building.floors.length !== truth.floors.length) {
    fail(`salen ${building.floors.length} plantas y son ${truth.floors.length}`);
    return { problems, building };
  }
  const ordered = truth.floors.map((floor, index) => ({ floor, index })).sort((a, b) => a.floor.rank - b.floor.rank || a.index - b.index);
  const floorOf = new Map<number, BuildingFloor>();
  ordered.forEach(({ floor, index }, order) => {
    const found = building.floors[order];
    floorOf.set(index, found);
    if (found.name !== floor.name) fail(`la planta ${order + 1} se llama «${found.name}» y es «${floor.name}»`);
    if (found.repeat !== floor.repeat) fail(`${floor.name}: se repite ${found.repeat} veces y son ${floor.repeat}`);
    if (found.fileIndex !== floor.file) fail(`${floor.name}: sale del archivo ${found.fileIndex + 1} y está en el ${floor.file + 1}`);
  });
  // Al superponerlas, el origen del dibujo más el desplazamiento tiene que dar lo mismo en todas.
  const first = floorOf.get(ordered[0].index)!;
  const reference = { x: ordered[0].floor.origin.x + first.offset.x, y: ordered[0].floor.origin.y + first.offset.y };
  for (const { floor, index } of ordered.slice(1)) {
    const found = floorOf.get(index)!;
    const placed = { x: floor.origin.x + found.offset.x, y: floor.origin.y + found.offset.y };
    if (!found.aligned) fail(`${found.name}: no se ha encontrado cómo superponerla`);
    else if (distance(placed, reference) > ALIGN_TOLERANCE_M) fail(`${found.name}: superpuesta con ${distance(placed, reference).toFixed(2)} m de error`);
  }

  // ----- Estancias -----
  const roomIdOf = new Map<string, number>();
  truth.floors.forEach((floor, index) => {
    const found = floorOf.get(index)!;
    const used = new Map<number, number>();
    floor.rooms.forEach((room, roomIndex) => {
      const label = room.label || `estancia ${roomIndex + 1}`;
      const id = roomAt(found.analysis.floor, room.inside, 0.05);
      if (id === 0) {
        fail(`${found.name}: no se encuentra «${label}»`);
        return;
      }
      if (used.has(id)) fail(`${found.name}: «${label}» y «${floor.rooms[used.get(id)!].label}» salen como una sola estancia`);
      used.set(id, roomIndex);
      roomIdOf.set(`${index}|${roomIndex}`, id);
      const area = found.analysis.floor.rooms[id - 1].areaM2;
      if (Math.abs(area - room.areaM2) > Math.max(AREA_TOLERANCE.absM2, AREA_TOLERANCE.relative * room.areaM2)) {
        fail(`${found.name}, «${label}»: ${area.toFixed(2)} m² y son ${room.areaM2.toFixed(2)}`);
      }
    });
    if (found.analysis.floor.rooms.length !== floor.rooms.length) fail(`${found.name}: ${found.analysis.floor.rooms.length} estancias y son ${floor.rooms.length}`);
  });

  // ----- Unidades: cada una entera, sin mezclar, con su tipo y su nombre -----
  const unitByKey = new Map<string, BuildingUnit>(building.units.map((unit) => [unit.key, unit]));
  const keysOf = new Map<string | null, Set<string>>();
  truth.floors.forEach((floor, index) => {
    const found = floorOf.get(index)!;
    floor.rooms.forEach((room, roomIndex) => {
      const id = roomIdOf.get(`${index}|${roomIndex}`);
      if (id === undefined) return;
      const key = found.roomUnits[id];
      if (key === undefined) {
        fail(`${found.name}, «${room.label || `estancia ${roomIndex + 1}`}»: no está en ninguna unidad`);
        return;
      }
      const set = keysOf.get(room.unit) ?? new Set<string>();
      set.add(key);
      keysOf.set(room.unit, set);
    });
  });
  const owner = new Map<string, string | null>();
  for (const [unit, keys] of keysOf) {
    const name = unit ?? "zonas comunes";
    if (keys.size > 1) fail(`${name} sale partida en ${[...keys].map((key) => unitByKey.get(key)?.name ?? key).join(", ")}`);
    for (const key of keys) {
      if (owner.has(key) && owner.get(key) !== unit) fail(`${unitByKey.get(key)?.name ?? key} junta ${owner.get(key) ?? "zonas comunes"} y ${name}`);
      owner.set(key, unit);
    }
  }
  for (const key of keysOf.get(null) ?? []) {
    if (unitByKey.get(key)?.type !== "common") fail(`las zonas comunes salen como ${unitByKey.get(key)?.name ?? key}`);
  }
  const repeatOf = new Map<string, number>();
  truth.floors.forEach((floor) => {
    for (const room of floor.rooms) if (room.unit) repeatOf.set(room.unit, Math.min(repeatOf.get(room.unit) ?? Infinity, floor.repeat));
  });
  for (const unit of truth.units) {
    const keys = keysOf.get(unit.key);
    if (!keys || keys.size !== 1) continue;
    const found = unitByKey.get([...keys][0])!;
    if (found.type !== unit.type) fail(`${unit.key}: sale como ${found.type} y es ${unit.type}`);
    if (unit.name !== null && found.name !== unit.name) fail(`${unit.key}: se llama «${found.name}» y es «${unit.name}»`);
    if (found.copies !== (repeatOf.get(unit.key) ?? 1)) fail(`${found.name}: ${found.copies} copias y son ${repeatOf.get(unit.key)}`);
  }
  const realUnits = building.units.filter((unit) => unit.type !== "common");
  if (realUnits.length !== truth.units.length) fail(`salen ${realUnits.length} unidades y son ${truth.units.length}`);

  // ----- Puntos y símbolos -----
  truth.floors.forEach((floor, index) => {
    const found = floorOf.get(index)!;
    const points = found.analysis.points;
    const matched = new Set<number>();
    for (const point of floor.points) {
      const where = floor.rooms[point.room].label || `estancia ${point.room + 1}`;
      const wanted = expectedKind(point.kind);
      if (wanted === null) {
        if (!found.symbols.some((symbol) => symbol.kind === point.kind && distance(symbol.position, point.position) < 0.05)) fail(`${found.name}: falta el símbolo ${point.kind} de «${where}»`);
        const stray = points.find((item) => item.kind !== "ignored" && distance(item.position, point.position) < 0.02);
        if (stray) fail(`${found.name}: el símbolo ${point.kind} de «${where}» se ha contado como ${stray.kind}`);
        continue;
      }
      const candidate = points.find((item) => !matched.has(item.id) && item.kind !== "ignored" && distance(item.position, point.position) < 0.02);
      if (!candidate) {
        fail(`${found.name}: no se ha leído ${point.kind} de «${where}»`);
        continue;
      }
      matched.add(candidate.id);
      if (candidate.kind !== wanted) fail(`${found.name}: ${point.kind} de «${where}» leído como ${candidate.kind}`);
      const roomId = roomIdOf.get(`${index}|${point.room}`);
      if (roomId !== undefined && candidate.roomId !== roomId) fail(`${found.name}: ${point.kind} de «${where}» cae en otra estancia`);
    }
    const extra = points.filter((item) => item.kind !== "ignored" && !matched.has(item.id));
    if (extra.length > 0) fail(`${found.name}: ${extra.length} puntos de más (${extra.slice(0, 3).map((item) => item.kind).join(", ")})`);
  });

  // ----- Circuitos: cada punto en uno solo, sin salirse de su unidad -----
  for (const found of building.floors) {
    const inCircuits = new Map<number, number>();
    for (const circuit of found.analysis.circuits) {
      for (const id of circuit.pointIds) inCircuits.set(id, (inCircuits.get(id) ?? 0) + 1);
      if (circuit.outsideM > OUTSIDE_TOLERANCE_M) fail(`${found.name}, ${circuit.id}: ${circuit.outsideM.toFixed(2)} m fuera de su unidad`);
      if (!Number.isFinite(circuit.conduitM)) fail(`${found.name}, ${circuit.id}: no se ha podido trazar`);
    }
    for (const point of found.analysis.points) {
      if (!(point.kind in CIRCUIT_BY_KIND)) continue;
      const count = inCircuits.get(point.id) ?? 0;
      if (count !== 1) fail(`${found.name}: un punto ${point.kind} está en ${count} circuitos`);
    }
  }
  // Locales de pública concurrencia: el alumbrado en tres líneas por lo menos (ITC-BT-28).
  for (const unit of building.units) {
    if (!unit.publicConcurrence) continue;
    const lights = unit.counts.light ?? 0;
    const lines = building.circuits.filter((circuit) => circuit.unitKey === unit.key && circuit.category === "lighting").length;
    if (lights >= 3 && lines < 3) fail(`${unit.name}: pública concurrencia con ${lines} líneas de alumbrado`);
  }

  // ----- Derivaciones individuales y LGA -----
  const links = building.links;
  const floorByKey = new Map(building.floors.map((floor) => [floor.key, floor]));
  const fed = building.units.filter((unit) => unit.panel !== null);
  const expectedLines = fed.reduce((sum, unit) => sum + (floorByKey.get(unit.panel!.floorKey)?.repeat ?? 1), 0);
  if (links.lines.length !== expectedLines) fail(`${links.lines.length} derivaciones individuales y son ${expectedLines}`);
  for (const line of links.lines) {
    if (line.lengthM === null || !Number.isFinite(line.lengthM) || line.lengthM <= 0) fail(`${line.name}: derivación sin longitud`);
    else if (line.outsideM > 0.5) fail(`${line.name}: ${line.outsideM.toFixed(2)} m de derivación fuera del edificio`);
    if (line.sectionMm2 < 6) fail(`${line.name}: derivación de ${line.sectionMm2} mm²`);
  }
  if (kind === "house") {
    if (links.arrangement !== "single") fail(`unifamiliar con contadores «${links.arrangement}»`);
    if (links.general !== null) fail("unifamiliar con LGA");
  } else {
    if (links.arrangement !== "concentrated") fail(`contadores «${links.arrangement}» y están centralizados`);
    if (!links.general) fail("no sale la LGA");
    else if (!Number.isFinite(links.general.lengthM) || links.general.sectionMm2 < 10) fail("LGA mal medida");
  }

  // ----- Telecomunicaciones -----
  const outletsOf = new Map<string, number>();
  const pauOf = new Set<string>();
  for (const floor of truth.floors) {
    for (const point of floor.points) {
      if (!point.unit) continue;
      if (TELECOM_OUTLETS.has(point.kind)) outletsOf.set(point.unit, (outletsOf.get(point.unit) ?? 0) + 1);
      if (point.kind === "pau") pauOf.add(point.unit);
    }
  }
  for (const unit of truth.units) {
    const keys = keysOf.get(unit.key);
    if (!keys || keys.size !== 1) continue;
    const key = [...keys][0];
    const model = building.telecom.units.find((item) => item.unitKey === key);
    const wanted = outletsOf.get(unit.key) ?? 0;
    if (!model) {
      if (wanted > 0) fail(`${unit.key}: sin modelo de teleco`);
      continue;
    }
    if (model.outlets.length !== wanted) fail(`${model.name}: ${model.outlets.length} tomas de teleco y son ${wanted}`);
    if (pauOf.has(unit.key) && model.pau?.source !== "drawn") fail(`${model.name}: el PAU dibujado no se ha encontrado`);
    for (const outlet of model.outlets) if (outlet.outsideM > OUTSIDE_TOLERANCE_M) fail(`${model.name}: toma con ${outlet.outsideM.toFixed(2)} m fuera`);
  }
  const drawnEnclosures = new Set(truth.floors.flatMap((floor) => floor.points.filter((point) => point.kind === "riti" || point.kind === "rits" || point.kind === "ritu").map((point) => point.kind)));
  for (const enclosure of drawnEnclosures) {
    if (!building.telecom.enclosures.some((item) => item.kind === enclosure)) fail(`no se encuentra el ${enclosure.toUpperCase()}`);
  }

  // ----- Material: la suma de las plantas sueltas es el edificio entero -----
  let cable = 0;
  let conduit = 0;
  for (const floor of building.floors) {
    const totals = selectionTotals(building, [floor.key]);
    cable += totals.cableM;
    conduit += totals.conduitM;
  }
  if (Math.abs(cable - building.totals.cableM) > 0.01 || Math.abs(conduit - building.totals.conduitM) > 0.01) {
    fail(`las plantas sueltas suman ${cable.toFixed(2)} m de cable y el edificio ${building.totals.cableM.toFixed(2)}`);
  }
  return { problems, building };
}
