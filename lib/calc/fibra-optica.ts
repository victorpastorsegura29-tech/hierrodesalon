// T4 · Fibra óptica: atenuación de la red del edificio, enlace con divisores y
// número de fibras (RD 346/2011, Anexo II).
//
//   Atenuación = longitud · α + conexiones · Lc + empalmes · Le + divisores
//   Potencia recibida (dBm) = potencia emitida − atenuación
//   Divisor 1:N ideal = 10 · log N, más el exceso de la ficha

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import { BUILDING_FIBER_ATTENUATION, FIBER_DEMAND, FIBER_TYPICAL, SC_APC_CONNECTION_DB } from "@/lib/normativa/ict-fibra";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { countNumber, LIMIT_TOLERANCE, nonNegativeNumber } from "./comun";
import type { CalcResult, CalcStep, CalcWarning, ComplianceStatus } from "./tipos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

const lossDb = nonNegativeNumber.max(60);
const path = {
  lengthM: nonNegativeNumber.max(100_000),
  attenuationDbPerKm: nonNegativeNumber.max(10),
  connections: countNumber.max(100),
  connectionDb: lossDb,
  splices: countNumber.max(200),
  spliceDb: lossDb,
};
const dbm = z.number().min(-60).max(40);

export const buildingFiberInputSchema = z.object(path);
export type BuildingFiberInput = z.infer<typeof buildingFiberInputSchema>;

export const fiberLinkInputSchema = z
  .object({
    ...path,
    /** Pérdida de cada divisor del camino, en dB (0 si no hay). */
    splittersDb: z.array(lossDb).max(4),
    transmitterDbm: dbm,
    sensitivityDbm: dbm,
    /** Potencia máxima que admite el receptor. */
    overloadDbm: dbm,
    /** Margen que se quiere dejar para averías y envejecimiento, en dB. */
    marginDb: lossDb,
  })
  .refine((input) => input.overloadDbm > input.sensitivityDbm, "La saturación debe ser mayor que la sensibilidad");
export type FiberLinkInput = z.infer<typeof fiberLinkInputSchema>;

export const fiberCountInputSchema = z
  .object({
    dwellings: countNumber.max(2000),
    /** Locales y oficinas con la distribución en planta definida. */
    premises: countNumber.max(2000),
    /** Superficie de los locales sin distribución, en m². */
    undefinedPremisesM2: nonNegativeNumber.max(100_000),
    /** Plantas entre las que se reparte esa superficie: la fracción se cuenta en cada una. */
    undefinedFloors: countNumber.min(1).max(100).default(1),
    commonAreas: z.boolean(),
  })
  .refine((input) => input.dwellings + input.premises + input.undefinedPremisesM2 > 0, "Falta algún usuario");
export type FiberCountInput = z.infer<typeof fiberCountInputSchema>;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export interface FiberPathLoss {
  fiberDb: number;
  connectionsDb: number;
  splicesDb: number;
  splittersDb: number;
  totalDb: number;
}

export interface BuildingFiberResult extends CalcResult {
  loss: FiberPathLoss;
  /** Con todas las conexiones en el máximo que admite el reglamento. */
  worstDb: number;
}

export interface FiberLinkResult extends CalcResult {
  loss: FiberPathLoss;
  receivedDbm: number;
  /** Lo que sobra por encima de la sensibilidad, en dB. */
  slackDb: number;
  /** Atenuación que habría que añadir si llega demasiada potencia, en dB. */
  attenuatorDb: number;
}

export interface FiberCountResult extends CalcResult {
  drops: number;
  /** Fibras que se van a usar, sin reserva. */
  demand: number;
  /** Sin viviendas: se aplica la previsión de los edificios de locales u oficinas. */
  offices: boolean;
  /** Con la reserva del reglamento. */
  fibers: number;
  /** Se puede hacer con cables de acometida de dos fibras directos desde el recinto. */
  directDrops: boolean;
}

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

const dB = (value: number) => `${formatNumber(value, 2)} dB`;

/** Pérdida orientativa de un divisor 1:N: la ideal, 10 · log N, más un exceso por cada nivel de división. */
export function splitterLossDb(outputs: number): number {
  return outputs <= 1 ? 0 : 10 * Math.log10(outputs) + FIBER_TYPICAL.splitterExcessDbPerLevel * Math.log2(outputs);
}

