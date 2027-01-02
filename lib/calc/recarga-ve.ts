// E10 · Recarga de vehículo eléctrico (REBT, ITC-BT-52 e ITC-BT-10 apdo. 5).
//
// Dos modos:
//   · Vivienda unifamiliar: circuito C13 (esquema 4a). Escalón de la tabla 1
//     (magnetotérmico y potencia instalada), comprobación de la derivación
//     individual con simultaneidad 1, caída de tensión (máx. 5 %), sección
//     mínima, tipo de toma y protecciones.
//   · Garaje de un edificio de viviendas: previsión de cargas (3.680 W por el
//     10 % de las plazas), factor de simultaneidad según el esquema y el SPL,
//     módulos de reserva, circuitos colectivos de la tabla 2 y, en edificios
//     existentes, estaciones que caben en la potencia de la LGA.
//
// Todos los valores normativos salen de /lib/normativa/itc-bt-52.ts y rebt.ts.

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import {
  BUILDING_EV_FORECAST,
  COLLECTIVE_EV_STEPS,
  CONNECTOR_RULES,
  DWELLING_EV_STEPS,
  EV_BREAKER_CURVE,
  EV_MAX_VOLTAGE_DROP_PERCENT,
  EV_MIN_SECTION_MM2,
  EV_RCD,
  EV_SIMULTANEITY,
  HARMONICS_STUDY_ABOVE_STATIONS,
  REFERENCE_STATION_POWER_W,
  RESERVE_MODULES,
  SINGLE_PHASE_C13_MAX_W,
  type EvPowerStep,
  type EvSupply,
} from "@/lib/normativa/itc-bt-52";
import { CONDUCTIVITY, ELECTRIFICATION_MIN_POWER_W, INSULATION_MAX_TEMPERATURE, NOMINAL_VOLTAGE } from "@/lib/normativa/rebt";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { cableCapacity, cableCurrentVerdict, minimumSectionInConduit } from "./intensidad-cable";
import { countNumber, LIMIT_TOLERANCE, nonNegativeNumber, positiveNumber, SQRT3 } from "./comun";
import type { CalcResult, CalcStep, CalcWarning, ComplianceStatus } from "./tipos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

const cableSchema = z.object({
  /** Longitud del circuito desde el cuadro hasta el punto de recarga, en m (solo ida). */
  lengthM: positiveNumber,
  sectionMm2: positiveNumber,
  material: z.enum(["copper", "aluminium"]),
  insulation: z.enum(["PVC", "XLPE"]),
});

export const dwellingEvSchema = z.object({
  mode: z.literal("dwelling"),
  supply: z.enum(["singlePhase", "threePhase"]),
  /** Potencia de cada estación de recarga (cargador), en W. */
  stationPowerW: positiveNumber,
  /** Cómo es cada estación en un circuito trifásico. Sin este dato, `defaultStationSupply`. */
  stationSupply: z.enum(["singlePhase", "threePhase"]).optional(),
  /** Número de estaciones en el circuito. */
  stations: countNumber.min(1).max(50),
  /** Potencia prevista del resto de la vivienda, en W. */
  dwellingPowerW: nonNegativeNumber,
  /** Potencia máxima que admite la derivación individual (o la que se va a contratar), en W. `null` = no se comprueba. */
  supplyLimitW: positiveNumber.nullable(),
  /** Datos del cable para la caída de tensión. `null` = no se comprueba. */
  cable: cableSchema.nullable(),
});

/** Esquema de instalación del garaje (ITC-BT-52, apdo. 3). */
export type BuildingEvScheme = "collective-spl" | "collective" | "individual" | "additional-4a" | "additional-4b";

export const buildingEvSchema = z
  .object({
    mode: z.literal("building"),
    /**
     * Edificio ya construido: la previsión del 10 % de las plazas es solo de
     * obra nueva (ITC-BT-10, apdo. 5). Sin este dato, edificio nuevo.
     */
    existingBuilding: z.boolean().optional(),
    /** Plazas de aparcamiento construidas. */
    spaces: countNumber.min(1).max(10000),
    /** Plazas que no están asociadas a ninguna vivienda (para los módulos de reserva). */
    unassignedSpaces: countNumber,
    scheme: z.enum(["collective-spl", "collective", "individual", "additional-4a", "additional-4b"]),
    /** Potencia que prevé el proyectista para la recarga. `null` = la mínima o, en un edificio existente, la de las estaciones. */
    plannedEvPowerW: positiveNumber.nullable(),
    /** Resto del edificio, P1 + P2 + P3 + P4 (viviendas, servicios generales, locales y garaje), en W. */
    restOfBuildingW: nonNegativeNumber,
    /** Estaciones que se van a instalar ahora (0 = solo preinstalación). Su potencia cuenta en la previsión. */
    stationsToInstall: countNumber.max(10000),
    /** Potencia de cada una de esas estaciones, en W. */
    stationPowerW: positiveNumber,
    /** Cómo es cada estación. Sin este dato, `defaultStationSupply`. */
    stationSupply: z.enum(["singlePhase", "threePhase"]).optional(),
    /** Magnetotérmico de cada circuito colectivo (escalón de la tabla 2), en A. */
    collectiveBreakerA: z.number(),
    /** Potencia máxima que admite la LGA, en W. `null` = no se calcula. */
    lgaLimitW: positiveNumber.nullable(),
  })
  .refine((input) => input.unassignedSpaces <= input.spaces, {
    message: "Las plazas sin vivienda no pueden ser más que las plazas construidas.",
    path: ["unassignedSpaces"],
  })
  .refine((input) => COLLECTIVE_EV_STEPS.some((step) => step.breakerA === input.collectiveBreakerA), {
    message: "El magnetotérmico del circuito colectivo tiene que ser uno de los escalones de la tabla 2.",
    path: ["collectiveBreakerA"],
  })
  .refine((input) => !onlyCapacity(input) || (input.lgaLimitW !== null && input.restOfBuildingW > 0), {
    message: "Indica las estaciones o, para saber cuántas caben, la potencia de la LGA y la del resto del edificio.",
    path: ["stationsToInstall"],
  });

