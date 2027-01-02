// E1 · Caída de tensión (REBT, ITC-BT-19, ITC-BT-15 e ITC-BT-14).
//
// Función pura: recibe los datos de la línea y devuelve la caída de tensión
// en voltios y en %, el límite que le corresponde, el estado del semáforo,
// el paso a paso y los avisos. No depende de la interfaz ni del navegador,
// así que el servidor puede repetir el mismo cálculo al generar el PDF.
//
// Fórmulas (γ = conductividad a la temperatura de servicio):
//   Monofásica:  e = 2 · L · P / (γ · S · U)    o   e = 2 · L · I · cos φ / (γ · S)
//   Trifásica:   e = L · P / (γ · S · U)        o   e = √3 · L · I · cos φ / (γ · S)
//   e (%) = 100 · e / U
// Por encima de 120 mm² cuenta también la reactancia del cable y la caída se
// multiplica por 1 + (X / R) · tan φ (Guía Técnica del REBT, Anexo 2, tabla 1).
//
// En los circuitos de una vivienda, la ITC-BT-25 (apdo. 3) pide calcular la caída
// con la intensidad nominal del automático y no con la de la carga: es lo que se
// hace cuando llega `breakerA`, con cos φ 1, igual que en los planos y la memoria.

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import {
  CONDUCTIVITY,
  CONDUCTOR_REACTANCE,
  DWELLING_CIRCUIT_CODES,
  dwellingCircuitSpec,
  INSULATION_MAX_TEMPERATURE,
  NOMINAL_VOLTAGE,
  STANDARD_BREAKER_RATINGS_A,
  STANDARD_SECTIONS_MM2,
  VOLTAGE_DROP_LIMITS,
  type InstallationStretch,
} from "@/lib/normativa/rebt";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import { LIMIT_TOLERANCE, positiveNumber, powerFactorNumber, reactanceFactor, reactanceStep } from "./comun";
import type { CalcResult, CalcStep, CalcWarning, ComplianceStatus } from "./tipos";
import {
  checkCircuitBreaker,
  CIRCUIT_MINIMUM_PENDING,
  circuitMinimumUnchecked,
  circuitMinimumWarnings,
  isIndividualLine,
  stretchAllowsMaterial,
  stretchMinimum,
  type CircuitBreakerCheck,
  type StretchMinimum,
} from "./tramos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

const stretchKeys = Object.keys(VOLTAGE_DROP_LIMITS) as [InstallationStretch, ...InstallationStretch[]];

/** Validación de los datos (la misma en el navegador y en el servidor). */
export const voltageDropInputSchema = z.object({
  lineType: z.enum(["singlePhase", "threePhase"]),
  /** La carga se da como potencia activa o como intensidad con su cos φ. */
  load: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("power"),
      powerW: positiveNumber,
      /** Solo hace falta por encima de 120 mm², donde cuenta la reactancia. */
      powerFactor: powerFactorNumber.optional(),
    }),
    z.object({
      kind: z.literal("current"),
      currentA: positiveNumber,
      powerFactor: powerFactorNumber,
    }),
  ]),
  /** Longitud de la línea en metros (solo ida). */
  lengthM: positiveNumber,
  /** Sección del conductor en mm². */
  sectionMm2: positiveNumber,
  material: z.enum(["copper", "aluminium"]),
  insulation: z.enum(["PVC", "XLPE"]),
  stretch: z.enum(stretchKeys),
  /**
   * Calibre del automático del circuito, en A. Solo cuenta en una vivienda, donde
   * la caída se calcula con él. Sin este dato, se calcula con la carga.
   */
  breakerA: positiveNumber.optional(),
  /** Qué circuito de la vivienda es: fija su sección mínima (ITC-BT-25, tabla 1). Solo cuenta en una vivienda. */
  circuit: z.enum(DWELLING_CIRCUIT_CODES).optional(),
});

export type VoltageDropInput = z.infer<typeof voltageDropInputSchema>;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export interface MinimumSection {
  sectionMm2: number;
  /** Caída de tensión que quedaría con esa sección, en %. */
  dropPercent: number;
}

export interface VoltageDropResult extends CalcResult {
  /** Caída de tensión en voltios. */
  dropV: number;
  /** Caída de tensión en % de la tensión nominal (igual que `value`). */
  dropPercent: number;
  /** Tensión nominal de la línea, en voltios. */
  voltageV: number;
  /** Tensión que queda al final de la línea, en voltios (nunca menor que 0). */
  endVoltageV: number;
  /** Conductividad usada, en m/(Ω·mm²). */
  conductivity: number;
  /** Temperatura de servicio a la que corresponde esa conductividad, en °C. */
  temperatureC: number;
  /** `true` si la caída no supera el límite (estados "cumple" y "limite"). */
  compliant: boolean;
  /**
   * Si no cumple: la menor sección normalizada que sí cumple.
   * `null` si cumple o si no cumple ninguna sección normalizada.
   */
  minimumSection: MinimumSection | null;
  /** Mínimo fijo del tramo (ITC-BT-14 y 15) o del circuito de vivienda (ITC-BT-25) cuando la sección escrita no llega; si no, `null`. */
  belowStretchMinimum: StretchMinimum | null;
  /** Lo que multiplica la caída por la reactancia del cable: 1 hasta 120 mm². */
  reactanceFactor: number;
  /** Automático con el que se ha calculado la caída (vivienda), en A; `null` si se ha calculado con la carga. */
  dropBreakerA: number | null;
  /** Caída con la carga escrita, en %, cuando la caída se ha calculado con el automático; si no, `null`. */
  loadDropPercent: number | null;
}