function pathLoss(input: BuildingFiberInput, splitters: number[] = []): FiberPathLoss {
  const fiberDb = (input.lengthM / 1000) * input.attenuationDbPerKm;
  const connectionsDb = input.connections * input.connectionDb;
  const splicesDb = input.splices * input.spliceDb;
  const splittersDb = splitters.reduce((sum, loss) => sum + loss, 0);
  return { fiberDb, connectionsDb, splicesDb, splittersDb, totalDb: fiberDb + connectionsDb + splicesDb + splittersDb };
}

function pathSteps(input: BuildingFiberInput, loss: FiberPathLoss, splitters: number[] = []): CalcStep[] {
  const steps: CalcStep[] = [
    {
      title: "Atenuación de la fibra",
      formula: "Af = longitud · α",
      substitution: `Af = ${formatCompact(input.lengthM / 1000, 3)} km · ${formatCompact(input.attenuationDbPerKm)} dB/km`,
      result: `${formatNumber(loss.fiberDb, 3)} dB`,
    },
    {
      title: "Conexiones y empalmes",
      formula: "Conexiones · Lc + empalmes · Le",
      substitution: `${input.connections} · ${formatCompact(input.connectionDb)} + ${input.splices} · ${formatCompact(input.spliceDb)}`,
      result: dB(loss.connectionsDb + loss.splicesDb),
    },
  ];
  if (splitters.length > 0) {
    steps.push({
      title: splitters.length === 1 ? "Divisor" : "Divisores",
      formula: "Suma de sus pérdidas",
      substitution: splitters.map((value) => formatCompact(value, 2)).join(" + "),
      result: dB(loss.splittersDb),
    });
  }
  return steps;
}

/** Atenuación de la red de fibra del edificio, del recinto a la roseta, comparada con el máximo de la ICT. */
export function calculateBuildingFiber(input: BuildingFiberInput): BuildingFiberResult {
  const loss = pathLoss(input);
  const { maxDb, recommendedDb, reference } = BUILDING_FIBER_ATTENUATION;
  const within = (limit: number) => loss.totalDb <= limit * (1 + LIMIT_TOLERANCE);
  const status: ComplianceStatus = !within(maxDb) ? "no-cumple" : within(recommendedDb) ? "cumple" : "limite";
  const worstDb = loss.fiberDb + loss.splicesDb + input.connections * Math.max(input.connectionDb, SC_APC_CONNECTION_DB.max);

  const warnings: CalcWarning[] = [];
  if (input.connectionDb > SC_APC_CONNECTION_DB.max) {
    warnings.push({
      code: "connection-too-lossy",
      message: `Una conexión SC/APC no puede perder más de ${formatCompact(SC_APC_CONNECTION_DB.max)} dB. Límpiala o rehazla.`,
    });
  }
  if (input.lengthM > 500) {
    warnings.push({ code: "long-building-path", message: "Es mucha distancia para la red de un edificio. Comprueba que has puesto metros." });
  }

  return {
    label: "Atenuación de la red",
    value: loss.totalDb,
    unit: "dB",
    decimals: 2,
    status,
    limit: { value: maxDb, unit: "dB", label: "Máximo en la ICT", reference },
    steps: [
      ...pathSteps(input, loss),
      {
        title: "Atenuación total",
        formula: "Fibra + conexiones + empalmes",
        substitution: `${formatNumber(loss.fiberDb, 3)} + ${formatNumber(loss.connectionsDb + loss.splicesDb, 2)}`,
        result: dB(loss.totalDb),
      },
      {
        title: `Comparación (${reference})`,
        formula: `Como máximo ${formatCompact(maxDb)} dB, y mejor hasta ${formatCompact(recommendedDb)} dB`,
        substitution: `${formatNumber(loss.totalDb, 2)} ${within(maxDb) ? "≤" : ">"} ${formatCompact(maxDb)}`,
        result: within(maxDb) ? "CUMPLE" : "NO CUMPLE",
      },
    ],
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    loss,
    worstDb,
  };
}