/** Edificio existente sin recarga indicada: solo se puede decir cuántas estaciones caben en la LGA. */
function onlyCapacity(input: { existingBuilding?: boolean; stationsToInstall: number; plannedEvPowerW: number | null }): boolean {
  return input.existingBuilding === true && input.stationsToInstall === 0 && input.plannedEvPowerW === null;
}

export const evChargingInputSchema = z.union([dwellingEvSchema, buildingEvSchema]);

export type DwellingEvInput = z.infer<typeof dwellingEvSchema>;
export type BuildingEvInput = z.infer<typeof buildingEvSchema>;
export type EvChargingInput = DwellingEvInput | BuildingEvInput;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

/** Una comprobación de la lista "Qué pide la norma". */
export interface EvCheck {
  code: string;
  /** Texto corto: "Caída de tensión 2,1 % (máx. 5 %)". */
  label: string;
  /** `true` cumple · `false` no cumple · `null` es un requisito que hay que montar (no se comprueba). */
  ok: boolean | null;
  reference: string;
}

export interface DwellingEvResult extends CalcResult {
  mode: "dwelling";
  /** Escalón de la tabla 1 elegido, o `null` si la potencia supera la tabla. */
  step: EvPowerStep | null;
  /** Potencia instalada del circuito C13, en W. */
  installedPowerW: number;
  /** Magnetotérmico en el origen del circuito, en A (`null` si lo dimensiona el proyectista). */
  breakerA: number | null;
  /** Intensidad del circuito a la potencia instalada, en A. */
  currentA: number;
  /** Potencia en la derivación individual: vivienda + recarga (simultaneidad 1), en W. */
  totalW: number;
  /** Caída de tensión del circuito, en % (`null` si no se dieron los datos del cable). */
  dropPercent: number | null;
  /** Toma o conector que corresponde a cada estación. */
  connector: string;
  checks: EvCheck[];
}

export interface BuildingEvResult extends CalcResult {
  mode: "building";
  /** P5 mínima: 3.680 W por el 10 % de las plazas, en W (0 en un edificio existente). */
  minimumEvPowerW: number;
  /** P5 usada: la mayor entre la mínima, la del proyectista y la que suman las estaciones a instalar, en W. */
  evPowerW: number;
  simultaneity: number;
  /** Recarga que se suma en la LGA (P5 · factor), en W. */
  evLoadW: number;
  /** Potencia total del edificio (resto + recarga), en W. */
  buildingW: number;
  reserveModules: number;
  /** Circuitos colectivos (solo esquemas 1 y 4b, si hay estaciones a instalar). */
  collective: { step: EvPowerStep; stationsPerCircuit: number; circuits: number } | null;
  /** Estaciones que caben en la LGA (solo si se dieron su potencia máxima y la del resto del edificio). */
  maxStationsByLga: number | null;
  checks: EvCheck[];
}

export type EvChargingResult = DwellingEvResult | BuildingEvResult;

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

const watts = (value: number) => `${formatCompact(value, 1)} W`;
const kw = (value: number) => `${formatNumber(value / 1000, 2)} kW`;

const supplyNames: Record<EvSupply, string> = { singlePhase: "monofásico", threePhase: "trifásico" };

function withinLimit(value: number, limit: number): boolean {
  return value <= limit * (1 + LIMIT_TOLERANCE);
}

/**
 * Cómo se supone una estación si no se dice: monofásica hasta lo que admite un
 * C13 monofásico (9.200 W) y trifásica por encima. Es el lado seguro: una
 * monofásica carga toda su potencia en una sola fase.
 */
export function defaultStationSupply(stationPowerW: number): EvSupply {
  return stationPowerW <= SINGLE_PHASE_C13_MAX_W * (1 + LIMIT_TOLERANCE) ? "singlePhase" : "threePhase";
}

/** Intensidad de una estación monofásica, en A. */
const singlePhaseStationA = (stationPowerW: number) => stationPowerW / NOMINAL_VOLTAGE.singlePhase;

/**
 * Máximo de estaciones que admite un escalón (la norma deja que el proyectista
 * justifique otro; criterio de la herramienta, por el lado seguro):
 *  - De 3.680 W, el de la tabla.
 *  - Trifásicas, las que caben enteras en la potencia instalada.
 *  - Monofásicas en un circuito trifásico, repartidas entre las tres fases: las
 *    que caben en cada fase sin pasar del magnetotérmico. Una más pequeña que
 *    la de referencia nunca admite menos que la tabla.
 */
export function stationsPerStep(step: EvPowerStep, stationPowerW: number, stationSupply: EvSupply = defaultStationSupply(stationPowerW)): number {
  if (step.supply === "singlePhase") return stationPowerW <= step.powerW * (1 + LIMIT_TOLERANCE) ? 1 : 0;
  if (Math.abs(stationPowerW - REFERENCE_STATION_POWER_W) < 1e-6) return step.maxStations;
  if (stationSupply === "threePhase") return Math.floor((step.powerW * (1 + LIMIT_TOLERANCE)) / stationPowerW);
  const byPhase = 3 * Math.floor((step.breakerA * (1 + LIMIT_TOLERANCE)) / singlePhaseStationA(stationPowerW));
  return stationPowerW < REFERENCE_STATION_POWER_W ? Math.max(byPhase, step.maxStations) : byPhase;
}

