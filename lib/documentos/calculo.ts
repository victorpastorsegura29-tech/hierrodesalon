// Cálculos justificativos del expediente: intensidad de cálculo, intensidad
// admisible, caída de tensión y comprobaciones de cada línea, del cuadro y de
// la puesta a tierra. Es lo que rellena los apartados D y E de la memoria.
//
// Funciones puras: reciben el expediente y devuelven números y comprobaciones.
// Los valores de la norma salen de /lib/normativa, nunca de aquí.
//
// Fórmulas (γ = conductividad a la temperatura máxima del aislamiento):
//   Intensidad:        Ib = P / (U · cos φ)            monofásica
//                      Ib = P / (√3 · U · cos φ)       trifásica
//   Caída de tensión:  e = 2 · L · P / (γ · S · U)     monofásica
//                      e = L · P / (γ · S · U)         trifásica
//   En los circuitos de vivienda la caída se calcula con la intensidad
//   nominal del automático (ITC-BT-25, apdo. 3):  e = 2 · L · In / (γ · S)
//   Protección contra sobrecargas:  Ib ≤ In ≤ Iz
//   Puesta a tierra (esquema TT):   RA · IΔn ≤ U       (ITC-BT-24, apdo. 4.1.2)

import { NEAR_LIMIT_RATIO } from "@/lib/calc/caida-tension";
import { LIMIT_TOLERANCE, reactanceFactor, SQRT3 } from "@/lib/calc/comun";
import type { ComplianceStatus } from "@/lib/calc/tipos";
import { isGeneralLine, stretchAllowsMaterial, stretchAllowsMethod } from "@/lib/calc/tramos";
import { formatCompact, formatNumber } from "@/lib/formato";
import { INDIVIDUAL_LINE, LGA_MIN_SECTION_MM2 } from "@/lib/normativa/edificios";
import type { InstallationMethod } from "@/lib/normativa/intensidades";
import { BT19_INSULATION_MIN_MEGAOHM_LV } from "@/lib/normativa/itc-bt-19";
import { minimumConduitDiameter } from "@/lib/normativa/itc-bt-21";
import { EV_MAX_VOLTAGE_DROP_PERCENT } from "@/lib/normativa/itc-bt-52";
import { MOTOR_CABLE_CURRENT_FACTOR } from "@/lib/normativa/receptores";
import {
  CONDUCTIVITY,
  DWELLING_CIRCUIT_LOAD,
  DWELLING_CIRCUITS,
  DWELLING_MAIN_BREAKER_MIN_A,
  DWELLING_RCD,
  ELECTRIFICATION_MIN_POWER_W,
  INSULATION_MAX_TEMPERATURE,
  MAIN_BREAKER_MIN_BREAKING_CAPACITY_A,
  NOMINAL_VOLTAGE,
  OVERLOAD_PROTECTION,
  SHORT_CIRCUIT_SIMPLIFIED,
  STANDARD_SECTIONS_MM2,
  TOUCH_VOLTAGE_LIMIT_V,
  VOLTAGE_DROP_LIMITS,
  type InstallationStretch,
  type LineType,
} from "@/lib/normativa/rebt";
import { isBuriedMethod, LINE_METHODS, lineTableAmpacity, METHOD_REFERENCES } from "./metodos";
import type { Circuit, CircuitLoad, Dossier, InstallationKind, Line, LineMethod } from "./tipos";

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

/** Parte del formulario a la que lleva una comprobación. */
export type FormSection =
  | "tipo"
  | "titular"
  | "emplazamiento"
  | "instalador"
  | "enlace"
  | "cuadro"
  | "circuitos"
  | "especiales"
  | "verificaciones"
  | "firma";

/** Una comprobación con su resultado, en una frase. */
export interface Check {
  /** Identificador estable, útil en los tests. */
  code: string;
  status: ComplianceStatus;
  /** A qué se refiere: "Derivación individual", "C2 · Tomas de uso general"... */
  subject: string;
  message: string;
  /** Artículo de la norma del que sale. */
  reference: string;
  section: FormSection;
  circuitId?: string;
}

/** Resultado del cálculo de una línea. */
export interface LineResult {
  voltageV: number;
  /** Conductores cargados: 2 en monofásica y 3 en trifásica. */
  loadedConductors: 2 | 3;
  /** Intensidad de cálculo Ib, en A. */
  designCurrentA: number | null;
  /** Intensidad con la que se calcula la caída de tensión, en A. */
  dropCurrentA: number | null;
  /** `true` si la caída se calcula con la intensidad nominal del automático (viviendas). */
  dropWithProtection: boolean;
  /** Intensidad admisible de la tabla 1 de la ITC-BT-19, sin corregir, en A. */
  tableAmpacityA: number | null;
  /** Intensidad admisible Iz que se usa (la de la tabla corregida, o la escrita a mano), en A. */
  ampacityA: number | null;
  ampacitySource: "table" | "manual" | "none";
  /** Conductividad usada, en m/(Ω·mm²). */
  conductivity: number;
  temperatureC: number;
  dropV: number | null;
  dropPercent: number | null;
  limitPercent: number;
  limitReference: string;
  /** Menor sección normalizada que cumpliría la caída de tensión, si la actual no cumple. */
  suggestedSectionMm2: number | null;
  status: ComplianceStatus;
  checks: Check[];
}

export interface CircuitResult {
  circuit: Circuit;
  line: LineResult;
  /** Caída acumulada desde el origen: derivación individual más circuito, en %. */
  totalDropPercent: number | null;
}

export interface DossierResult {
  voltageV: number;
  /**
   * Potencia prevista o instalada, en W: la máxima que la instalación puede
   * suministrar a los receptores (definición de la ITC-BT-01). Es la potencia
   * prevista del expediente y, si no se ha escrito, la suma de los receptores.
   */
  installedPowerW: number;
  /** Suma de la potencia de los circuitos (apartado D de la memoria), en W. */
  receiversPowerW: number;
  /** Potencia que deja pasar el interruptor general, en W. */
  maxAdmissiblePowerW: number | null;
  /** Potencia con la que se calcula la derivación individual, en W. */
  diPowerW: number | null;
  lga: LineResult | null;
  di: LineResult;
  circuits: CircuitResult[];
  /** Circuito con la mayor caída de tensión de alumbrado y de fuerza (apartado E.2 de la memoria). */
  worstLightingId: string | null;
  worstPowerId: string | null;
  earth: {
    /** Tensión de contacto límite, en V. */
    limitV: number;
    /** Mayor sensibilidad (IΔn) de los diferenciales, en mA. */
    worstSensitivityMa: number | null;
    /** Resistencia de tierra máxima para que se cumpla RA · IΔn ≤ U, en Ω. */
    maxResistanceOhm: number | null;
    /** La misma para la tierra medida: si viene de un acta de pruebas, no pasa de la que admitía el acta. */
    maxMeasuredOhm: number | null;
  };
  /**
   * Intensidades de cortocircuito máximas por el método simplificado de la
   * Guía-BT, Anexo 3, en A. null si falta la longitud o la sección de algún tramo.
   */
  shortCircuit: {
    /** En el cuadro general (donde están el interruptor general, los PIA y los diferenciales). */
    boardA: number | null;
    /** Al principio de la derivación individual: solo si hay LGA (en la CGP la da la distribuidora). */
    diOriginA: number | null;
  };
  /** Todas las comprobaciones, en el orden del formulario. */
  checks: Check[];
  status: ComplianceStatus;
}

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------

