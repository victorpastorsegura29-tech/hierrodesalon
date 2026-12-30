// Comprobación completa de un plano generado: lo analiza y compara el
// resultado con la «verdad» que conoce el generador. Devuelve la lista de
// diferencias encontradas (vacía si todo cuadra).

import { analyzePlan, type PlanAnalysis, type PlanCircuit } from "@/lib/planos/analizar";
import { normalizeName, type PointKind } from "@/lib/planos/clasificar";
import { roomAt } from "@/lib/planos/estancias";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan, type GeneratedPlan, type PlanSpec, type SpecKind } from "@/lib/planos/generador";
import { DEFAULT_PLAN_OPTIONS } from "@/lib/planos/parametros";
import { minimumConduitDiameter } from "@/lib/normativa/itc-bt-21";
import { DWELLING_CIRCUITS, STANDARD_SECTIONS_MM2, type DwellingCircuitCode } from "@/lib/normativa/rebt";
import { nearFootprint, referenceDistances } from "./referencia";
import type { Frame } from "./transformar";

/** Circuito que le toca a cada tipo de punto (las bases de 16 A dependen de la estancia). */
const EXPECTED_CIRCUIT: Partial<Record<SpecKind, DwellingCircuitCode>> = {
  light: "C1",
  switch: "C1",
  socket: "C2",
  cooker: "C3",
  washer: "C4",
  heating: "C8",
  airConditioning: "C9",
  dryer: "C10",
};

export interface CheckOptions {
  /** Tolerancia de superficie: la mayor de `areaAbsM2` y `areaRelative` × superficie. */
  areaAbsM2: number;
  areaRelative: number;
  /** Margen del trazado frente a la referencia, en metros por punto. */
  routeSlackM: number;
  /** Paso de las coordenadas del análisis a las de la verdad (planos girados o dentro de un bloque). */
  frame?: Frame;
}

/**
 * La planta se conoce con la precisión de la cuadrícula (celdas de 2 cm): al
 * rodear una esquina exterior, el trazado puede diferir de la referencia en
 * un par de celdas.
 */
export const STRICT: CheckOptions = { areaAbsM2: 0.02, areaRelative: 0.003, routeSlackM: 0.06 };

export interface CheckResult {
  problems: string[];
  analysis: PlanAnalysis;
  generated: GeneratedPlan;
  dxf: string;
  /** Circuitos de un solo punto cuyo trazado coincide con la referencia al milímetro. */
  exactRoutes: number;
  singleRoutes: number;
  worstAreaError: number;
}

const VOLTAGE = 230;
const COPPER_PVC = 48;

/** Genera el plano, lo escribe con nuestro escritor de DXF, lo analiza y lo comprueba. */
export function checkPlan(spec: PlanSpec, options: CheckOptions = STRICT): CheckResult {
  const generated = generatePlan(spec);
  const dxf = writeDxf(generated.drawing);
  return checkAnalysis(spec, generated, analyzePlan(dxf), dxf, options);
}