/**
 * Corrientes que hacen caer la tensión en la fase más cargada de un circuito
 * trifásico con estaciones monofásicas repartidas entre las fases (cos φ 1).
 * Si no son múltiplo de 3, por el neutro vuelve la diferencia entre fases: suma
 * entera si sobra una estación y la mitad si sobran dos. Ninguna fase pasa de
 * forma permanente del magnetotérmico.
 */
export function unbalancedCurrents(stationPowerW: number, stations: number, breakerA: number | null): { phaseA: number; neutralA: number } {
  const inPhase = (count: number) => Math.min(count * singlePhaseStationA(stationPowerW), breakerA ?? Number.POSITIVE_INFINITY);
  const most = Math.ceil(stations / 3);
  const phaseA = inPhase(most);
  return { phaseA, neutralA: [0, 1, 0.5][stations % 3] * (phaseA - inPhase(most - 1)) };
}

/** Caída en una fase, en % de 230 V, con la corriente de la fase y la parte que vuelve por el neutro. */
function phaseDropPercent({ phaseA, neutralA }: { phaseA: number; neutralA: number }, lengthM: number, gamma: number, sectionMm2: number): number {
  return (100 * lengthM * (phaseA + neutralA)) / (gamma * sectionMm2 * NOMINAL_VOLTAGE.singlePhase);
}

/** Primer escalón de la tabla 1 que alimenta esas estaciones, o `null` si ninguno basta. */
export function dwellingStep(supply: EvSupply, stationPowerW: number, stations: number, stationSupply?: EvSupply): EvPowerStep | null {
  return (
    DWELLING_EV_STEPS.filter((step) => step.supply === supply).find(
      (step) => stationsPerStep(step, stationPowerW, stationSupply) >= stations,
    ) ?? null
  );
}

/** Toma o conector según la potencia de la estación (ITC-BT-52, apdo. 5.4 y tabla 3). */
export function connectorFor(stationPowerW: number, supply: EvSupply): string {
  if (stationPowerW > CONNECTOR_RULES.type2BaseOrConnectorUpToW) {
    return "Conector tipo 2 (UNE-EN 62196-2), en un SAVE (modo 3)";
  }
  if (stationPowerW > CONNECTOR_RULES.anyTable3UpToW || supply === "threePhase") {
    return "Base o conector tipo 2 (UNE-EN 62196-2), en un SAVE (modo 3)";
  }
  return `Base o conector tipo 2 en un SAVE (modo 3), o base doméstica UNE 20315 con automático de ${CONNECTOR_RULES.domesticSocketBreakerA} A (modos 1 o 2)`;
}