// ---------------------------------------------------------------------------
// Criterios de la herramienta (no son valores normativos)
// ---------------------------------------------------------------------------

/**
 * A partir de este porcentaje del límite, el semáforo pasa a ámbar ("al
 * límite"): sigue cumpliendo, pero casi sin margen.
 */
export const NEAR_LIMIT_RATIO = 0.95;

/** Umbrales a partir de los cuales se avisa (sin bloquear) de un dato poco habitual. */
const UNUSUAL = {
  lengthM: 1000,
  minSectionMm2: STANDARD_SECTIONS_MM2[0],
  maxSectionMm2: STANDARD_SECTIONS_MM2[STANDARD_SECTIONS_MM2.length - 1],
  powerW: 1_000_000,
  currentA: 1000,
  powerFactor: 0.5,
} as const;

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

/** Menor calibre normalizado de automático que deja pasar esa intensidad, o `null` si pasa del mayor. */
export function breakerForCurrent(currentA: number): number | null {
  return STANDARD_BREAKER_RATINGS_A.find((rating) => rating >= currentA * (1 - LIMIT_TOLERANCE)) ?? null;
}

/** Intensidad de la carga, en A. Con la potencia y sin cos φ, se toma 1. */
export function loadCurrent(lineType: VoltageDropInput["lineType"], load: VoltageDropInput["load"]): number {
  if (load.kind === "current") return load.currentA;
  return load.powerW / ((lineType === "singlePhase" ? 1 : Math.sqrt(3)) * NOMINAL_VOLTAGE[lineType] * (load.powerFactor ?? 1));
}

/** Automático que manda en la caída: solo en los circuitos de una vivienda (ITC-BT-25, apdo. 3). */
function dropBreaker(input: Pick<VoltageDropInput, "stretch" | "breakerA">): number | null {
  return input.stretch === "dwelling" ? (input.breakerA ?? null) : null;
}

/** El automático o, si la carga pasa del mayor calibre y no hay ninguno, la intensidad de la carga. */
function breakerOrLoad(input: Pick<VoltageDropInput, "lineType" | "stretch" | "breakerA" | "load">): number {
  return dropBreaker(input) ?? loadCurrent(input.lineType, input.load);
}

/** Los datos con los que se calcula la caída: con automático, la carga pasa a ser su intensidad nominal con cos φ 1. */
function dropLoad(input: Pick<VoltageDropInput, "stretch" | "breakerA" | "load">): VoltageDropInput["load"] {
  const breakerA = dropBreaker(input);
  return breakerA === null ? input.load : { kind: "current", currentA: breakerA, powerFactor: 1 };
}

/** Paso que explica por qué la caída no se calcula con la carga. */
function breakerStep(breakerA: number): CalcStep {
  return {
    title: "Intensidad para la caída: la del automático (ITC-BT-25, apdo. 3)",
    formula: "I = In, con cos φ = 1",
    substitution: "En una vivienda no se calcula con la carga",
    result: `${formatCompact(breakerA)} A`,
  };
}

/** Aviso de que la carga pasa del calibre del automático. */
export function breakerBelowLoadWarning(breakerA: number, currentA: number): CalcWarning {
  return {
    code: "breaker-below-load",
    message: `El automático de ${formatCompact(breakerA)} A es menor que los ${formatNumber(currentA, 1)} A de la carga: si funciona todo a la vez, salta.`,
  };
}

/** Lo que aumenta la caída la reactancia del cable. Sin cos φ no se puede contar: vale 1. */
function inductiveFactor(load: { powerFactor?: number }, sectionMm2: number): number {
  return load.powerFactor === undefined ? 1 : reactanceFactor(sectionMm2, load.powerFactor);
}

/** Caída de tensión en voltios para una sección dada. */
function dropVolts(input: VoltageDropInput, sectionMm2: number, conductivity: number, voltageV: number): number {
  const { lineType, load, lengthM } = input;
  const inductive = inductiveFactor(load, sectionMm2);
  if (load.kind === "power") {
    const factor = lineType === "singlePhase" ? 2 : 1;
    return (inductive * factor * lengthM * load.powerW) / (conductivity * sectionMm2 * voltageV);
  }
  const factor = lineType === "singlePhase" ? 2 : Math.sqrt(3);
  return (inductive * factor * lengthM * load.currentA * load.powerFactor) / (conductivity * sectionMm2);
}

/** `true` si con esa sección hay que saber el cos φ para contar la reactancia. */
export function needsPowerFactorForDrop(sectionMm2: number): boolean {
  return sectionMm2 > CONDUCTOR_REACTANCE.negligibleUpToMm2;
}