const STATUS_ORDER: Record<ComplianceStatus, number> = { informativo: 0, cumple: 1, limite: 2, "no-cumple": 3 };

/** El peor estado de una lista (el que manda en el semáforo). Sin nada que comparar: informativo. */
export function worstStatus(statuses: ReadonlyArray<ComplianceStatus>): ComplianceStatus {
  let worst: ComplianceStatus = "informativo";
  for (const status of statuses) if (STATUS_ORDER[status] > STATUS_ORDER[worst]) worst = status;
  return worst;
}

export function isDwelling(kind: InstallationKind): boolean {
  return kind === "dwelling" || kind === "detachedDwelling";
}

/** Protector contra sobretensiones del cuadro, o vacío si no hay (también si se ha escrito «No», «No se instala» o «-»). */
export function surgeProtector(dossier: Pick<Dossier, "board">): string {
  const surge = dossier.board.surge.trim();
  return /^(no\b|sin\b|ningun|n\/a$|[^\p{L}\d]*$)/iu.test(surge) ? "" : surge;
}

const EV_NAME = /\b(recarga|cargador|carga)\b.*(veh[ií]culo|\bcoches?\b|\bVE\b)|\bpuntos? de recarga\b|\bwallbox\b/iu;
const MOTOR_NAME = /\bmotor(es)?\b|\bbombas?\b(?! de calor)|\bcompresor|\bascensor|\bmontacargas|\bgrupo de presi[oó]n/iu;

/**
 * Qué alimenta el circuito, si cambia lo que pide la norma. Mientras nadie lo
 * diga, el nombre («Recarga del vehículo eléctrico») o el código C13 de una
 * vivienda (ITC-BT-52) bastan para saber que es de recarga. Los de la tabla 1
 * de la ITC-BT-25 tienen sus propias reglas, salvo que se diga que es un motor:
 * el 125 % del cable (ITC-BT-47) también cuenta en una vivienda.
 */
export function circuitLoad(circuit: Pick<Circuit, "load" | "code" | "name" | "dwellingCode">, dwelling: boolean): CircuitLoad {
  if (dwelling && circuit.dwellingCode !== null) return circuit.load === "motor" ? "motor" : "other";
  return circuit.load ?? (EV_NAME.test(circuit.name) || (dwelling && /^C13\b/iu.test(circuit.code.trim())) ? "ev" : "other");
}

/** `true` si la instalación lleva recarga de vehículos eléctricos: marcada en su apartado o como circuito del cuadro. */
export function hasEvCharging(dossier: Dossier): boolean {
  const dwelling = isDwelling(dossier.kind);
  return (
    dossier.ev.present ||
    dossier.otherInstallations.some((other) => other.type === "evCharging") ||
    dossier.circuits.some((circuit) => circuitLoad(circuit, dwelling) === "ev")
  );
}

/** Intensidad que corresponde a una potencia, en A. */
export function currentFromPower(powerW: number, lineType: LineType, powerFactor: number): number {
  const k = lineType === "singlePhase" ? 1 : SQRT3;
  return powerW / (k * NOMINAL_VOLTAGE[lineType] * powerFactor);
}

/** Potencia que corresponde a una intensidad con cos φ = 1, en W. */
export function powerFromCurrent(currentA: number, lineType: LineType): number {
  const k = lineType === "singlePhase" ? 1 : SQRT3;
  return k * NOMINAL_VOLTAGE[lineType] * currentA;
}

/**
 * Potencia prevista de un circuito de vivienda según sus puntos de
 * utilización: P = n · Pa · Fs · Fu (ITC-BT-25, apdo. 3, tabla 1). Devuelve
 * `null` para los circuitos que no tienen potencia por toma (C8, C9 y C11).
 */
export function dwellingCircuitPower(code: keyof typeof DWELLING_CIRCUIT_LOAD, points: number): number | null {
  const load = DWELLING_CIRCUIT_LOAD[code];
  if (!("powerPerOutletW" in load)) return null;
  return points * load.powerPerOutletW * load.simultaneity * load.utilisation;
}

function within(value: number, limit: number): boolean {
  return value <= limit * (1 + LIMIT_TOLERANCE);
}

function amps(value: number): string {
  return `${formatCompact(value, 1)} A`;
}

function percent(value: number): string {
  return `${formatNumber(value, 2)} %`;
}

interface LineOptions {
  subject: string;
  section: FormSection;
  circuitId?: string;
  stretch: InstallationStretch;
  /** Calcular la caída con la intensidad nominal del automático (circuitos de vivienda). */
  dropWithProtection: boolean;
  /** Dispositivo que limita la intensidad de la línea, con su nombre para los mensajes. */
  protection: {
    ratedA: number | null;
    name: string;
    /** Fusible gG: funde con 1,60 · In, no con 1,45 · In como un automático, y pide más margen (GUÍA-BT-22). */
    fuse?: boolean;
  };
  /**
   * Circuito de vivienda de la tabla 1 de la ITC-BT-25: el calibre del
   * automático lo fija la tabla, así que una intensidad prevista mayor no es
   * un incumplimiento (pasa en C4 con 3 tomas y en C5 con 6), solo se avisa.
   */
  tableBreaker?: boolean;
  /** Límite de caída propio de la línea, si no es el de su tramo (recarga de vehículos eléctricos). */
  limit?: { percent: number; reference: string };
  /** El circuito alimenta un solo motor, o su nombre lo hace pensar: el cable va para el 125 % de la intensidad. */
  motor?: "yes" | "maybe";
}

/** Caída de tensión en voltios a partir de la intensidad y de su cos φ. */
function dropVolts(lineType: LineType, lengthM: number, currentA: number, powerFactor: number, conductivity: number, sectionMm2: number): number {
  const factor = lineType === "singlePhase" ? 2 : SQRT3;
  // Por encima de 120 mm² cuenta también la reactancia (Guía Técnica del REBT, Anexo 2)
  return (reactanceFactor(sectionMm2, powerFactor) * factor * lengthM * currentA * powerFactor) / (conductivity * sectionMm2);
}