/** Potencia que llega al receptor en un enlace con divisores, y margen que queda. */
export function calculateFiberLink(input: FiberLinkInput): FiberLinkResult {
  const loss = pathLoss(input, input.splittersDb);
  const receivedDbm = input.transmitterDbm - loss.totalDb;
  const slackDb = receivedDbm - input.sensitivityDbm;
  const attenuatorDb = Math.max(0, receivedDbm - input.overloadDbm);
  const epsilon = 1e-9;
  const status: ComplianceStatus = slackDb < -epsilon || attenuatorDb > epsilon ? "no-cumple" : slackDb < input.marginDb - epsilon ? "limite" : "cumple";

  return {
    label: "Potencia que llega",
    value: receivedDbm,
    unit: "dBm",
    decimals: 1,
    status,
    steps: [
      ...pathSteps(input, loss, input.splittersDb),
      {
        title: "Potencia recibida",
        formula: "Prx = Ptx − atenuación total",
        substitution: `Prx = ${formatCompact(input.transmitterDbm)} − ${formatNumber(loss.totalDb, 2)}`,
        result: `${formatNumber(receivedDbm, 2)} dBm`,
      },
      {
        title: "Margen sobre la sensibilidad",
        formula: "Margen = Prx − sensibilidad",
        substitution: `Margen = ${formatNumber(receivedDbm, 2)} − (${formatCompact(input.sensitivityDbm)})`,
        result: dB(slackDb),
      },
    ],
    warnings: [],
    normativeVersion: NORMATIVE_VERSION,
    loss,
    receivedDbm,
    slackDb,
    attenuatorDb,
  };
}

/**
 * Fibras que necesita la red de un edificio, con la reserva del reglamento. Sin
 * viviendas se cuenta como edificio de locales u oficinas, que pide el doble de
 * acometidas por local.
 */
export function calculateFiberCount(input: FiberCountInput): FiberCountResult {
  const offices = input.dwellings === 0;
  const premises = offices ? FIBER_DEMAND.officeBuilding : FIBER_DEMAND.premises;
  const { fibersPerDrop, dropsPerDwelling, commonDrops, spareFactor, directDropsMaxPau } = FIBER_DEMAND;
  const areaPerFloorM2 = input.undefinedPremisesM2 / input.undefinedFloors;
  const undefinedUnits = Math.ceil((areaPerFloorM2 / premises.undefinedAreaM2) * (1 - LIMIT_TOLERANCE)) * input.undefinedFloors;
  const undefinedDrops = undefinedUnits * premises.undefinedDrops;
  const common = input.commonAreas ? commonDrops : 0;
  const drops = input.dwellings * dropsPerDwelling + input.premises * premises.drops + undefinedDrops + common;
  const demand = drops * fibersPerDrop;
  const fibers = Math.ceil(demand * spareFactor * (1 - LIMIT_TOLERANCE));
  const pau = input.dwellings + input.premises + undefinedUnits + (input.commonAreas ? 1 : 0);

  return {
    label: "Fibras con reserva",
    value: fibers,
    unit: "fibras",
    decimals: 0,
    status: "informativo",
    steps: [
      {
        title: "Acometidas (RD 346/2011, Anexo II, apdo. 3.1.4)",
        formula: offices
          ? `En un edificio de locales u oficinas: ${premises.drops} por local, ${premises.undefinedDrops} cada ${premises.undefinedAreaM2} m² sin distribución y ${commonDrops} para zonas comunes`
          : `1 por vivienda y por local, 1 cada ${premises.undefinedAreaM2} m² sin distribución y ${commonDrops} para zonas comunes`,
        substitution: `${offices ? "" : `${input.dwellings} + `}${input.premises * premises.drops} + ${undefinedDrops} + ${common}`,
        result: `${drops} acometidas`,
      },
      { title: "Fibras previstas", formula: `Acometidas · ${fibersPerDrop}`, substitution: `${drops} · ${fibersPerDrop}`, result: `${demand} fibras` },
      {
        title: "Con la reserva (Anexo II, apdo. 3.3.4)",
        formula: `Fibras · ${formatCompact(spareFactor)}`,
        substitution: `${demand} · ${formatCompact(spareFactor)} = ${formatCompact(demand * spareFactor)}`,
        result: `${fibers} fibras`,
      },
    ],
    warnings: [],
    normativeVersion: NORMATIVE_VERSION,
    drops,
    demand,
    offices,
    fibers,
    directDrops: pau <= directDropsMaxPau.flats,
  };
}