const REACTANCE_WITHOUT_POWER_FACTOR: CalcWarning = {
  code: "reactance-not-included",
  message: `Por encima de ${CONDUCTOR_REACTANCE.negligibleUpToMm2} mm² la caída depende también del cos φ de la carga. Sin ese dato, el resultado sale algo menor que el real.`,
};

function withinLimit(dropPercent: number, limitPercent: number): boolean {
  return dropPercent <= limitPercent * (1 + LIMIT_TOLERANCE);
}

const materialNames = { copper: "Cobre", aluminium: "Aluminio" } as const;

/** Aviso de que la sección escrita no llega al mínimo fijo del tramo. */
function belowMinimumWarning(sectionMm2: number, minimum: StretchMinimum): CalcWarning {
  return {
    code: "below-stretch-minimum",
    message: `${formatCompact(sectionMm2)} mm² no vale para ${minimum.subject}: la ${minimum.reference} pide ${formatCompact(minimum.sectionMm2)} mm² como mínimo, aunque la caída de tensión salga bien.`,
  };
}

function belowLoadWarnings(breakerA: number, lineType: VoltageDropInput["lineType"], load: VoltageDropInput["load"]): CalcWarning[] {
  const currentA = loadCurrent(lineType, load);
  return currentA > breakerA * (1 + LIMIT_TOLERANCE) ? [breakerBelowLoadWarning(breakerA, currentA)] : [];
}

/**
 * Calcula la caída de tensión de una línea.
 * Los datos deben haber pasado antes por `voltageDropInputSchema`.
 */