/** Calcula una línea y sus comprobaciones de sobrecarga y de caída de tensión. */
export function calculateLine(line: Line, options: LineOptions): LineResult {
  const { subject, section, circuitId, protection } = options;
  const voltageV = NOMINAL_VOLTAGE[line.lineType];
  const loadedConductors = line.lineType === "singlePhase" ? 2 : 3;
  const temperatureC = INSULATION_MAX_TEMPERATURE[line.insulation];
  const conductivity = CONDUCTIVITY[line.material][temperatureC];
  const limit = options.limit ?? VOLTAGE_DROP_LIMITS[options.stretch];
  const checks: Check[] = [];
  const add = (code: string, status: ComplianceStatus, message: string, reference: string) =>
    checks.push({ code, status, subject, message, reference, section, circuitId });

  const powerFactor = line.powerFactor > 0 && line.powerFactor <= 1 ? line.powerFactor : 1;
  const designCurrentA = line.powerW !== null && line.powerW > 0 ? currentFromPower(line.powerW, line.lineType, powerFactor) : null;

  // ----- Intensidad admisible -----
  let tableAmpacityA: number | null = null;
  let ampacityA: number | null = null;
  let ampacitySource: LineResult["ampacitySource"] = "none";
  const table = line.sectionMm2 !== null ? lineTableAmpacity(line, loadedConductors, line.sectionMm2) : null;
  if (table) tableAmpacityA = table.ampacityA;
  const tableReference = isBuriedMethod(line.method) ? METHOD_REFERENCES[line.method] : METHOD_REFERENCES.air;
  const overloadWithTable = `ITC-BT-22 ${tableReference.startsWith("ITC") ? "e" : "y"} ${tableReference}`;
  if (line.manualAmpacityA !== null && line.manualAmpacityA > 0) {
    ampacityA = line.manualAmpacityA;
    ampacitySource = "manual";
  } else if (tableAmpacityA !== null) {
    const factor = line.correctionFactor > 0 ? line.correctionFactor : 1;
    ampacityA = tableAmpacityA * factor;
    ampacitySource = "table";
  }

  // ----- Sobrecargas: Ib ≤ In ≤ Iz -----
  const ratedA = protection.ratedA;
  if (designCurrentA !== null && ratedA !== null) {
    if (within(designCurrentA, ratedA)) {
      add("overload-load", "cumple", `Intensidad de cálculo ${amps(designCurrentA)} ≤ ${protection.name} de ${amps(ratedA)}.`, "ITC-BT-22");
    } else if (options.tableBreaker) {
      add(
        "overload-load",
        "informativo",
        `La intensidad prevista con la fórmula de la ITC-BT-25 (${amps(designCurrentA)}) supera el automático de ${amps(ratedA)}, que es el calibre que fija la tabla 1 para este circuito: se mantiene el de la tabla.`,
        "ITC-BT-25, apdo. 3 y tabla 1",
      );
    } else {
      add(
        "overload-load",
        "no-cumple",
        `La intensidad de cálculo (${amps(designCurrentA)}) supera la del ${protection.name} (${amps(ratedA)}): saltaría con la carga prevista.`,
        "ITC-BT-22",
      );
    }
  }
  const { tripLimitFactor, ggFuseTripFactor, reference: overloadReference } = OVERLOAD_PROTECTION;
  if (ratedA !== null && ampacityA !== null) {
    if (protection.fuse && within(ratedA, ampacityA) && !within(ggFuseTripFactor * ratedA, tripLimitFactor * ampacityA)) {
      add(
        "overload-cable",
        "no-cumple",
        `El ${protection.name} de ${amps(ratedA)} cabe por debajo de la intensidad admisible del cable (${amps(ampacityA)}), pero tarda en fundir: hace falta que 1,60 · In no pase de 1,45 · Iz, y con este cable el fusible puede ser de ${amps(Math.floor((tripLimitFactor * ampacityA) / ggFuseTripFactor))} como mucho.`,
        `ITC-BT-22 y ${overloadReference}`,
      );
    } else if (within(ratedA, ampacityA)) {
      add("overload-cable", "cumple", `${capitalise(protection.name)} de ${amps(ratedA)} ≤ intensidad admisible del cable ${amps(ampacityA)}.`, overloadWithTable);
    } else {
      add(
        "overload-cable",
        "no-cumple",
        `El ${protection.name} de ${amps(ratedA)} es mayor que la intensidad admisible del cable (${amps(ampacityA)}): el cable no queda protegido.`,
        overloadWithTable,
      );
    }
  } else if (line.sectionMm2 !== null && ampacityA === null) {
    add(
      "ampacity-missing",
      "limite",
      line.material === "aluminium" && !isBuriedMethod(line.method)
        ? "La tabla 1 de la ITC-BT-19 solo da valores para cobre: escribe a mano la intensidad admisible del cable."
        : line.method === "D1" && line.insulation === "PVC"
          ? "Para cables enterrados bajo tubo, la guía del Ministerio solo da intensidades con aislamiento XLPE: cambia el aislamiento o escribe a mano la intensidad admisible."
          : `La tabla no tiene valor para ${formatCompact(line.sectionMm2)} mm² con esta forma de instalación (${LINE_METHODS[line.method].short.toLowerCase()}): escribe a mano la intensidad admisible.`,
      tableReference,
    );
  }

  // ----- Un solo motor: el cable, para el 125 % de su intensidad (no cambia ni el automático ni la caída) -----
  if (options.motor && designCurrentA !== null && ampacityA !== null) {
    const cableCurrentA = MOTOR_CABLE_CURRENT_FACTOR * designCurrentA;
    const enough = within(cableCurrentA, ampacityA);
    const reference = "ITC-BT-47, apdo. 3.1";
    if (options.motor === "yes") {
      const enoughSection = STANDARD_SECTIONS_MM2.find((section) => {
        const value = lineTableAmpacity(line, loadedConductors, section);
        return value !== null && within(cableCurrentA, value.ampacityA * (line.correctionFactor > 0 ? line.correctionFactor : 1));
      });
      add(
        "motor-cable",
        enough ? "cumple" : "no-cumple",
        enough
          ? `El cable aguanta el 125 % de la intensidad del motor: ${amps(cableCurrentA)} ≤ ${amps(ampacityA)}.`
          : `El cable de un motor tiene que aguantar el 125 % de su intensidad, ${amps(cableCurrentA)}, y este aguanta ${amps(ampacityA)}.${ampacitySource === "table" && enoughSection !== undefined ? ` Con ${formatCompact(enoughSection)} mm² cumpliría.` : ""}`,
        reference,
      );
    } else if (!enough && within(designCurrentA, ampacityA)) {
      add(
        "motor-cable",
        "limite",
        `Por el nombre, parece que alimenta un motor. Si es uno solo, el cable tiene que aguantar el 125 % de su intensidad, ${amps(cableCurrentA)}, y este aguanta ${amps(ampacityA)}. Dilo en «Qué alimenta».`,
        reference,
      );
    }
  }

  // ----- Caída de tensión -----
  let dropCurrentA: number | null = null;
  let dropPowerFactor = powerFactor;
  const dropWithProtection = options.dropWithProtection && ratedA !== null;
  if (dropWithProtection) {
    dropCurrentA = ratedA;
    dropPowerFactor = 1;
  } else {
    dropCurrentA = designCurrentA;
  }

  let dropV: number | null = null;
  let dropPercent: number | null = null;
  let suggestedSectionMm2: number | null = null;
  if (dropCurrentA !== null && line.lengthM !== null && line.lengthM > 0 && line.sectionMm2 !== null && line.sectionMm2 > 0) {
    dropV = dropVolts(line.lineType, line.lengthM, dropCurrentA, dropPowerFactor, conductivity, line.sectionMm2);
    dropPercent = (100 * dropV) / voltageV;
    if (!within(dropPercent, limit.percent)) {
      for (const candidate of STANDARD_SECTIONS_MM2) {
        if (candidate <= line.sectionMm2) continue;
        const candidatePercent = (100 * dropVolts(line.lineType, line.lengthM, dropCurrentA, dropPowerFactor, conductivity, candidate)) / voltageV;
        if (within(candidatePercent, limit.percent)) {
          suggestedSectionMm2 = candidate;
          break;
        }
      }
    }
  }

  const result: LineResult = {
    voltageV,
    loadedConductors,
    designCurrentA,
    dropCurrentA,
    dropWithProtection,
    tableAmpacityA,
    ampacityA,
    ampacitySource,
    conductivity,
    temperatureC,
    dropV,
    dropPercent,
    limitPercent: limit.percent,
    limitReference: limit.reference,
    suggestedSectionMm2,
    status: "informativo",
    checks,
  };
  return result;
}