/** Compara un análisis ya hecho con la verdad del plano. */
export function checkAnalysis(spec: PlanSpec, generated: GeneratedPlan, analysis: PlanAnalysis, dxf = "", options: CheckOptions = STRICT): CheckResult {
  const { truth } = generated;
  const problems: string[] = [];
  const fail = (message: string) => problems.push(message);
  let exactRoutes = 0;
  let singleRoutes = 0;
  let worstAreaError = 0;
  const toTruth = options.frame?.toTruth ?? ((point: { x: number; y: number }) => point);
  const fromTruth = options.frame?.fromTruth ?? ((point: { x: number; y: number }) => point);
  /** Con el plano girado, las coordenadas vuelven con el error de redondeo del giro. */
  const straight = options.frame ? 1e-5 : 1e-9;

  // ----- Unidad -----
  if (analysis.unit !== spec.unit) fail(`unidad: esperaba ${spec.unit} y sale ${analysis.unit}`);

  // ----- Estancias -----
  if (analysis.rooms.length !== truth.rooms.length) {
    fail(`estancias: esperaba ${truth.rooms.length} y salen ${analysis.rooms.length} (${analysis.rooms.map((room) => `${room.name} ${room.areaM2.toFixed(2)}`).join(", ")})`);
  }
  /** Estancia del análisis que corresponde a cada estancia verdadera. */
  const roomMap = truth.rooms.map((room) => roomAt(analysis.floor, fromTruth(room.inside), 0));
  truth.rooms.forEach((room, index) => {
    const id = roomMap[index];
    if (id === 0) {
      fail(`estancia «${room.label}»: no se ha detectado`);
      return;
    }
    const found = analysis.rooms[id - 1];
    const error = Math.abs(found.areaM2 - room.areaM2);
    worstAreaError = Math.max(worstAreaError, error);
    if (error > Math.max(options.areaAbsM2, options.areaRelative * room.areaM2)) {
      fail(`estancia «${room.label}»: superficie ${found.areaM2.toFixed(3)} y son ${room.areaM2.toFixed(3)} m²`);
    }
    if (room.label !== "" && normalizeName(found.name) !== normalizeName(room.label)) {
      fail(`estancia «${room.label}»: se ha llamado «${found.name}»`);
    }
    const expectedType = room.label === "" ? "other" : room.type;
    if (found.type !== expectedType) fail(`estancia «${room.label}»: tipo ${found.type} y es ${expectedType}`);
  });
  if (new Set(roomMap.filter((id) => id > 0)).size !== roomMap.filter((id) => id > 0).length) fail("estancias: dos estancias distintas han salido unidas");

  // ----- Puntos -----
  const countBy = (kinds: string[]) => {
    const counts: Record<string, number> = {};
    for (const kind of kinds) counts[kind] = (counts[kind] ?? 0) + 1;
    return counts;
  };
  const expectedCounts = countBy(truth.points.map((point) => point.kind));
  const foundCounts = countBy(analysis.points.map((point) => point.kind));
  for (const kind of new Set([...Object.keys(expectedCounts), ...Object.keys(foundCounts)])) {
    if ((expectedCounts[kind] ?? 0) !== (foundCounts[kind] ?? 0)) {
      fail(`puntos «${kind}»: esperaba ${expectedCounts[kind] ?? 0} y salen ${foundCounts[kind] ?? 0}`);
    }
  }
  const matched = truth.points.map((point) =>
    analysis.points.find(
      (candidate) =>
        candidate.kind === (point.kind as PointKind) &&
        Math.hypot(toTruth(candidate.position).x - point.position.x, toTruth(candidate.position).y - point.position.y) < 0.002,
    ),
  );
  /** Posición verdadera (exacta) de cada punto del análisis que se ha emparejado. */
  const truePosition = new Map<number, { x: number; y: number }>();
  matched.forEach((found, index) => {
    if (found) truePosition.set(found.id, truth.points[index].position);
  });
  const circuitById = new Map(analysis.circuits.map((circuit) => [circuit.id, circuit]));
  const hasPanel = truth.points.some((point) => point.kind === "panel");
  truth.points.forEach((point, index) => {
    const found = matched[index];
    const where = `${point.kind} en (${point.position.x.toFixed(2)}, ${point.position.y.toFixed(2)})`;
    if (!found) {
      fail(`${where}: no se ha encontrado`);
      return;
    }
    const room = point.room >= 0 ? truth.rooms[point.room] : null;
    if (room && found.roomId !== roomMap[point.room]) fail(`${where}: estancia «${found.roomName}» y es «${room.label}»`);
    const wet = room !== null && room.label !== "" && (room.type === "kitchen" || room.type === "bathroom");
    let expected = EXPECTED_CIRCUIT[point.kind] ?? null;
    if (point.kind === "socket" && wet) expected = "C5";
    // Sin cuadro en el plano no hay de dónde tirar los circuitos.
    if (!hasPanel) expected = null;
    const circuit = found.circuitId ? circuitById.get(found.circuitId) : undefined;
    if ((circuit?.baseCode ?? null) !== expected) fail(`${where}: circuito ${circuit?.baseCode ?? "ninguno"} y es ${expected ?? "ninguno"}`);
  });

  // ----- Circuitos -----
  const panelTruth = truth.points.find((point) => point.kind === "panel");
  const level = DEFAULT_PLAN_OPTIONS.ceilingHeightM;
  const heightOf = (kind: PointKind): number =>
    kind === "light" ? level : (DEFAULT_PLAN_OPTIONS.heightsM as Record<string, number>)[kind === "socket" ? "socket" : kind] ?? 0;
  const byBase = new Map<string, PlanCircuit[]>();
  for (const circuit of analysis.circuits) byBase.set(circuit.baseCode, [...(byBase.get(circuit.baseCode) ?? []), circuit]);
  for (const [base, list] of byBase) {
    const spec = DWELLING_CIRCUITS[base as DwellingCircuitCode];
    const counted = list.reduce((sum, circuit) => sum + circuit.countedPoints, 0);
    const expectedParts = spec.maxPoints === null ? 1 : Math.max(1, Math.ceil(counted / spec.maxPoints));
    if (list.length !== expectedParts) fail(`${base}: ${list.length} circuitos y deberían ser ${expectedParts}`);
  }

  if (panelTruth) {
    const panelRise = Math.abs(level - DEFAULT_PLAN_OPTIONS.heightsM.panel);
    for (const circuit of analysis.circuits) {
      const members = circuit.pointIds.map((id) => analysis.points[id - 1]);
      const tag = `circuito ${circuit.id}`;
      const spec = DWELLING_CIRCUITS[circuit.baseCode];
      if (spec.maxPoints !== null && circuit.countedPoints > spec.maxPoints) fail(`${tag}: ${circuit.countedPoints} puntos y el máximo es ${spec.maxPoints}`);
      if (members.some((member) => member.circuitId !== circuit.id)) fail(`${tag}: sus puntos no apuntan a él`);

      const reference = referenceDistances(
        truth.footprint,
        panelTruth.position,
        members.map((member) => truePosition.get(member.id) ?? toTruth(member.position)),
      );
      let vertical = panelRise;
      let farthest = 0;
      members.forEach((member, index) => {
        const drop = Math.abs(level - heightOf(member.kind));
        vertical += drop;
        const horizontal = (member.lengthM ?? 0) - panelRise - drop;
        if (horizontal < reference[index] - options.routeSlackM) fail(`${tag}: el punto ${member.id} sale a ${horizontal.toFixed(3)} m y no puede haber menos de ${reference[index].toFixed(3)}`);
        if (horizontal > circuit.horizontalM + 1e-6) fail(`${tag}: el punto ${member.id} está más lejos que todo el circuito`);
        farthest = Math.max(farthest, member.lengthM ?? 0);
      });
      const star = reference.reduce((sum, value) => sum + value, 0);
      const longest = Math.max(...reference);
      if (circuit.horizontalM > star + options.routeSlackM * members.length) fail(`${tag}: ${circuit.horizontalM.toFixed(2)} m en planta, más que tirar un tubo a cada punto (${star.toFixed(2)})`);
      if (circuit.horizontalM < longest - options.routeSlackM) fail(`${tag}: ${circuit.horizontalM.toFixed(2)} m en planta, menos que llegar al punto más lejano (${longest.toFixed(2)})`);
      if (members.length === 1) {
        singleRoutes++;
        const difference = Math.abs(circuit.horizontalM - reference[0]);
        if (difference <= 0.001) exactRoutes++;
        if (difference > options.routeSlackM) fail(`${tag}: ${circuit.horizontalM.toFixed(3)} m y la referencia son ${reference[0].toFixed(3)}`);
      }
      if (Math.abs(circuit.verticalM - vertical) > 1e-6) fail(`${tag}: vertical ${circuit.verticalM} y son ${vertical}`);
      if (Math.abs(circuit.farthestM - farthest) > 1e-6) fail(`${tag}: longitud al más alejado ${circuit.farthestM} y son ${farthest}`);
      if (Math.abs(circuit.conduitM - (circuit.horizontalM + circuit.verticalM)) > 1e-6) fail(`${tag}: el tubo no es horizontal + vertical`);
      if (Math.abs(circuit.conduitOrderM - circuit.conduitM * 1.1) > 1e-6) fail(`${tag}: margen de tubo mal aplicado`);
      if (Math.abs(circuit.cableOrderM - circuit.conduitM * 1.1 * 3) > 1e-6) fail(`${tag}: metros de cable mal calculados`);
      if (circuit.outsideM > 1e-6) fail(`${tag}: ${circuit.outsideM.toFixed(2)} m por fuera de la planta`);

      // El trazado: tramos rectos, dentro de la planta, y que suman lo medido.
      let drawn = 0;
      for (const piece of circuit.segments) {
        const segment = { a: toTruth(piece.a), b: toTruth(piece.b) };
        const dx = Math.abs(segment.a.x - segment.b.x);
        const dy = Math.abs(segment.a.y - segment.b.y);
        if (dx > straight && dy > straight) fail(`${tag}: tiene un tramo en diagonal`);
        drawn += dx + dy;
        const steps = Math.max(1, Math.ceil((dx + dy) / 0.05));
        for (let i = 0; i <= steps; i++) {
          const sample = { x: segment.a.x + ((segment.b.x - segment.a.x) * i) / steps, y: segment.a.y + ((segment.b.y - segment.a.y) * i) / steps };
          if (!nearFootprint(truth.footprint, sample, 0.03)) {
            fail(`${tag}: el trazado se sale de la planta en (${sample.x.toFixed(2)}, ${sample.y.toFixed(2)})`);
            break;
          }
        }
      }
      if (Math.abs(drawn - circuit.horizontalM) > (options.frame ? 1e-3 : 1e-6)) fail(`${tag}: los tramos dibujados suman ${drawn.toFixed(3)} y la medición dice ${circuit.horizontalM.toFixed(3)}`);

      // Sección y caída de tensión, repetidas a mano: e (%) = 100 · 2 · L · In / (γ · S · U).
      const dropWith = (section: number) => (100 * 2 * circuit.farthestM * spec.breakerA) / (COPPER_PVC * section * VOLTAGE);
      if (Math.abs(circuit.dropPercent - dropWith(circuit.sectionMm2)) > 1e-9) fail(`${tag}: caída ${circuit.dropPercent} y son ${dropWith(circuit.sectionMm2)}`);
      const needed = STANDARD_SECTIONS_MM2.find((section) => section >= spec.sectionMm2 && dropWith(section) <= 3 * (1 + 1e-9));
      if (needed !== undefined && circuit.sectionMm2 !== needed) fail(`${tag}: sección ${circuit.sectionMm2} y debería ser ${needed}`);
      if (circuit.sectionRaised !== circuit.sectionMm2 > spec.sectionMm2) fail(`${tag}: marca de sección aumentada incoherente`);
      // El tubo es el de la tabla de la ITC-BT-25 y, si la sección ha subido, el que pide la ITC-BT-21
      const conduitMm = Math.max(spec.conduitMm, minimumConduitDiameter("embedded", circuit.sectionMm2, 3) ?? 0);
      if (circuit.breakerA !== spec.breakerA || circuit.conduitMm !== conduitMm) fail(`${tag}: magnetotérmico o tubo distintos de la tabla`);
    }
  } else if (analysis.circuits.length > 0) {
    fail("hay circuitos pero el plano no tenía cuadro");
  }

  // ----- Totales -----
  const cable = analysis.circuits.reduce((sum, circuit) => sum + circuit.cableOrderM, 0);
  if (Math.abs(cable - analysis.totals.cableM) > 1e-6) fail("total de cable distinto de la suma de circuitos");
  const bySection = analysis.totals.cableBySection.reduce((sum, row) => sum + row.meters, 0);
  if (Math.abs(bySection - cable) > 1e-6) fail("el reparto de cable por sección no suma el total");
  const conduit = analysis.totals.conduitByDiameter.reduce((sum, row) => sum + row.meters, 0);
  if (Math.abs(conduit - analysis.totals.conduitM) > 1e-6) fail("el reparto de tubo por diámetro no suma el total");

  // ----- Avisos -----
  const codes = new Set(analysis.warnings.map((warning) => warning.code));
  for (const code of ["no-walls", "no-rooms", "route-outside-floor", "points-without-panel", "missing-blocks", "duplicate-symbols", "plan-very-large", "unit-declared-implausible", "shape-symbols", "several-panels"]) {
    if (codes.has(code)) fail(`aviso inesperado: ${code}`);
  }
  const expectWarning = (code: string, expected: boolean) => {
    if (codes.has(code) !== expected) fail(expected ? `falta el aviso ${code}` : `sobra el aviso ${code}`);
  };
  // El generador no siempre encuentra pared libre para el cuadro: entonces debe avisarse.
  expectWarning("no-panel", !hasPanel && truth.points.some((point) => point.kind !== "telecom"));
  expectWarning("unit-guessed", !spec.declareUnit);
  expectWarning("hidden-layers", spec.extras.hiddenLayer);
  expectWarning("symbols-outside", spec.extras.legend && spec.points.length > 0);
  expectWarning("walls-guessed", spec.naming.layers.wall === "0");
  expectWarning("telecom-not-wired", truth.points.some((point) => point.kind === "telecom"));

  return { problems, analysis, generated, dxf, exactRoutes, singleRoutes, worstAreaError };
}