export function calculateVoltageDrop(data: VoltageDropInput): VoltageDropResult {
  const dropBreakerA = dropBreaker(data);
  const input: VoltageDropInput = { ...data, load: dropLoad(data) };
  const { lineType, load, lengthM, sectionMm2, material, insulation, stretch } = input;

  const voltageV = NOMINAL_VOLTAGE[lineType];
  const temperatureC = INSULATION_MAX_TEMPERATURE[insulation];
  const conductivity = CONDUCTIVITY[material][temperatureC];
  const limit = VOLTAGE_DROP_LIMITS[stretch];

  const dropV = dropVolts(input, sectionMm2, conductivity, voltageV);
  const dropPercent = (100 * dropV) / voltageV;
  const loadDropPercent = dropBreakerA === null ? null : (100 * dropVolts(data, sectionMm2, conductivity, voltageV)) / voltageV;

  const compliant = withinLimit(dropPercent, limit.percent);
  let status: ComplianceStatus = "no-cumple";
  if (compliant) status = dropPercent >= limit.percent * NEAR_LIMIT_RATIO ? "limite" : "cumple";

  const required = stretchMinimum(stretch, material, false, data.circuit);
  const belowStretchMinimum = required && sectionMm2 < required.sectionMm2 ? required : null;
  const inductive = inductiveFactor(load, sectionMm2);

  // Si no cumple: la menor sección normalizada (mayor que la actual y que el mínimo del tramo) que sí cumple.
  let minimumSection: MinimumSection | null = null;
  if (!compliant) {
    for (const candidate of STANDARD_SECTIONS_MM2) {
      if (candidate <= sectionMm2 || (required && candidate < required.sectionMm2)) continue;
      const candidatePercent = (100 * dropVolts(input, candidate, conductivity, voltageV)) / voltageV;
      if (withinLimit(candidatePercent, limit.percent)) {
        minimumSection = { sectionMm2: candidate, dropPercent: candidatePercent };
        break;
      }
    }
  }

  // ----- Paso a paso -----
  const isSinglePhase = lineType === "singlePhase";
  const L = formatCompact(lengthM);
  const S = formatCompact(sectionMm2);
  const gamma = formatCompact(conductivity);
  // En los pasos intermedios la caída se escribe con 4 decimales, para que
  // quien repita la cuenta a mano llegue al mismo porcentaje.
  const dropText = formatNumber(dropV, 4);
  const percentText = formatNumber(dropPercent, 2);
  const limitText = formatCompact(limit.percent);

  const steps: CalcStep[] = [
    {
      title: `Conductividad: ${materialNames[material].toLowerCase()} con aislamiento ${insulation}, a ${temperatureC} °C`,
      formula: "γ según material y temperatura",
      substitution: `γ (${materialNames[material].toLowerCase()}, ${temperatureC} °C)`,
      result: `${gamma} m/(Ω·mm²)`,
    },
  ];

  if (dropBreakerA !== null) steps.push(breakerStep(dropBreakerA));

  // Con reactancia, la fórmula lleva un factor más (kx)
  if (inductive !== 1 && load.powerFactor !== undefined) steps.push(reactanceStep(sectionMm2, load.powerFactor));
  const kxFormula = inductive !== 1 ? "kx · " : "";
  const kxValue = inductive !== 1 ? `${formatNumber(inductive, 4)} · ` : "";

  if (load.kind === "power") {
    const P = formatCompact(load.powerW);
    steps.push({
      title: `Caída de tensión en voltios (${isSinglePhase ? "monofásica" : "trifásica"}, a partir de la potencia)`,
      formula: isSinglePhase ? `e = ${kxFormula}2 · L · P / (γ · S · U)` : `e = ${kxFormula}L · P / (γ · S · U)`,
      substitution: isSinglePhase
        ? `e = ${kxValue}2 · ${L} · ${P} / (${gamma} · ${S} · ${voltageV})`
        : `e = ${kxValue}${L} · ${P} / (${gamma} · ${S} · ${voltageV})`,
      result: `${dropText} V`,
    });
  } else {
    const I = formatCompact(load.currentA);
    const cos = formatCompact(load.powerFactor);
    steps.push({
      title: `Caída de tensión en voltios (${isSinglePhase ? "monofásica" : "trifásica"}, a partir de la intensidad)`,
      formula: isSinglePhase ? `e = ${kxFormula}2 · L · I · cos φ / (γ · S)` : `e = ${kxFormula}√3 · L · I · cos φ / (γ · S)`,
      substitution: isSinglePhase
        ? `e = ${kxValue}2 · ${L} · ${I} · ${cos} / (${gamma} · ${S})`
        : `e = ${kxValue}1,732 · ${L} · ${I} · ${cos} / (${gamma} · ${S})`,
      result: `${dropText} V`,
    });
  }

  steps.push({
    title: "Caída de tensión en porcentaje",
    formula: "e (%) = 100 · e / U",
    substitution: `e (%) = 100 · ${dropText} / ${voltageV}`,
    result: `${percentText} %`,
  });

  steps.push({
    title: `Comparación con el límite (${limit.reference})`,
    formula: "e (%) ≤ límite",
    substitution: `${percentText} % ${compliant ? "≤" : ">"} ${limitText} %`,
    result: compliant ? "CUMPLE" : "NO CUMPLE",
  });

  if (minimumSection) {
    steps.push({
      title: "Sección mínima normalizada que cumple",
      formula: "Siguiente sección normalizada con e (%) ≤ límite",
      substitution: `S = ${formatCompact(minimumSection.sectionMm2)} mm² → e = ${formatNumber(minimumSection.dropPercent, 2)} %`,
      result: `${formatCompact(minimumSection.sectionMm2)} mm²`,
    });
  }

  // ----- Avisos (no bloquean el cálculo) -----
  const warnings: CalcWarning[] = [];
  if (belowStretchMinimum) warnings.push(belowMinimumWarning(sectionMm2, belowStretchMinimum));
  warnings.push(...aluminiumWarnings(stretch, material, sectionMm2));
  if (dropBreakerA !== null) warnings.push(...belowLoadWarnings(dropBreakerA, lineType, data.load));
  if (load.powerFactor === undefined && needsPowerFactorForDrop(Math.max(sectionMm2, minimumSection?.sectionMm2 ?? 0))) {
    warnings.push(REACTANCE_WITHOUT_POWER_FACTOR);
  }
  if (lengthM > UNUSUAL.lengthM) {
    warnings.push({
      code: "length-very-long",
      message: `Una línea de ${L} m es muy larga para baja tensión. Comprueba que la longitud está en metros.`,
    });
  }
  if (sectionMm2 < UNUSUAL.minSectionMm2) {
    warnings.push({
      code: "section-very-small",
      message: `Una sección de ${S} mm² es menor que la mínima normalizada (${formatCompact(UNUSUAL.minSectionMm2)} mm²). Revisa el dato.`,
    });
  } else if (sectionMm2 > UNUSUAL.maxSectionMm2) {
    warnings.push({
      code: "section-very-large",
      message: `Una sección de ${S} mm² es mayor que la máxima normalizada habitual (${formatCompact(UNUSUAL.maxSectionMm2)} mm²). Revisa el dato.`,
    });
  } else if (!STANDARD_SECTIONS_MM2.some((standard) => standard === sectionMm2)) {
    warnings.push({
      code: "section-not-standard",
      message: `${S} mm² no es una sección normalizada. El cálculo se hace con el valor que has escrito.`,
    });
  }
  if (data.load.kind === "power" && data.load.powerW > UNUSUAL.powerW) {
    warnings.push({
      code: "power-very-high",
      message: "Más de 1.000 kW es poco habitual en baja tensión. Comprueba la potencia y su unidad (W o kW).",
    });
  }
  if (data.load.kind === "current") {
    if (data.load.currentA > UNUSUAL.currentA) {
      warnings.push({
        code: "current-very-high",
        message: "Más de 1.000 A es poco habitual en baja tensión. Revisa la intensidad.",
      });
    }
    if (data.load.powerFactor < UNUSUAL.powerFactor) {
      warnings.push({
        code: "power-factor-very-low",
        message: "Un cos φ por debajo de 0,5 es muy bajo. Comprueba el dato de la placa.",
      });
    }
  }
  if (dropV >= voltageV) {
    warnings.push({
      code: "drop-exceeds-voltage",
      message: "La caída calculada es mayor que la tensión de la línea: con estos datos la línea no puede funcionar. Revisa la longitud, la carga y la sección.",
    });
  }
  if (!compliant && !minimumSection) {
    warnings.push({
      code: "no-standard-section-complies",
      message: `Ninguna sección normalizada hasta ${formatCompact(UNUSUAL.maxSectionMm2)} mm² cumple el límite. Revisa la longitud y la carga, o reparte la carga en varias líneas.`,
    });
  }

  return {
    label: "Caída de tensión",
    value: dropPercent,
    unit: "%",
    decimals: 2,
    status,
    limit: {
      value: limit.percent,
      unit: "%",
      label: limit.shortLabel,
      reference: limit.reference,
    },
    steps,
    warnings,
    normativeVersion: NORMATIVE_VERSION,
    dropV,
    dropPercent,
    voltageV,
    endVoltageV: Math.max(0, voltageV - dropV),
    conductivity,
    temperatureC,
    compliant,
    minimumSection,
    belowStretchMinimum,
    reactanceFactor: inductive,
    dropBreakerA,
    loadDropPercent,
  };
}