/** Desde el origen del circuito hasta el punto de recarga (ITC-BT-52, apdo. 5): manda sobre el 3 % de los demás circuitos de una vivienda. */
const EV_DROP_LIMIT = { percent: EV_MAX_VOLTAGE_DROP_PERCENT, reference: "ITC-BT-52" };

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Añade la comprobación de caída de tensión de una línea y cierra su estado. */
function closeLine(result: LineResult, options: { subject: string; section: FormSection; circuitId?: string; compensation?: { upstreamPercent: number | null; upstreamLimit: number } }): void {
  const { subject, section, circuitId, compensation } = options;
  const reference = result.limitReference === "ITC-BT-19" ? "ITC-BT-19, apdo. 2.2.2" : `${result.limitReference}, apdo. ${result.limitReference === EV_DROP_LIMIT.reference ? 5 : 3}`;
  if (result.dropPercent !== null) {
    const text = percent(result.dropPercent);
    const limitText = `${formatCompact(result.limitPercent)} %`;
    let status: ComplianceStatus;
    let message: string;
    if (within(result.dropPercent, result.limitPercent)) {
      status = result.dropPercent >= result.limitPercent * NEAR_LIMIT_RATIO ? "limite" : "cumple";
      message = `Caída de tensión ${text} ≤ ${limitText}${status === "limite" ? ", casi sin margen" : ""}.`;
    } else {
      const total = compensation && compensation.upstreamPercent !== null ? compensation.upstreamPercent + result.dropPercent : null;
      const totalLimit = compensation ? compensation.upstreamLimit + result.limitPercent : null;
      if (total !== null && totalLimit !== null && within(total, totalLimit)) {
        // ITC-BT-19, apdo. 2.2.2: la caída puede compensarse entre la instalación interior y la derivación individual
        status = "limite";
        message = `Caída de tensión ${text}, mayor que el ${limitText}, pero se compensa con la derivación individual: ${percent(total)} en total ≤ ${formatCompact(totalLimit)} %.`;
      } else {
        status = "no-cumple";
        message =
          `Caída de tensión ${text}, mayor que el ${limitText} admitido.` +
          (result.suggestedSectionMm2 !== null ? ` Con ${formatCompact(result.suggestedSectionMm2)} mm² cumpliría.` : "");
      }
    }
    result.checks.push({ code: "voltage-drop", status, subject, message, reference, section, circuitId });
  }
  result.status = worstStatus(result.checks.map((check) => check.status));
}

function circuitLabel(circuit: Circuit): string {
  const code = circuit.code.trim();
  const name = circuit.name.trim();
  if (code && name) return `${code} · ${name}`;
  return code || name || "Circuito sin nombre";
}

/** Límite de caída de la derivación individual y de la LGA según dónde van los contadores. */
function linkStretches(dossier: Dossier): { di: InstallationStretch; lga: InstallationStretch } {
  const { placement, centralisations } = dossier.link.meters;
  if (placement === "individual" || placement === "cpm" || placement === "other") return { di: "diSingleUser", lga: "lgaConcentrated" };
  if (centralisations !== null && centralisations > 1) return { di: "diMultiple", lga: "lgaPartial" };
  return { di: "diConcentrated", lga: "lgaConcentrated" };
}

// ---------------------------------------------------------------------------
// Cálculo del expediente
// ---------------------------------------------------------------------------

/**
 * Resistencia de un tramo a 20 °C contando ida y vuelta (ρ · 2L / S), en Ω,
 * como en el ejemplo de la Guía-BT, Anexo 3. null si falta la longitud o la sección.
 */
export function loopResistance20Ohm(line: Pick<Line, "lengthM" | "sectionMm2" | "material">): number | null {
  if (line.lengthM === null || line.sectionMm2 === null || line.lengthM < 0 || line.sectionMm2 <= 0) return null;
  return (SHORT_CIRCUIT_SIMPLIFIED.resistivity20[line.material] * 2 * line.lengthM) / line.sectionMm2;
}

/** Icc máxima = 0,8 · U / R (Guía-BT, Anexo 3), en A. null si R no se conoce o es cero. */
export function simplifiedShortCircuitA(resistanceOhm: number | null): number | null {
  if (resistanceOhm === null || !(resistanceOhm > 0)) return null;
  return (SHORT_CIRCUIT_SIMPLIFIED.voltageFactor * SHORT_CIRCUIT_SIMPLIFIED.phaseNeutralV) / resistanceOhm;
}

/** Kiloamperios con dos decimales para los textos. */
function kiloamps(currentA: number): string {
  return `${formatNumber(currentA / 1000, 2)} kA`;
}

/** Aviso si la LGA o la derivación individual van con un montaje que su instrucción no recoge. */
function linkMethodChecks(line: { method: LineMethod }, stretch: InstallationStretch): Check[] {
  const letters: Partial<Record<LineMethod, InstallationMethod>> = { A: "A1", B: "B1" };
  if (stretchAllowsMethod(stretch, letters[line.method] ?? (line.method as InstallationMethod))) return [];
  const general = isGeneralLine(stretch);
  return [
    {
      code: general ? "lga-method" : "di-method",
      status: "limite",
      subject: general ? "Línea general de alimentación" : "Derivación individual",
      message: `Revisa la forma de instalación: el reglamento pide esta línea en tubo, en canal o en conducto de obra, y en tubo si va enterrada${general ? ", con cables unipolares" : ""}.`,
      reference: `${general ? "ITC-BT-14, apdos. 1 y 3" : "ITC-BT-15, apdo. 1"}`,
      section: "enlace",
    },
  ];
}