function calculateDwelling(input: DwellingEvInput): DwellingEvResult {
  const { supply, stationPowerW, stations } = input;
  const voltage = NOMINAL_VOLTAGE[supply];
  const requiredW = stationPowerW * stations;
  const stationSupply = supply === "singlePhase" ? "singlePhase" : (input.stationSupply ?? defaultStationSupply(stationPowerW));
  /** Estaciones monofásicas en un circuito trifásico: se reparten entre las fases. */
  const spread = supply === "threePhase" && stationSupply === "singlePhase";
  const isReference = Math.abs(stationPowerW - REFERENCE_STATION_POWER_W) < 1e-6;
  const step = dwellingStep(supply, stationPowerW, stations, stationSupply);
  const installedPowerW = step ? step.powerW : requiredW;
  const phaseStations = Math.ceil(stations / 3);
  const phaseA = phaseStations * singlePhaseStationA(stationPowerW);
  // Por encima de la tabla no hay escalón: con estaciones monofásicas manda la fase más cargada
  const currentA =
    supply === "singlePhase" ? installedPowerW / voltage : !step && spread ? phaseA : installedPowerW / (SQRT3 * voltage);
  const steps: CalcStep[] = [];
  const warnings: CalcWarning[] = [];
  const checks: EvCheck[] = [];

  steps.push({
    title: "Potencia de las estaciones del circuito",
    formula: "P = n · P estación",
    substitution: `P = ${stations} · ${formatCompact(stationPowerW, 1)}`,
    result: watts(requiredW),
  });

  /** Por encima de 3.680 W manda la fase más cargada; hasta ahí, el nº máximo de la tabla. */
  const byPhase = spread && !isReference && stationPowerW > REFERENCE_STATION_POWER_W;
  if (byPhase) {
    steps.push({
      title: "Intensidad en la fase más cargada (estaciones monofásicas repartidas entre las tres fases)",
      formula: "I fase = estaciones en esa fase · P estación / 230",
      substitution: `I fase = ${phaseStations} · ${formatCompact(stationPowerW, 1)} / ${NOMINAL_VOLTAGE.singlePhase}`,
      result: `${formatNumber(phaseA, 1)} A`,
    });
  }

  if (step) {
    steps.push({
      title: `Escalón normalizado del C13 ${supplyNames[supply]} (ITC-BT-52, tabla 1)`,
      formula:
        isReference && supply === "threePhase"
          ? "Primer escalón cuyo nº máximo de estaciones (de 3.680 W) llega"
          : byPhase
            ? "Primer escalón cuyo magnetotérmico aguanta la fase más cargada"
            : spread
              ? "Primer escalón en el que caben, sin bajar del nº máximo de la tabla"
            : "Primer escalón con potencia instalada suficiente",
      substitution: `${step.breakerA} A → ${watts(step.powerW)}, hasta ${stationsPerStep(step, stationPowerW, stationSupply)} ${stationsPerStep(step, stationPowerW, stationSupply) === 1 ? "estación" : "estaciones"}`,
      result: `${step.breakerA} A · ${watts(step.powerW)}`,
    });
  }

  if (step || !spread) {
    steps.push({
      title: "Intensidad del circuito",
      formula: supply === "singlePhase" ? "I = P / U" : "I = P / (√3 · U)",
      substitution:
        supply === "singlePhase"
          ? `I = ${formatCompact(installedPowerW, 1)} / ${voltage}`
          : `I = ${formatCompact(installedPowerW, 1)} / (√3 · ${voltage})`,
      result: `${formatNumber(currentA, 1)} A`,
    });
  }

  // ----- Escalón y límites del C13 -----
  if (supply === "singlePhase") {
    const singleOk = stations === 1;
    checks.push({
      code: "single-phase-one-station",
      label: "Una sola estación en un C13 monofásico",
      ok: singleOk,
      reference: "ITC-BT-52, tabla 1",
    });
    const maxOk = requiredW <= SINGLE_PHASE_C13_MAX_W * (1 + LIMIT_TOLERANCE);
    checks.push({
      code: "single-phase-max",
      label: `Potencia de un C13 monofásico, como máximo ${watts(SINGLE_PHASE_C13_MAX_W)}`,
      ok: maxOk,
      reference: "ITC-BT-52, apdo. 3.1",
    });
    if (!maxOk) {
      warnings.push({
        code: "single-phase-too-much",
        message: `Un C13 monofásico no puede pasar de ${watts(SINGLE_PHASE_C13_MAX_W)}. Para más potencia, el circuito tiene que ser trifásico.`,
      });
    }
  } else if (!step) {
    warnings.push({
      code: "above-table-1",
      message:
        "La potencia supera el escalón más alto de la tabla 1. La norma permite que el proyectista justifique una potencia mayor: el circuito y sus protecciones se dimensionan para esa potencia.",
    });
  }

  // ----- Derivación individual (simultaneidad 1, apdo. 4.3) -----
  const totalW = input.dwellingPowerW + installedPowerW;
  steps.push({
    title: "Potencia en la derivación individual (ITC-BT-52, apdo. 4.3, simultaneidad 1)",
    formula: "P total = P vivienda + P recarga",
    substitution: `P total = ${formatCompact(input.dwellingPowerW, 1)} + ${formatCompact(installedPowerW, 1)}`,
    result: `${watts(totalW)} = ${kw(totalW)}`,
  });
  if (input.supplyLimitW !== null) {
    const ok = withinLimit(totalW, input.supplyLimitW);
    checks.push({
      code: "supply-limit",
      label: `Vivienda + recarga (${kw(totalW)}) dentro de lo que admite la derivación individual (${kw(input.supplyLimitW)})`,
      ok,
      reference: "ITC-BT-52, apdos. 4.3 y 5",
    });
    if (!ok) {
      warnings.push({
        code: "supply-limit-exceeded",
        message:
          "La derivación individual no admite la vivienda y la recarga a la vez. Hay que ampliarla (y la potencia contratada) o bajar la potencia de recarga.",
      });
    }
  }
  if (input.dwellingPowerW > 0 && input.dwellingPowerW < ELECTRIFICATION_MIN_POWER_W.high) {
    warnings.push({
      code: "dwelling-below-high",
      message: `Una vivienda unifamiliar nueva con recarga de vehículo eléctrico es de electrificación elevada (ITC-BT-10, apdo. 5.1): como mínimo ${watts(ELECTRIFICATION_MIN_POWER_W.high)} para la vivienda.`,
    });
  }

  // ----- Cable: sección mínima y caída de tensión -----
  let dropPercent: number | null = null;
  /** No hay tabla para ese cable: no se puede decir que cumple. */
  let ampacityUnknown = false;
  if (input.cable) {
    const { lengthM, sectionMm2, material, insulation } = input.cable;
    const temperature = INSULATION_MAX_TEMPERATURE[insulation];
    const gamma = CONDUCTIVITY[material][temperature];
    const factor = supply === "singlePhase" ? 2 : 1;
    const dropV = (factor * lengthM * installedPowerW) / (gamma * sectionMm2 * voltage);
    dropPercent = (100 * dropV) / voltage;
    steps.push({
      title: `Caída de tensión (γ = ${gamma} m/(Ω·mm²) a ${temperature} °C)`,
      formula: supply === "singlePhase" ? "e = 2 · L · P / (γ · S · U)" : "e = L · P / (γ · S · U)",
      substitution:
        supply === "singlePhase"
          ? `e = 2 · ${formatCompact(lengthM, 1)} · ${formatCompact(installedPowerW, 1)} / (${gamma} · ${formatCompact(sectionMm2)} · ${voltage})`
          : `e = ${formatCompact(lengthM, 1)} · ${formatCompact(installedPowerW, 1)} / (${gamma} · ${formatCompact(sectionMm2)} · ${voltage})`,
      result: `${formatNumber(dropV, 2)} V = ${formatNumber(dropPercent, 2)} %`,
    });
    // Con estaciones monofásicas y las fases sin equilibrar, la fase más cargada puede caer más
    const currents = unbalancedCurrents(stationPowerW, stations, step?.breakerA ?? null);
    const phasePercent = spread && stations % 3 !== 0 ? phaseDropPercent(currents, lengthM, gamma, sectionMm2) : 0;
    if (phasePercent > dropPercent) {
      steps.push({
        title: "Caída en la fase más cargada, con la parte del neutro (fases sin equilibrar)",
        formula: "e = L · (I fase + I neutro) / (γ · S)",
        substitution: `e = ${formatCompact(lengthM, 1)} · (${formatNumber(currents.phaseA, 1)} + ${formatNumber(currents.neutralA, 1)}) / (${gamma} · ${formatCompact(sectionMm2)})`,
        result: `${formatNumber((phasePercent * NOMINAL_VOLTAGE.singlePhase) / 100, 2)} V = ${formatNumber(phasePercent, 2)} %`,
      });
      dropPercent = phasePercent;
    }
    // Con varias, si solo carga una fase, todo vuelve por el neutro y la caída es la de un circuito monofásico
    if (spread && stations > 1 && withinLimit(dropPercent, EV_MAX_VOLTAGE_DROP_PERCENT)) {
      const { phaseA: aloneA } = unbalancedCurrents(stationPowerW, stations, step?.breakerA ?? null);
      const alonePercent = phaseDropPercent({ phaseA: aloneA, neutralA: aloneA }, lengthM, gamma, sectionMm2);
      if (!withinLimit(alonePercent, EV_MAX_VOLTAGE_DROP_PERCENT)) {
        warnings.push({
          code: "single-phase-loaded",
          message: `Con todos los cargadores en marcha la caída es del ${formatNumber(dropPercent, 2)} %, pero si solo cargan los de una fase sube al ${formatNumber(alonePercent, 2)} %. Para cubrir también ese caso, sube de sección.`,
        });
      }
    }
    checks.push({
      code: "voltage-drop",
      label: `Caída de tensión ${formatNumber(dropPercent, 2)} % (máximo ${EV_MAX_VOLTAGE_DROP_PERCENT} %)`,
      ok: withinLimit(dropPercent, EV_MAX_VOLTAGE_DROP_PERCENT),
      reference: "ITC-BT-52, apdo. 5",
    });
    if (material === "aluminium") {
      checks.push({
        code: "aluminium-dwelling",
        label: "Conductor de cobre (en viviendas no se admite aluminio)",
        ok: false,
        reference: "ITC-BT-52, apdo. 5",
      });
    } else {
      checks.push({
        code: "min-section",
        label: `Sección de ${formatCompact(sectionMm2)} mm², como mínimo ${formatCompact(EV_MIN_SECTION_MM2.copper)} mm² de cobre`,
        ok: sectionMm2 >= EV_MIN_SECTION_MM2.copper,
        reference: "ITC-BT-52, apdo. 5",
      });
    }
    // El cable tiene que aguantar el automático, no solo la corriente del cargador (ITC-BT-22)
    const breakerOrCurrentA = step ? step.breakerA : currentA;
    const what = step ? `el automático de ${step.breakerA} A` : `${formatNumber(currentA, 1)} A`;
    const loaded = supply === "singlePhase" ? 2 : 3;
    const capacity = cableCapacity(material, insulation, loaded, sectionMm2);
    const verdict = cableCurrentVerdict(breakerOrCurrentA, capacity);
    const enough = minimumSectionInConduit(breakerOrCurrentA, insulation, loaded);
    const useInstead = enough !== null ? ` En tubo hacen falta ${formatCompact(enough)} mm².` : "";
    const section = `${formatCompact(sectionMm2)} mm²`;
    ampacityUnknown = verdict === "unknown";
    checks.push({
      code: "ampacity",
      label:
        verdict === "ok"
          ? `Cable de ${section} en tubo: admite ${formatCompact(capacity.conduitA!)} A y aguanta ${what}`
          : verdict === "too-small"
            ? `Cable de ${section}: admite ${formatCompact(capacity.maxA!)} A como mucho y no aguanta ${what}.${useInstead}`
            : verdict === "not-in-conduit"
              ? `Cable de ${section}: en tubo admite ${formatCompact(capacity.conduitA!)} A y no aguanta ${what}.${useInstead}`
              : `Cable de ${section}: aquí no se puede comprobar si aguanta ${what}`,
      ok: verdict === "ok" ? true : verdict === "unknown" ? null : false,
      reference: "ITC-BT-19, tabla 1, e ITC-BT-22",
    });
    warnings.push({
      code: "ampacity-method",
      message:
        verdict === "not-in-conduit" || verdict === "unknown"
          ? `Si el cable no va en tubo (enterrado, en bandeja o sobre la pared), puede que admita ${formatNumber(breakerOrCurrentA, 1)} A: compruébalo en la calculadora de sección de cable.`
          : verdict === "too-small"
            ? "Sube la sección: ninguna forma de instalar este cable admite tanta intensidad."
            : "La intensidad del cable se compara con la de un circuito solo, en tubo empotrado en obra o en superficie. Si va en una pared aislante, junto a otros circuitos o con más de 40 °C, admite menos: compruébalo en la calculadora de sección de cable.",
    });
  }

  // ----- Requisitos que hay que montar (no se calculan) -----
  const connector = connectorFor(stationPowerW, supply);
  checks.push(
    {
      code: "connector",
      label: `Toma: ${connector}`,
      ok: null,
      reference: "ITC-BT-52, apdo. 5.4 y tabla 3",
    },
    {
      code: "rcd",
      label: `Diferencial de ${EV_RCD.sensitivityMa} mA clase ${EV_RCD.type} para cada punto de conexión, exclusivo del C13`,
      ok: null,
      reference: "ITC-BT-52, apdo. 6.1, e ITC-BT-25, apdo. 2.3",
    },
    {
      code: "breaker",
      label: `Magnetotérmico omnipolar curva ${EV_BREAKER_CURVE}${step ? ` de ${step.breakerA} A` : ""} en el origen del circuito`,
      ok: null,
      reference: "ITC-BT-52, apdo. 6.3, y tabla 1",
    },
    {
      code: "surge",
      label: "Protección contra sobretensiones temporales y transitorias",
      ok: null,
      reference: "ITC-BT-52, apdo. 6.4",
    },
    {
      code: "dedicated",
      label: "Circuito exclusivo para la recarga, con conductor de protección",
      ok: null,
      reference: "ITC-BT-52, apdos. 5 y 6.1",
    },
  );
  if (stationPowerW <= CONNECTOR_RULES.anyTable3UpToW && supply === "singlePhase") {
    warnings.push({
      code: "domestic-socket",
      message: `Si se pone una base doméstica (UNE 20315), su automático es de ${CONNECTOR_RULES.domesticSocketBreakerA} A; solo puede ser de ${CONNECTOR_RULES.domesticSocketBreakerWithGuaranteeA} A si el fabricante de la base garantiza recargas diarias de 8 horas a 16 A.`,
    });
  }

  const failed = checks.some((check) => check.ok === false);
  const status: ComplianceStatus = failed
    ? "no-cumple"
    : ampacityUnknown
      ? "informativo"
      : checks.some((check) => check.ok === true)
        ? "cumple"
        : "informativo";

  return {
    mode: "dwelling",
    label: "Potencia instalada del circuito C13",
    value: installedPowerW / 1000,
    unit: "kW",
    decimals: 3,
    compactValue: true,
    status,
    // Sin `limit`: el valor principal es una potencia y la barra del panel lo compararía con el 5 %.
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    step,
    installedPowerW,
    breakerA: step ? step.breakerA : null,
    currentA,
    totalW,
    dropPercent,
    connector,
    checks,
  };
}