// ---------------------------------------------------------------------------
// Preguntas al revés: ¿hasta cuántos metros llego? ¿cuánta potencia aguanta?
// ---------------------------------------------------------------------------
//
// Se despeja la misma fórmula con la caída igual al límite del tramo:
//   e máx (V) = límite (%) · U / 100
//   L máx = e máx · γ · S · U / (k · P)          (k = 2 monofásica, 1 trifásica)
//   L máx = e máx · γ · S / (k' · I · cos φ)     (k' = 2 monofásica, √3 trifásica)
//   P máx = e máx · γ · S · U / (k · L)
// Por encima de 120 mm², el divisor lleva además el factor de la reactancia (kx).
// En una vivienda, I es la del automático (ITC-BT-25, apdo. 3), y la potencia
// máxima es la del mayor automático normalizado con el que la caída cumple.
// Solo tienen en cuenta la caída de tensión: la intensidad admisible del cable
// y la protección se comprueban aparte (E2).

export const maxLengthInputSchema = voltageDropInputSchema.omit({ lengthM: true });
export type MaxLengthInput = z.infer<typeof maxLengthInputSchema>;

export const maxPowerInputSchema = voltageDropInputSchema.omit({ load: true, breakerA: true }).extend({
  /** Factor de potencia para dar también la intensidad máxima. */
  powerFactor: powerFactorNumber,
  /** En una vivienda: limitar la potencia a la del mayor automático con el que la caída cumple. */
  byBreaker: z.boolean().optional(),
});
export type MaxPowerInput = z.infer<typeof maxPowerInputSchema>;

export interface ReverseDropResult extends CalcResult {
  /** Caída máxima permitida en voltios. */
  maxDropV: number;
  voltageV: number;
  conductivity: number;
  temperatureC: number;
  limitPercent: number;
}

export interface MaxLengthResult extends ReverseDropResult {
  maxLengthM: number;
}

export interface MaxPowerResult extends ReverseDropResult {
  maxPowerW: number;
  /** Intensidad que corresponde a esa potencia con el cos φ dado, en A. */
  maxCurrentA: number;
  /** Mayor automático con el que la caída cumple, en A, si se ha pedido (vivienda) y hay alguno. */
  maxBreakerA: number | null;
  /** Automático del circuito elegido (ITC-BT-25, tabla 1), en A: la potencia no pasa de él. `null` si no se ha indicado. */
  circuitBreakerA: number | null;
}

/** Pasos comunes: conductividad y caída máxima en voltios. */
function reverseBase(input: { lineType: VoltageDropInput["lineType"]; material: VoltageDropInput["material"]; insulation: VoltageDropInput["insulation"]; stretch: VoltageDropInput["stretch"] }) {
  const voltageV = NOMINAL_VOLTAGE[input.lineType];
  const temperatureC = INSULATION_MAX_TEMPERATURE[input.insulation];
  const conductivity = CONDUCTIVITY[input.material][temperatureC];
  const limit = VOLTAGE_DROP_LIMITS[input.stretch];
  const maxDropV = (limit.percent * voltageV) / 100;
  const steps: CalcStep[] = [
    {
      title: `Conductividad: ${materialNames[input.material].toLowerCase()} con aislamiento ${input.insulation}, a ${temperatureC} °C`,
      formula: "γ según material y temperatura",
      substitution: `γ (${materialNames[input.material].toLowerCase()}, ${temperatureC} °C)`,
      result: `${formatCompact(conductivity)} m/(Ω·mm²)`,
    },
    {
      title: `Caída máxima que permite el tramo (${limit.reference})`,
      formula: "e máx = límite (%) · U / 100",
      substitution: `e máx = ${formatCompact(limit.percent)} · ${voltageV} / 100`,
      result: `${formatNumber(maxDropV, 2)} V`,
    },
  ];
  return { voltageV, temperatureC, conductivity, limit, maxDropV, steps };
}