/** Calcula todas las líneas del expediente y reúne sus comprobaciones. */
export function calculateDossier(dossier: Dossier): DossierResult {
  const dwelling = isDwelling(dossier.kind);
  const supplyType = dossier.supply.lineType;
  const voltageV = NOMINAL_VOLTAGE[supplyType];
  const { board, link } = dossier;
  const stretches = linkStretches(dossier);
  const checks: Check[] = [];

  // ----- Potencias -----
  const receiversPowerW = dossier.circuits.reduce((sum, circuit) => sum + (circuit.powerW ?? 0), 0);
  const plannedPowerW = dossier.supply.plannedPowerW !== null && dossier.supply.plannedPowerW > 0 ? dossier.supply.plannedPowerW : null;
  const installedPowerW = plannedPowerW ?? receiversPowerW;
  const maxAdmissiblePowerW = board.mainBreakerA !== null ? powerFromCurrent(board.mainBreakerA, supplyType) : null;
  const diPowerW = plannedPowerW ?? maxAdmissiblePowerW;
  if (dwelling && dossier.work === "new") {
    const minimum = ELECTRIFICATION_MIN_POWER_W[dossier.supply.grade];
    checks.push({
      code: "planned-min-power",
      status: plannedPowerW === null ? "limite" : plannedPowerW < minimum ? "no-cumple" : "cumple",
      subject: "Potencia prevista",
      message: plannedPowerW === null
        ? `Indica la potencia prevista. El mínimo para este grado de electrificación es ${formatCompact(minimum)} W.`
        : `Potencia prevista de ${formatCompact(plannedPowerW)} W. El mínimo para este grado de electrificación es ${formatCompact(minimum)} W.`,
      reference: "ITC-BT-10, apdo. 2.2 e ITC-BT-15, apdo. 3",
      section: "tipo",
    });
  }

  // ----- Línea general de alimentación -----
  let lga: LineResult | null = null;
  if (link.lga.present) {
    lga = calculateLine(link.lga, {
      subject: "Línea general de alimentación",
      section: "enlace",
      stretch: stretches.lga,
      dropWithProtection: false,
      protection: { ratedA: link.cgp.fuseA, name: "fusible de la CGP", fuse: true },
    });
    const minimum = LGA_MIN_SECTION_MM2[link.lga.material];
    const material = link.lga.material === "copper" ? "cobre" : "aluminio";
    const section = link.lga.sectionMm2;
    lga.checks.push({
      code: "lga-min-section",
      status: section === null ? "limite" : section < minimum ? "no-cumple" : "cumple",
      subject: "Línea general de alimentación",
      message: section === null
        ? `Indica la sección de fase de la LGA. El mínimo en ${material} es ${minimum} mm².`
        : `Sección de fase de ${formatCompact(section)} mm². El mínimo en ${material} es ${minimum} mm².`,
      reference: "ITC-BT-14, apdo. 3",
      section: "enlace",
    });
    lga.checks.push(...linkMethodChecks(link.lga, stretches.lga));
    if (lga.suggestedSectionMm2 !== null) lga.suggestedSectionMm2 = Math.max(minimum, lga.suggestedSectionMm2);
    closeLine(lga, { subject: "Línea general de alimentación", section: "enlace" });
    checks.push(...lga.checks);
  }

  // ----- Derivación individual -----
  // Se calcula con la potencia prevista y la protege contra sobrecargas el interruptor general.
  const diSubject = "Derivación individual";
  const di = calculateLine(
    { ...link.di, lineType: supplyType, powerW: diPowerW, protectionA: board.mainBreakerA },
    {
      subject: diSubject,
      section: "enlace",
      stretch: stretches.di,
      dropWithProtection: false,
      protection: { ratedA: board.mainBreakerA, name: "interruptor general" },
    },
  );
  di.checks.push(...linkMethodChecks(link.di, stretches.di));
  if (link.di.sectionMm2 !== null) {
    const ok = link.di.sectionMm2 >= INDIVIDUAL_LINE.minSectionMm2;
    di.checks.push({
      code: "di-min-section",
      status: ok ? "cumple" : "no-cumple",
      subject: diSubject,
      message: ok
        ? `Sección de ${formatCompact(link.di.sectionMm2)} mm² ≥ ${INDIVIDUAL_LINE.minSectionMm2} mm² mínimos.`
        : `La sección de ${formatCompact(link.di.sectionMm2)} mm² es menor que los ${INDIVIDUAL_LINE.minSectionMm2} mm² mínimos de una derivación individual.`,
      reference: "ITC-BT-15, apdo. 3",
      section: "enlace",
    });
  }
  if (link.di.conduitMm !== null) {
    const ok = link.di.conduitMm >= INDIVIDUAL_LINE.minConduitMm;
    di.checks.push({
      code: "di-conduit",
      status: ok ? "cumple" : "no-cumple",
      subject: diSubject,
      message: ok
        ? `Tubo de ${formatCompact(link.di.conduitMm)} mm ≥ ${INDIVIDUAL_LINE.minConduitMm} mm mínimos.`
        : `El tubo de ${formatCompact(link.di.conduitMm)} mm es menor que los ${INDIVIDUAL_LINE.minConduitMm} mm de diámetro exterior mínimo.`,
      reference: "ITC-BT-15, apdo. 2",
      section: "enlace",
    });
  }
  if (link.di.protectionA !== null && board.mainBreakerA !== null) {
    const higherFuse = link.di.protectionA > board.mainBreakerA;
    di.checks.push({
      code: "di-fuse-selectivity",
      status: higherFuse ? "informativo" : "limite",
      subject: diSubject,
      message: `El calibre de los fusibles de seguridad antes del contador (${amps(link.di.protectionA)}) es ${higherFuse ? "superior" : "igual o inferior"} al del interruptor general (${amps(board.mainBreakerA)}). ` +
        "Los calibres por sí solos no determinan qué protección actuará primero. Comprueba la selectividad con las curvas o tablas del fabricante y revisa la norma de la distribuidora.",
      reference: "ITC-BT-16, apdo. 1 (ubicación de los fusibles) y documentación del fabricante",
      section: "enlace",
    });
  }
  closeLine(di, { subject: diSubject, section: "enlace" });
  checks.push(...di.checks);

  // ----- Cortocircuito (Guía-BT, Anexo 3) -----
  // Desde la CGP: la LGA, si la hay, y la derivación individual.
  const lgaResistance = link.lga.present ? loopResistance20Ohm(link.lga) : 0;
  const diResistance = loopResistance20Ohm(link.di);
  const boardShortCircuitA = lgaResistance !== null && diResistance !== null ? simplifiedShortCircuitA(lgaResistance + diResistance) : null;
  const diOriginShortCircuitA = link.lga.present ? simplifiedShortCircuitA(lgaResistance) : null;

  // ----- Cuadro general -----
  const boardSubject = "Cuadro general";
  const addBoard = (code: string, status: ComplianceStatus, message: string, reference: string) =>
    checks.push({ code, status, subject: boardSubject, message, reference, section: "cuadro" });

  if (boardShortCircuitA !== null) {
    addBoard(
      "short-circuit",
      "informativo",
      `Intensidad de cortocircuito máxima en el cuadro: ${kiloamps(boardShortCircuitA)} (0,8 · 230 V / R, con R de ida y vuelta a 20 °C desde la CGP). El interruptor general, los PIA y los diferenciales deben aguantarla. El método vale si el centro de transformación está fuera del edificio.`,
      `${SHORT_CIRCUIT_SIMPLIFIED.reference}; ITC-BT-17, apdo. 1.3`,
    );
  }
  if (board.mainBreakingKa === null) {
    addBoard("main-breaking", "limite", "Indica el poder de corte del interruptor general para comprobar el mínimo de 4,5 kA y la Icc del cuadro.", "ITC-BT-17, apdo. 1.3");
  } else {
    const breakingA = board.mainBreakingKa * 1000;
    const minimumOk = breakingA >= MAIN_BREAKER_MIN_BREAKING_CAPACITY_A;
    const insufficient = boardShortCircuitA !== null && breakingA < boardShortCircuitA;
    const breaking = `${formatCompact(board.mainBreakingKa)} kA`;
    addBoard(
      "main-breaking",
      !minimumOk || insufficient ? "no-cumple" : boardShortCircuitA === null ? "limite" : "cumple",
      !minimumOk
        ? `El poder de corte del interruptor general (${breaking}) es menor que los 4.500 A mínimos.`
        : insufficient
          ? `El poder de corte del interruptor general (${breaking}) es menor que la intensidad de cortocircuito máxima en el cuadro (${kiloamps(boardShortCircuitA)}).`
          : boardShortCircuitA !== null
            ? `Poder de corte del interruptor general ${breaking} ≥ 4,5 kA y ≥ ${kiloamps(boardShortCircuitA)} de cortocircuito en el cuadro.`
            : `El interruptor general alcanza el mínimo de 4,5 kA (${breaking}). Falta comparar con la Icc del cuadro. Revisa longitud y sección de la derivación y de la LGA si existe.`,
      "ITC-BT-17, apdo. 1.3",
    );
  }
  if (dwelling && board.mainBreakerA !== null) {
    const ok = board.mainBreakerA >= DWELLING_MAIN_BREAKER_MIN_A;
    addBoard(
      "main-min-dwelling",
      ok ? "cumple" : "no-cumple",
      ok
        ? `Interruptor general de ${amps(board.mainBreakerA)} ≥ ${DWELLING_MAIN_BREAKER_MIN_A} A mínimos en vivienda.`
        : `En una vivienda el interruptor general debe ser de ${DWELLING_MAIN_BREAKER_MIN_A} A como mínimo (tiene ${amps(board.mainBreakerA)}).`,
      "ITC-BT-25, apdo. 2.1",
    );
    if (maxAdmissiblePowerW !== null) {
      const minPower = ELECTRIFICATION_MIN_POWER_W[dossier.supply.grade];
      const gradeName = dossier.supply.grade === "basic" ? "básica" : "elevada";
      const okPower = maxAdmissiblePowerW >= minPower * (1 - LIMIT_TOLERANCE);
      addBoard(
        "main-grade-power",
        okPower ? "cumple" : "no-cumple",
        okPower
          ? `El interruptor general admite ${formatCompact(maxAdmissiblePowerW)} W ≥ ${formatCompact(minPower)} W de la electrificación ${gradeName}.`
          : `El interruptor general solo admite ${formatCompact(maxAdmissiblePowerW)} W y la electrificación ${gradeName} pide prever ${formatCompact(minPower)} W como mínimo.`,
        "ITC-BT-10, apdo. 2.2",
      );
    }
  }

  const rcds = board.rcds;
  const general = board.mainRcd;
  const generalCovers = general.present && general.sensitivityMa !== null && general.sensitivityMa > 0 &&
    general.sensitivityMa <= DWELLING_RCD.sensitivityMa && general.ratedA !== null &&
    board.mainBreakerA !== null && general.ratedA >= board.mainBreakerA;
  if (dwelling && dossier.circuits.length > 0) {
    const assigned = new Set(dossier.circuits.map((circuit) => circuit.rcdId));
    const used = new Set(rcds.filter((rcd) => assigned.has(rcd.id)).map((rcd) => rcd.id));
    const loose = dossier.circuits.some((circuit) => !used.has(circuit.rcdId));
    const count = used.size + (loose && generalCovers ? 1 : 0);
    // Tabla 1, nota 8. El expediente no identifica qué aparato alimenta cada C4.
    const split = dossier.circuits.filter((c) => c.dwellingCode === "C4" && c.protectionA === 16 && c.points === 1);
    const per = DWELLING_RCD.circuitsPerRcd;
    const needed = Math.ceil(dossier.circuits.length / per);
    const possibleSplit = split.length >= 2 && split.length <= 3 &&
      count >= Math.ceil((dossier.circuits.length - split.length + 1) / per);
    const uncovered = loose && !generalCovers;
    const reviewSplit = count < needed && possibleSplit;
    const insufficient = uncovered || (count < needed && !reviewSplit);
    addBoard(
      "rcd-count",
      insufficient ? "no-cumple" : reviewSplit ? "limite" : "cumple",
      uncovered
        ? "Hay circuitos sin protección diferencial acreditada. Revisa las asignaciones y el diferencial general."
        : reviewSplit
          ? "Comprueba si los C4 de 16 A alimentan aparatos independientes y se aplica la excepción de la tabla 1, nota 8."
          : `Diferenciales con circuitos asignados: ${count}. Mínimo para ${dossier.circuits.length} circuitos: ${needed}.`,
      "ITC-BT-25, apdos. 2.1 y 2.3.2 y tabla 1, nota 8",
    );
  }
  if (!dwelling && dossier.circuits.length > 0 && rcds.length === 0 && !general.present) {
    addBoard(
      "rcd-none",
      "limite",
      "El cuadro no tiene ningún diferencial. Hace falta uno general, o uno por cada circuito o grupo de circuitos, salvo que la protección contra contactos indirectos se haga con otros dispositivos.",
      "ITC-BT-17, apdo. 1.2 e ITC-BT-24",
    );
  }
  // Dos diferenciales en serie con la misma sensibilidad: saltarían los dos
  const downstreamMa = Math.max(0, ...rcds.map((rcd) => rcd.sensitivityMa ?? 0));
  if (general.present && general.sensitivityMa !== null && general.sensitivityMa > 0 && general.sensitivityMa <= downstreamMa) {
    addBoard(
      "rcd-series",
      "limite",
      `El diferencial general es de ${formatCompact(general.sensitivityMa)} mA y debajo tiene otro de ${formatCompact(downstreamMa)} mA: con una fuga pueden saltar los dos. Entre diferenciales en serie tiene que haber selectividad (por ejemplo, un general de 300 mA tipo S con los de 30 mA debajo).`,
      "ITC-BT-17, apdo. 1.2",
    );
  }
  rcds.forEach((rcd, index) => {
    const name = `Diferencial ${index + 1}`;
    if (rcd.ratedA !== null && board.mainBreakerA !== null && rcd.ratedA < board.mainBreakerA) {
      // En viviendas lo exige la ITC-BT-25; en el resto es una advertencia: el
      // diferencial debe quedar protegido contra sobrecargas por algún automático.
      addBoard(
        "rcd-rated",
        dwelling ? "no-cumple" : "limite",
        dwelling
          ? `${name}: su intensidad asignada (${amps(rcd.ratedA)}) debe ser igual o mayor que la del interruptor general (${amps(board.mainBreakerA)}).`
          : `${name}: es de ${amps(rcd.ratedA)}, menor que el interruptor general (${amps(board.mainBreakerA)}). Comprueba que los automáticos que cuelgan de él no suman más.`,
        dwelling ? "ITC-BT-25, apdo. 2.1" : "ITC-BT-17",
      );
    }
    if (dwelling && rcd.sensitivityMa !== null && rcd.sensitivityMa > DWELLING_RCD.sensitivityMa) {
      addBoard(
        "rcd-sensitivity",
        "no-cumple",
        `${name}: en vivienda la sensibilidad máxima es de ${DWELLING_RCD.sensitivityMa} mA (tiene ${formatCompact(rcd.sensitivityMa)} mA).`,
        "ITC-BT-25, apdo. 2.1",
      );
    }
  });

  // Protección contra sobretensiones: solo se reclama donde la norma la pide
  if (!surgeProtector(dossier)) {
    if (hasEvCharging(dossier)) {
      addBoard(
        "surge-missing",
        "no-cumple",
        "Falta el protector contra sobretensiones. Con recarga de vehículos eléctricos, los circuitos tienen que estar protegidos contra las temporales y las transitorias.",
        "ITC-BT-52, apdo. 6.4",
      );
    } else if (link.cgp.present && link.cgp.feed === "overhead") {
      addBoard(
        "surge-missing",
        "no-cumple",
        "Falta el protector contra sobretensiones. Si la acometida es aérea, hay que proteger la instalación contra las transitorias en su origen.",
        "ITC-BT-23, apdo. 3.2",
      );
    }
  }

  // ----- Circuitos -----
  const circuits: CircuitResult[] = dossier.circuits.map((circuit) => {
    const subject = circuitLabel(circuit);
    const stretch: InstallationStretch = dwelling ? "dwelling" : circuit.use === "lighting" ? "otherLighting" : "otherPower";
    const load = circuitLoad(circuit, dwelling);
    const charging = load === "ev";
    const maybeMotor = circuit.load === undefined && !charging && circuit.dwellingCode === null && MOTOR_NAME.test(circuit.name);
    const line = calculateLine(circuit, {
      subject,
      section: "circuitos",
      circuitId: circuit.id,
      stretch,
      dropWithProtection: dwelling,
      protection: { ratedA: circuit.protectionA, name: "automático" },
      tableBreaker: dwelling && circuit.dwellingCode !== null && circuit.protectionA !== null && circuit.protectionA <= DWELLING_CIRCUITS[circuit.dwellingCode].breakerA,
      limit: charging ? EV_DROP_LIMIT : undefined,
      motor: load === "motor" ? "yes" : maybeMotor ? "maybe" : undefined,
    });
    const add = (code: string, status: ComplianceStatus, message: string, reference: string) =>
      line.checks.push({ code, status, subject, message, reference, section: "circuitos", circuitId: circuit.id });

    if (!stretchAllowsMaterial(stretch, circuit.material)) {
      add("dwelling-aluminium", "no-cumple", "En una vivienda los conductores son de cobre, y este circuito está en aluminio.", "ITC-BT-25, apdo. 3, e ITC-BT-26, apdo. 6.1.1");
    }

    // Circuitos de vivienda: mínimos de la tabla 1 de la ITC-BT-25
    if (dwelling && circuit.dwellingCode) {
      const spec = DWELLING_CIRCUITS[circuit.dwellingCode];
      const reference = "ITC-BT-25, tabla 1";
      if (circuit.sectionMm2 !== null && circuit.sectionMm2 < spec.sectionMm2) {
        add("dwelling-section", "no-cumple", `La sección mínima de un circuito ${circuit.dwellingCode} es de ${formatCompact(spec.sectionMm2)} mm² (tiene ${formatCompact(circuit.sectionMm2)} mm²).`, reference);
      }
      if (circuit.protectionA !== null && circuit.protectionA > spec.breakerA) {
        add("dwelling-breaker", "no-cumple", `El automático de un circuito ${circuit.dwellingCode} es de ${spec.breakerA} A como máximo (tiene ${amps(circuit.protectionA)}).`, reference);
      }
      if (circuit.points !== null && spec.maxPoints !== null && circuit.points > spec.maxPoints) {
        add("dwelling-points", "no-cumple", `Un circuito ${circuit.dwellingCode} admite ${spec.maxPoints} puntos como máximo (tiene ${circuit.points}): hace falta un circuito adicional.`, reference);
      }
      const tableLoad = DWELLING_CIRCUIT_LOAD[circuit.dwellingCode];
      if ("maxPowerW" in tableLoad && circuit.powerW !== null && circuit.powerW > tableLoad.maxPowerW) {
        add("dwelling-max-power", "no-cumple", `La potencia máxima de un circuito ${circuit.dwellingCode} es de ${formatCompact(tableLoad.maxPowerW)} W (tiene ${formatCompact(circuit.powerW)} W).`, reference);
      }
    }

    // Tubo: solo para conductores aislados bajo tubo (filas A y B de la tabla 1 de la ITC-BT-19)
    if (circuit.conduitMm !== null && circuit.sectionMm2 !== null && (circuit.method === "A" || circuit.method === "B")) {
      const conductors = circuit.lineType === "singlePhase" ? 3 : 5; // fases, neutro y protección
      const required = minimumConduitDiameter("embedded", circuit.sectionMm2, conductors);
      if (required !== null && circuit.conduitMm < required) {
        add(
          "conduit",
          "limite",
          `Tubo de ${formatCompact(circuit.conduitMm)} mm: para ${conductors} conductores de ${formatCompact(circuit.sectionMm2)} mm² en tubo empotrado la tabla pide ${required} mm.`,
          "ITC-BT-21, tabla 5",
        );
      }
    }

    // Diferencial del que cuelga
    const rcd = rcds.find((candidate) => candidate.id === circuit.rcdId);
    if (!rcd && dwelling && !generalCovers) {
      add("rcd-missing", "no-cumple", "Asigna un diferencial o verifica que el general protege este circuito con la sensibilidad y el calibre exigidos.", "ITC-BT-25, apdo. 2.1");
    } else if (!rcd && !dwelling && rcds.length > 0) {
      add("rcd-missing", "limite", "No tiene asignado un diferencial del cuadro.", "ITC-BT-24");
    }

    closeLine(line, {
      subject,
      section: "circuitos",
      circuitId: circuit.id,
      // La compensación con la derivación es de la ITC-BT-19: el 5 % de la recarga no la tiene
      compensation: charging ? undefined : { upstreamPercent: di.dropPercent, upstreamLimit: di.limitPercent },
    });
    const totalDropPercent = line.dropPercent !== null && di.dropPercent !== null ? line.dropPercent + di.dropPercent : null;
    return { circuit, line, totalDropPercent };
  });
  for (const entry of circuits) checks.push(...entry.line.checks);

  const worstOf = (use: Circuit["use"]): string | null => {
    let worst: CircuitResult | null = null;
    for (const entry of circuits) {
      if (entry.circuit.use !== use || entry.line.dropPercent === null) continue;
      if (!worst || entry.line.dropPercent > (worst.line.dropPercent ?? 0)) worst = entry;
    }
    return worst ? worst.circuit.id : null;
  };

  // ----- Puesta a tierra -----
  const limitV = link.earth.conductiveLocation ? TOUCH_VOLTAGE_LIMIT_V.conductive : TOUCH_VOLTAGE_LIMIT_V.normal;
  const sensitivities = [...rcds.map((rcd) => rcd.sensitivityMa), board.mainRcd.present ? board.mainRcd.sensitivityMa : null].filter(
    (value): value is number => value !== null && value > 0,
  );
  const worstSensitivityMa = sensitivities.length > 0 ? Math.max(...sensitivities) : null;
  const maxResistanceOhm = worstSensitivityMa !== null ? limitV / (worstSensitivityMa / 1000) : null;
  // Un acta con otro emplazamiento u otros diferenciales puede pedir menos ohmios: manda el límite más estricto
  const reportLimits = dossier.verification.reportLimits;
  const reportOhm = reportLimits?.earthOhm ?? null;
  const maxMeasuredOhm = reportOhm !== null && (maxResistanceOhm === null || reportOhm < maxResistanceOhm) ? reportOhm : maxResistanceOhm;
  const earthSubject = "Puesta a tierra";
  const checkEarth = (code: string, resistanceOhm: number | null, what: string, section: FormSection) => {
    if (code === "earth-measured" && resistanceOhm !== null && maxMeasuredOhm !== null && maxMeasuredOhm !== maxResistanceOhm) {
      const ok = within(resistanceOhm, maxMeasuredOhm);
      checks.push({
        code,
        status: ok ? "cumple" : "no-cumple",
        subject: earthSubject,
        message: ok
          ? `${what} ${formatCompact(resistanceOhm, 1)} Ω ≤ ${formatCompact(maxMeasuredOhm, 0)} Ω que admite el acta de pruebas.`
          : `${what} ${formatCompact(resistanceOhm, 1)} Ω, mayor que los ${formatCompact(maxMeasuredOhm, 0)} Ω que admite el acta de pruebas. Revisa si los diferenciales y el emplazamiento son los mismos aquí y en el acta.`,
        reference: "ITC-BT-24, apdo. 4.1.2 e ITC-BT-18, apdo. 9",
        section,
      });
      return;
    }
    if (resistanceOhm === null || maxResistanceOhm === null || worstSensitivityMa === null) return;
    const ok = within(resistanceOhm, maxResistanceOhm);
    checks.push({
      code,
      status: ok ? "cumple" : "no-cumple",
      subject: earthSubject,
      message: ok
        ? `${what} ${formatCompact(resistanceOhm, 1)} Ω ≤ ${formatCompact(maxResistanceOhm, 0)} Ω (${limitV} V con el diferencial de ${formatCompact(worstSensitivityMa)} mA).`
        : `${what} ${formatCompact(resistanceOhm, 1)} Ω, mayor que los ${formatCompact(maxResistanceOhm, 0)} Ω que admite el diferencial de ${formatCompact(worstSensitivityMa)} mA para no pasar de ${limitV} V.`,
      reference: "ITC-BT-24, apdo. 4.1.2 e ITC-BT-18, apdo. 9",
      section,
    });
  };
  checkEarth("earth-resistance", link.earth.resistanceOhm, "Resistencia de tierra prevista", "enlace");

  // ----- Verificaciones del certificado -----
  const { verification } = dossier;
  if (verification.insulationMohm !== null) {
    // El mínimo es el de la tensión con la que se hizo el acta (muy baja tensión: 0,25 MΩ; más de 500 V: 1 MΩ)
    const minimumMohm = reportLimits?.insulationMohm ?? BT19_INSULATION_MIN_MEGAOHM_LV;
    const ok = verification.insulationMohm >= minimumMohm;
    checks.push({
      code: "insulation",
      status: ok ? "cumple" : "no-cumple",
      subject: "Verificaciones",
      message: ok
        ? `Aislamiento medido ${formatCompact(verification.insulationMohm)} MΩ ≥ ${formatCompact(minimumMohm)} MΩ.`
        : `El aislamiento medido (${formatCompact(verification.insulationMohm)} MΩ) es menor que los ${formatCompact(minimumMohm)} MΩ mínimos.`,
      reference: "ITC-BT-19, apdo. 2.9, tabla 3",
      section: "verificaciones",
    });
  }
  const unmeasured = verification.insulationMohm !== null ? (reportLimits?.unmeasuredCircuits ?? 0) : 0;
  if (unmeasured > 0) {
    checks.push({
      code: "insulation-pending",
      status: "limite",
      subject: "Verificaciones",
      message: `En el acta de pruebas ${unmeasured === 1 ? "queda 1 circuito" : `quedan ${unmeasured} circuitos`} sin medir el aislamiento.`,
      reference: "ITC-BT-19, apdo. 2.9",
      section: "verificaciones",
    });
  }
  checkEarth("earth-measured", verification.earthResistanceOhm, "Resistencia de tierra medida", "verificaciones");

  return {
    voltageV,
    installedPowerW,
    receiversPowerW,
    maxAdmissiblePowerW,
    diPowerW,
    lga,
    di,
    circuits,
    worstLightingId: worstOf("lighting"),
    worstPowerId: worstOf("power"),
    earth: { limitV, worstSensitivityMa, maxResistanceOhm, maxMeasuredOhm },
    shortCircuit: { boardA: boardShortCircuitA, diOriginA: diOriginShortCircuitA },
    checks,
    status: worstStatus(checks.map((check) => check.status)),
  };
}