const schemeSimultaneity: Record<BuildingEvScheme, number> = {
  "collective-spl": EV_SIMULTANEITY.collectiveWithSpl,
  collective: EV_SIMULTANEITY.collectiveWithoutSpl,
  individual: EV_SIMULTANEITY.individual,
  "additional-4a": EV_SIMULTANEITY.additionalCircuit,
  "additional-4b": EV_SIMULTANEITY.additionalCircuit,
};

export const SCHEME_NAMES: Record<BuildingEvScheme, string> = {
  "collective-spl": "Colectivo (1a, 1b, 1c) con SPL",
  collective: "Colectivo (1a, 1b, 1c) sin SPL",
  individual: "Individual (2, 3a, 3b)",
  "additional-4a": "Circuito adicional individual (4a)",
  "additional-4b": "Circuito adicional colectivo (4b)",
};

const schemeReference: Record<BuildingEvScheme, string> = {
  "collective-spl": "ITC-BT-52, apdo. 4.1",
  collective: "ITC-BT-52, apdo. 4.1",
  individual: "ITC-BT-52, apdo. 4.2",
  "additional-4a": "ITC-BT-52, apdo. 4.3",
  "additional-4b": "ITC-BT-52, apdo. 4.3",
};

/** Esquemas con circuitos de recarga colectivos (tabla 2). */
const usesCollectiveCircuits = (scheme: BuildingEvScheme) =>
  scheme === "collective-spl" || scheme === "collective" || scheme === "additional-4b";