/** Aluminio donde no se admite, o por debajo del mínimo si va enterrado (esta calculadora no sabe cómo va el cable). */
function aluminiumWarnings(stretch: InstallationStretch, material: VoltageDropInput["material"], sectionMm2: number): CalcWarning[] {
  if (!stretchAllowsMaterial(stretch, material)) {
    return [{ code: "dwelling-aluminium", message: "En una vivienda los conductores son de cobre (ITC-BT-25 e ITC-BT-26): el aluminio no se admite." }];
  }
  const buried = isIndividualLine(stretch) ? stretchMinimum(stretch, material, true) : null;
  const usual = stretchMinimum(stretch, material);
  if (buried && usual && sectionMm2 >= usual.sectionMm2 && sectionMm2 < buried.sectionMm2) {
    return [{ code: "buried-aluminium-minimum", message: `Si va enterrada bajo tubo, la ITC-BT-07 pide ${formatCompact(buried.sectionMm2)} mm² como mínimo en aluminio.` }];
  }
  return [];
}

const ONLY_VOLTAGE_DROP: CalcWarning = {
  code: "only-voltage-drop",
  message:
    "Este resultado solo cuenta la caída de tensión. Comprueba también que el cable aguanta la intensidad y que la protección es la adecuada (calculadora de sección de cable).",
};

const DROP_AND_CIRCUIT_BREAKER: CalcWarning = {
  code: "only-voltage-drop",
  message:
    "Este resultado cuenta la caída de tensión y el automático del circuito. Comprueba también que el cable aguanta la intensidad (calculadora de sección de cable).",
};

/** Avisos del tramo en los cálculos al revés: mínimo fijo y material. */
function minimumWarnings({ stretch, material, sectionMm2, circuit }: Pick<VoltageDropInput, "stretch" | "material" | "sectionMm2" | "circuit">): CalcWarning[] {
  const minimum = stretchMinimum(stretch, material, false, circuit);
  return [
    ...circuitMinimumWarnings(stretch, sectionMm2, circuit),
    ...(minimum && sectionMm2 < minimum.sectionMm2 ? [belowMinimumWarning(sectionMm2, minimum)] : []),
    ...aluminiumWarnings(stretch, material, sectionMm2),
  ];
}

export interface LineDropResult extends VoltageDropResult {
  /** Estado de la caída por sí sola; `status` cuenta además la sección mínima, el material y el automático. */
  dropStatus: ComplianceStatus;
  /** El automático contra el del circuito elegido; `null` si no se ha indicado. */
  circuitBreaker: CircuitBreakerCheck | null;
}

/**
 * La caída tal como la da su calculadora: además del límite cuenta lo que el
 * reglamento fija para el tramo o el circuito: la sección mínima, el material y
 * el automático.
 * Los planos, la memoria y la sección de cable usan `calculateVoltageDrop`: allí
 * esas comprobaciones van aparte, y `status` es solo el de la caída.
 */
export function calculateLineDrop(input: VoltageDropInput): LineDropResult {
  const { stretch, material, sectionMm2, circuit } = input;
  const drop = calculateVoltageDrop(input);
  const minimum = stretchMinimum(stretch, material, false, circuit);
  const steps = [...drop.steps];
  const materialAllowed = stretchAllowsMaterial(stretch, material);
  if (!materialAllowed) {
    steps.push({
      title: "Material del conductor (ITC-BT-25, apdo. 3)",
      formula: "En una vivienda, cobre",
      substitution: materialNames[material],
      result: "NO CUMPLE",
    });
  }
  if (minimum) {
    steps.push({
      title: `Sección mínima de ${minimum.subject} (${minimum.reference})`,
      formula: "S ≥ S mín",
      substitution: `${formatCompact(sectionMm2)} mm² ${drop.belowStretchMinimum ? "<" : "≥"} ${formatCompact(minimum.sectionMm2)} mm²`,
      result: drop.belowStretchMinimum ? "NO CUMPLE" : "CUMPLE",
    });
  }
  const circuitBreaker = checkCircuitBreaker(stretch, circuit, breakerOrLoad(input));
  if (circuitBreaker) steps.push(circuitBreaker.step);
  const line = { ...drop, dropStatus: drop.status, circuitBreaker, steps, warnings: [...(circuitBreaker?.warnings ?? []), ...circuitMinimumWarnings(stretch, sectionMm2, circuit), ...drop.warnings] };
  if (!drop.compliant) return line;
  if (drop.belowStretchMinimum || !materialAllowed || circuitBreaker?.exceeded) return { ...line, status: "no-cumple" };
  if (circuitMinimumUnchecked(stretch, sectionMm2, circuit)) return { ...line, status: "informativo", pending: CIRCUIT_MINIMUM_PENDING };
  return line;
}

/** Longitud máxima de la línea para no pasar del límite de caída de su tramo. */
export function calculateMaxLength(input: MaxLengthInput): MaxLengthResult {
  const { lineType, sectionMm2 } = input;
  const breakerA = dropBreaker(input);
  const load = dropLoad(input);
  const base = reverseBase(input);
  if (breakerA !== null) base.steps.push(breakerStep(breakerA));
  const { voltageV, conductivity, maxDropV } = base;
  const isSinglePhase = lineType === "singlePhase";
  const gamma = formatCompact(conductivity);
  const S = formatCompact(sectionMm2);
  const eMax = formatNumber(maxDropV, 2);

  const inductive = inductiveFactor(load, sectionMm2);
  if (inductive !== 1 && load.powerFactor !== undefined) base.steps.push(reactanceStep(sectionMm2, load.powerFactor));
  const kxFormula = inductive !== 1 ? "kx · " : "";
  const kxValue = inductive !== 1 ? `${formatNumber(inductive, 4)} · ` : "";

  let maxLengthM: number;
  if (load.kind === "power") {
    const k = isSinglePhase ? 2 : 1;
    maxLengthM = (maxDropV * conductivity * sectionMm2 * voltageV) / (inductive * k * load.powerW);
    base.steps.push({
      title: `Longitud máxima (${isSinglePhase ? "monofásica" : "trifásica"}, a partir de la potencia)`,
      formula: isSinglePhase
        ? `L máx = e máx · γ · S · U / (${kxFormula}2 · P)`
        : inductive !== 1
          ? "L máx = e máx · γ · S · U / (kx · P)"
          : "L máx = e máx · γ · S · U / P",
      substitution: isSinglePhase
        ? `L máx = ${eMax} · ${gamma} · ${S} · ${voltageV} / (${kxValue}2 · ${formatCompact(load.powerW)})`
        : inductive !== 1
          ? `L máx = ${eMax} · ${gamma} · ${S} · ${voltageV} / (${kxValue}${formatCompact(load.powerW)})`
          : `L máx = ${eMax} · ${gamma} · ${S} · ${voltageV} / ${formatCompact(load.powerW)}`,
      result: `${formatNumber(maxLengthM, 1)} m`,
    });
  } else {
    const k = isSinglePhase ? 2 : Math.sqrt(3);
    maxLengthM = (maxDropV * conductivity * sectionMm2) / (inductive * k * load.currentA * load.powerFactor);
    base.steps.push({
      title: `Longitud máxima (${isSinglePhase ? "monofásica" : "trifásica"}, a partir de la intensidad)`,
      formula: isSinglePhase ? `L máx = e máx · γ · S / (${kxFormula}2 · I · cos φ)` : `L máx = e máx · γ · S / (${kxFormula}√3 · I · cos φ)`,
      substitution: `L máx = ${eMax} · ${gamma} · ${S} / (${kxValue}${isSinglePhase ? "2" : "1,732"} · ${formatCompact(load.currentA)} · ${formatCompact(load.powerFactor)})`,
      result: `${formatNumber(maxLengthM, 1)} m`,
    });
  }

  return {
    label: "Longitud máxima",
    value: maxLengthM,
    unit: "m",
    decimals: 1,
    status: "informativo",
    steps: base.steps,
    warnings: [
      ...(checkCircuitBreaker(input.stretch, input.circuit, breakerOrLoad(input))?.warnings ?? []),
      ...minimumWarnings(input),
      ...(breakerA !== null ? belowLoadWarnings(breakerA, lineType, input.load) : []),
      ...(load.powerFactor === undefined && needsPowerFactorForDrop(sectionMm2) ? [REACTANCE_WITHOUT_POWER_FACTOR] : []),
      ONLY_VOLTAGE_DROP,
    ],
    normativeVersion: NORMATIVE_VERSION,
    maxDropV,
    voltageV,
    conductivity,
    temperatureC: base.temperatureC,
    limitPercent: base.limit.percent,
    maxLengthM,
  };
}