function calculateBuilding(input: BuildingEvInput): BuildingEvResult {
  const steps: CalcStep[] = [];
  const warnings: CalcWarning[] = [];
  const checks: EvCheck[] = [];

  // ----- P5: previsión de la recarga (ITC-BT-10, apdo. 5.2, solo en edificios nuevos) -----
  const existing = input.existingBuilding === true;
  const capacityOnly = onlyCapacity(input);
  const minimumEvPowerW = existing ? 0 : BUILDING_EV_FORECAST.powerPerSpaceW * BUILDING_EV_FORECAST.shareOfSpaces * input.spaces;
  if (!existing) {
    steps.push({
      title: "Previsión mínima para la recarga (ITC-BT-10, apdo. 5.2)",
      formula: `P5 = ${formatCompact(BUILDING_EV_FORECAST.powerPerSpaceW)} W · ${formatCompact(BUILDING_EV_FORECAST.shareOfSpaces * 100)} % de las plazas`,
      substitution: `P5 = ${formatCompact(BUILDING_EV_FORECAST.powerPerSpaceW)} · ${formatCompact(BUILDING_EV_FORECAST.shareOfSpaces)} · ${input.spaces}`,
      result: watts(minimumEvPowerW),
    });
  }
  const planned = input.plannedEvPowerW;
  // En obra nueva la previsión es un mínimo: si las estaciones suman más, cuenta su suma, con simultaneidad 1 entre ellas (ITC-BT-52, apdo. 4.1)
  const stationsPowerW = input.stationsToInstall * input.stationPowerW;
  const evPowerW = Math.max(minimumEvPowerW, planned ?? 0, stationsPowerW);
  if (stationsPowerW > 0) {
    steps.push({
      title: "Potencia de las estaciones que se instalan (ITC-BT-52, apdo. 4.1)",
      formula: "P estaciones = n · P estación",
      substitution: `P estaciones = ${input.stationsToInstall} · ${formatCompact(input.stationPowerW, 1)}`,
      result: watts(stationsPowerW),
    });
  }
  if (planned !== null || stationsPowerW > 0) {
    const candidates = [
      ...(existing ? [] : [{ name: "la mínima", powerW: minimumEvPowerW }]),
      ...(planned !== null ? [{ name: "la del proyectista", powerW: planned }] : []),
      ...(stationsPowerW > 0 ? [{ name: "la de las estaciones", powerW: stationsPowerW }] : []),
    ];
    const names = candidates.map((item) => item.name);
    if (candidates.length > 1) {
      steps.push({
        title: "Previsión que se usa",
        formula: `La mayor entre ${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`,
        substitution: `máx(${candidates.map((item) => formatCompact(item.powerW, 1)).join("; ")})`,
        result: watts(evPowerW),
      });
    }
  }
  if (input.stationsToInstall > input.spaces) {
    const spaces = `${formatCompact(input.spaces)} ${input.spaces === 1 ? "plaza" : "plazas"}`;
    warnings.unshift({
      code: "stations-above-spaces",
      message: `Has puesto ${formatCompact(input.stationsToInstall)} estaciones para ${spaces}: son más de una por plaza. Revisa los dos números; el cálculo sigue con lo que has escrito.`,
    });
  }
  // Solo en circuitos colectivos: el control mide el circuito que comparten las estaciones
  if (usesCollectiveCircuits(input.scheme) && stationsPowerW > Math.max(minimumEvPowerW, planned ?? 0)) {
    warnings.push({
      code: "station-control",
      message:
        "Se suma la potencia de todas las estaciones a la vez. Si un sistema de control reparte la intensidad entre ellas, puede ser menos (ITC-BT-52, apdo. 4.1): esta calculadora no lo cuenta y lo justifica el proyectista.",
    });
  }
  if (planned !== null) {
    if (planned >= minimumEvPowerW && planned < stationsPowerW) {
      warnings.push({
        code: "planned-below-stations",
        message: `La potencia indicada es menor que la que suman las estaciones (${watts(stationsPowerW)}). Se toma la de las estaciones.`,
      });
    }
    if (planned < minimumEvPowerW) {
      warnings.push({
        code: "planned-below-minimum",
        message: `La potencia indicada es menor que la mínima (${watts(minimumEvPowerW)}). ${stationsPowerW > minimumEvPowerW ? "Se toma la de las estaciones, que es mayor" : "Se toma la mínima"}.`,
      });
    }
  }

  // ----- Simultaneidad con el resto del edificio -----
  const simultaneity = schemeSimultaneity[input.scheme];
  const evLoadW = evPowerW * simultaneity;
  if (!capacityOnly) {
    steps.push({
      title: `Recarga en la LGA, esquema ${SCHEME_NAMES[input.scheme].toLowerCase()} (${schemeReference[input.scheme]})`,
      formula: "P recarga = P5 · factor de simultaneidad",
      substitution: `P recarga = ${formatCompact(evPowerW, 1)} · ${formatCompact(simultaneity)}`,
      result: watts(evLoadW),
    });
  }
  const buildingW = input.restOfBuildingW + evLoadW;
  if (input.restOfBuildingW > 0 && !capacityOnly) {
    steps.push({
      title: "Potencia total del edificio",
      formula: "P edificio = (P1 + P2 + P3 + P4) + P recarga",
      substitution: `P edificio = ${formatCompact(input.restOfBuildingW, 1)} + ${formatCompact(evLoadW, 1)}`,
      result: `${watts(buildingW)} = ${kw(buildingW)}`,
    });
  }

  // ----- Módulos de reserva (apdo. 3.2.b) -----
  const reserveModules = Math.max(
    RESERVE_MODULES.minimum,
    Math.ceil(input.unassignedSpaces * RESERVE_MODULES.shareOfUnassignedSpaces - LIMIT_TOLERANCE),
  );
  steps.push({
    title: "Módulos de reserva en la centralización (ITC-BT-52, apdo. 3.2.b)",
    formula: `máx(${RESERVE_MODULES.minimum}; ${formatCompact(RESERVE_MODULES.shareOfUnassignedSpaces * 100)} % de las plazas sin vivienda, hacia arriba)`,
    substitution: `máx(${RESERVE_MODULES.minimum}; ${formatCompact(RESERVE_MODULES.shareOfUnassignedSpaces)} · ${input.unassignedSpaces})`,
    result: `${reserveModules} ${reserveModules === 1 ? "módulo" : "módulos"}`,
  });

  // ----- Circuitos colectivos (tabla 2) -----
  let collective: BuildingEvResult["collective"] = null;
  if (usesCollectiveCircuits(input.scheme) && input.stationsToInstall > 0) {
    const step = COLLECTIVE_EV_STEPS.find((item) => item.breakerA === input.collectiveBreakerA)!;
    const stationSupply = input.stationSupply ?? defaultStationSupply(input.stationPowerW);
    const stationsPerCircuit = stationsPerStep(step, input.stationPowerW, stationSupply);
    if (stationsPerCircuit < 1) {
      checks.push({
        code: "station-too-big",
        label: `Una estación de ${kw(input.stationPowerW)} cabe en un circuito de ${step.breakerA} A (${kw(step.powerW)})`,
        ok: false,
        reference: "ITC-BT-52, apdo. 5, tabla 2",
      });
    } else {
      const circuits = Math.ceil(input.stationsToInstall / stationsPerCircuit);
      collective = { step, stationsPerCircuit, circuits };
      steps.push({
        title: `Circuitos colectivos de ${step.breakerA} A · ${watts(step.powerW)} (ITC-BT-52, tabla 2)`,
        formula:
          Math.abs(input.stationPowerW - REFERENCE_STATION_POWER_W) < 1e-6
            ? "Circuitos = n estaciones / máximo de la tabla, hacia arriba"
            : stationSupply === "singlePhase"
              ? "Estaciones por circuito = 3 fases · (In / I estación, hacia abajo); circuitos = n / eso, hacia arriba"
              : "Estaciones por circuito = P circuito / P estación, hacia abajo; circuitos = n / eso, hacia arriba",
        substitution: `${input.stationsToInstall} estaciones / ${stationsPerCircuit} por circuito`,
        result: `${circuits} ${circuits === 1 ? "circuito" : "circuitos"}`,
      });
    }
    checks.push({
      code: "collective-rcd",
      label: "Diferencial de 30 mA clase A por punto de conexión, y selectivo o retardado en el origen de cada circuito colectivo",
      ok: null,
      reference: "ITC-BT-52, apdo. 6.1",
    });
    checks.push({
      code: "collective-iga",
      label: "Un magnetotérmico por circuito colectivo y un IGA aguas arriba en el mismo cuadro",
      ok: null,
      reference: "ITC-BT-52, apdo. 5",
    });
  }
  if (input.stationsToInstall > HARMONICS_STUDY_ABOVE_STATIONS) {
    warnings.push({
      code: "harmonics",
      message: `Con más de ${HARMONICS_STUDY_ABOVE_STATIONS} estaciones, el proyectista estudia si hacen falta filtros de armónicos (ITC-BT-52, apdo. 5).`,
    });
  }
  if (!usesCollectiveCircuits(input.scheme) && input.stationsToInstall > 0) {
    warnings.push({
      code: "no-collective-circuits",
      message: "Con este esquema cada estación lleva su propio circuito individual: no se calculan circuitos colectivos.",
    });
  }

  // ----- Línea general: estaciones que caben (apdos. 4.1 y 5) -----
  let maxStationsByLga: number | null = null;
  // Sin el resto del edificio, la LGA parece más libre de lo que está: no se puede decir que cabe
  const restMissing = input.lgaLimitW !== null && input.restOfBuildingW === 0;
  if (input.lgaLimitW !== null) {
    const ok = withinLimit(buildingW, input.lgaLimitW);
    if (restMissing) {
      warnings.unshift({
        code: "rest-missing",
        message:
          "Falta el resto del edificio (viviendas, servicios generales, locales y garaje). Sin esa potencia no se puede saber si la recarga cabe en la LGA.",
      });
      if (!ok) {
        checks.push({
          code: "lga-limit",
          label: `La recarga sola (${kw(buildingW)}) dentro de lo que admite la LGA (${kw(input.lgaLimitW)})`,
          ok,
          reference: "ITC-BT-52, apdo. 5",
        });
      }
    } else {
      const available = input.lgaLimitW - input.restOfBuildingW;
      maxStationsByLga = available <= 0 ? 0 : Math.floor((available * (1 + LIMIT_TOLERANCE)) / (input.stationPowerW * simultaneity));
      steps.push({
        title: "Estaciones que caben en la LGA (ITC-BT-52, apdos. 4.1 y 5)",
        formula: "n = (P LGA − P resto) / (P estación · factor), hacia abajo",
        substitution: `n = (${formatCompact(input.lgaLimitW, 1)} − ${formatCompact(input.restOfBuildingW, 1)}) / (${formatCompact(input.stationPowerW, 1)} · ${formatCompact(simultaneity)})`,
        result: `${maxStationsByLga} ${maxStationsByLga === 1 ? "estación" : "estaciones"}`,
      });
      // Sin recarga indicada no hay nada que dar por bueno: solo se avisa si el edificio ya no cabe
      if (!capacityOnly || !ok) {
        checks.push({
          code: "lga-limit",
          label: `Edificio ${capacityOnly ? "sin la recarga" : "con la previsión de recarga"} (${kw(buildingW)}) dentro de lo que admite la LGA (${kw(input.lgaLimitW)})`,
          ok,
          reference: "ITC-BT-52, apdo. 5",
        });
      }
      if (input.stationsToInstall > maxStationsByLga) {
        checks.push({
          code: "lga-stations",
          label: `Las ${input.stationsToInstall} estaciones a instalar caben en la LGA (máximo ${maxStationsByLga})`,
          ok: false,
          reference: "ITC-BT-52, apdo. 4.1",
        });
      }
      const withoutMinimumW = input.restOfBuildingW + Math.max(planned ?? 0, stationsPowerW) * simultaneity;
      if (!existing && !ok && withinLimit(withoutMinimumW, input.lgaLimitW)) {
        warnings.unshift({
          code: "minimum-only-new",
          message: `No cabe por la previsión mínima del ${formatCompact(BUILDING_EV_FORECAST.shareOfSpaces * 100)} % de las plazas, que es para edificios nuevos (ITC-BT-10, apdo. 5). Si el tuyo ya está construido, elige «Existente».`,
        });
      }
    }
  }

  checks.push({
    code: "preinstallation",
    label: "Preinstalación: canalizaciones desde la centralización por las vías principales del garaje hasta las plazas previstas",
    ok: null,
    reference: "ITC-BT-52, apdo. 3.2.a",
  });
  if (input.scheme === "collective" || input.scheme === "collective-spl") {
    warnings.push({
      code: "spl-optional",
      message:
        "El SPL es opcional: lo decide el promotor (edificio nuevo) o la junta de propietarios (existente). Con SPL, la recarga cuenta solo un 30 % en la LGA.",
    });
  }

  const failed = checks.some((check) => check.ok === false);
  const passed = !restMissing && checks.some((check) => check.ok === true);
  const status: ComplianceStatus = failed ? "no-cumple" : passed ? "cumple" : "informativo";
  const showTotal = input.restOfBuildingW > 0;

  return {
    mode: "building",
    ...(capacityOnly
      ? { label: "Estaciones que caben en la LGA", value: maxStationsByLga ?? 0, unit: "estaciones", decimals: 0 }
      : {
          label: showTotal ? "Potencia total del edificio con la recarga" : "Previsión de la recarga en la LGA",
          value: (showTotal ? buildingW : evLoadW) / 1000,
          unit: "kW",
          decimals: 2,
        }),
    status,
    ...(restMissing && !failed ? { pending: "la LGA con el resto del edificio" } : {}),
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    minimumEvPowerW,
    evPowerW,
    simultaneity,
    evLoadW,
    buildingW,
    reserveModules,
    collective,
    maxStationsByLga,
    checks,
  };
}

/**
 * Recarga de vehículo eléctrico en una vivienda unifamiliar o en el garaje de
 * un edificio. Los datos deben haber pasado antes por `evChargingInputSchema`.
 */
export function calculateEvCharging(input: DwellingEvInput): DwellingEvResult;
export function calculateEvCharging(input: BuildingEvInput): BuildingEvResult;
export function calculateEvCharging(input: EvChargingInput): EvChargingResult;
export function calculateEvCharging(input: EvChargingInput): EvChargingResult {
  return input.mode === "dwelling" ? calculateDwelling(input) : calculateBuilding(input);
}