/** Potencia máxima que admite la línea sin pasar del límite de caída de su tramo. */
export function calculateMaxPower(input: MaxPowerInput): MaxPowerResult {
  const { lineType, lengthM, sectionMm2, powerFactor } = input;
  const base = reverseBase(input);
  const { voltageV, conductivity, maxDropV } = base;
  const isSinglePhase = lineType === "singlePhase";
  const k = isSinglePhase ? 2 : 1;
  // Con el automático, la caída se calcula con cos φ 1: la reactancia no cuenta
  const byBreaker = input.byBreaker === true && input.stretch === "dwelling";
  const inductive = byBreaker ? 1 : reactanceFactor(sectionMm2, powerFactor);
  if (inductive !== 1) base.steps.push(reactanceStep(sectionMm2, powerFactor));
  const kxFormula = inductive !== 1 ? "kx · " : "";
  const kxValue = inductive !== 1 ? `${formatNumber(inductive, 4)} · ` : "";
  const dropPowerW = (maxDropV * conductivity * sectionMm2 * voltageV) / (inductive * k * lengthM);
  // En una vivienda manda el automático: el mayor cuya intensidad nominal, con cos φ 1, no pasa del límite
  const phases = isSinglePhase ? 1 : Math.sqrt(3);
  const dropCurrentA = dropPowerW / (phases * voltageV);
  const maxBreakerA = byBreaker ? (STANDARD_BREAKER_RATINGS_A.findLast((rating) => rating <= dropCurrentA * (1 + LIMIT_TOLERANCE)) ?? null) : null;
  // Con el circuito elegido, por él no pasa más que lo que deja su automático (ITC-BT-25, tabla 1)
  const circuitBreakerA = byBreaker && input.circuit ? dwellingCircuitSpec(input.circuit).breakerA : null;
  const limitedByCircuit = maxBreakerA !== null && circuitBreakerA !== null && circuitBreakerA < maxBreakerA;
  const appliedBreakerA = limitedByCircuit ? circuitBreakerA : maxBreakerA;
  const maxPowerW = appliedBreakerA === null ? dropPowerW : appliedBreakerA * phases * voltageV * powerFactor;
  // Intensidad de esa potencia: I = P / (U · cos φ) en monofásica y P / (√3 · U · cos φ) en trifásica
  const maxCurrentA = maxPowerW / (phases * voltageV * powerFactor);

  base.steps.push(
    {
      title: `Potencia máxima${byBreaker ? " por caída de tensión" : ""} (${isSinglePhase ? "monofásica" : "trifásica"})`,
      formula: isSinglePhase
        ? `P máx = e máx · γ · S · U / (${kxFormula}2 · L)`
        : inductive !== 1
          ? "P máx = e máx · γ · S · U / (kx · L)"
          : "P máx = e máx · γ · S · U / L",
      substitution: isSinglePhase
        ? `P máx = ${formatNumber(maxDropV, 2)} · ${formatCompact(conductivity)} · ${formatCompact(sectionMm2)} · ${voltageV} / (${kxValue}2 · ${formatCompact(lengthM)})`
        : inductive !== 1
          ? `P máx = ${formatNumber(maxDropV, 2)} · ${formatCompact(conductivity)} · ${formatCompact(sectionMm2)} · ${voltageV} / (${kxValue}${formatCompact(lengthM)})`
          : `P máx = ${formatNumber(maxDropV, 2)} · ${formatCompact(conductivity)} · ${formatCompact(sectionMm2)} · ${voltageV} / ${formatCompact(lengthM)}`,
      result: `${formatNumber(dropPowerW, 0)} W`,
    },
    ...(maxBreakerA !== null
      ? [
          {
            title: "Mayor automático con el que cumple (ITC-BT-25, apdo. 3)",
            formula: "In ≤ I máx, con cos φ = 1",
            substitution: `${maxBreakerA} A ≤ ${formatNumber(dropCurrentA, 1)} A`,
            result: `${maxBreakerA} A`,
          },
          ...(limitedByCircuit
            ? [
                {
                  title: `Automático del ${input.circuit} (ITC-BT-25, tabla 1)`,
                  formula: "El menor de los dos",
                  substitution: `mín(${maxBreakerA} A; ${circuitBreakerA} A)`,
                  result: `${circuitBreakerA} A`,
                },
              ]
            : []),
          {
            title: "Potencia que deja pasar ese automático",
            formula: isSinglePhase ? "P = U · In · cos φ" : "P = √3 · U · In · cos φ",
            substitution: `P = ${isSinglePhase ? "" : "1,732 · "}${voltageV} · ${appliedBreakerA} · ${formatCompact(powerFactor)}`,
            result: `${formatNumber(maxPowerW, 0)} W`,
          },
        ]
      : []),
    {
      title: "Intensidad que corresponde a esa potencia",
      formula: isSinglePhase ? "I = P / (U · cos φ)" : "I = P / (√3 · U · cos φ)",
      substitution: isSinglePhase
        ? `I = ${formatNumber(maxPowerW, 0)} / (${voltageV} · ${formatCompact(powerFactor)})`
        : `I = ${formatNumber(maxPowerW, 0)} / (1,732 · ${voltageV} · ${formatCompact(powerFactor)})`,
      result: `${formatNumber(maxCurrentA, 1)} A`,
    },
  );

  return {
    label: "Potencia máxima",
    value: maxPowerW,
    unit: "W",
    decimals: 0,
    status: "informativo",
    steps: base.steps,
    warnings: [
      ...minimumWarnings(input),
      ...(maxBreakerA !== null && circuitBreakerA !== null && maxBreakerA < circuitBreakerA
        ? [
            {
              code: "circuit-breaker-drop",
              message: `Con los ${circuitBreakerA} A del ${input.circuit} (ITC-BT-25, tabla 1) esta línea no cumple la caída: como mucho, ${maxBreakerA} A. Hace falta más sección o menos longitud.`,
            },
          ]
        : []),
      ...(byBreaker && maxBreakerA === null
        ? [
            {
              code: "no-breaker-complies",
              message: `En una vivienda la caída se calcula con la intensidad del automático (ITC-BT-25, apdo. 3), y con esta línea no cumple ni con uno de ${STANDARD_BREAKER_RATINGS_A[0]} A. Hace falta más sección.`,
            },
          ]
        : []),
      limitedByCircuit ? DROP_AND_CIRCUIT_BREAKER : ONLY_VOLTAGE_DROP,
    ],
    normativeVersion: NORMATIVE_VERSION,
    maxDropV,
    voltageV,
    conductivity,
    temperatureC: base.temperatureC,
    limitPercent: base.limit.percent,
    maxPowerW,
    maxCurrentA,
    maxBreakerA,
    circuitBreakerA,
  };
}
