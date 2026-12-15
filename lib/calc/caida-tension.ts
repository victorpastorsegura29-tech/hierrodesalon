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

import { z } from "zod";
import { formatCompact, formatNumber } from "@/lib/formato";
import {
  CONDUCTIVITY,
  INSULATION_MAX_TEMPERATURE,
  NOMINAL_VOLTAGE,
  STANDARD_SECTIONS_MM2,
  VOLTAGE_DROP_LIMITS,
  type InstallationStretch,
} from "@/lib/normativa/rebt";
import { NORMATIVE_VERSION } from "@/lib/normativa/version";
import type { CalcResult, CalcStep, CalcWarning, ComplianceStatus } from "./tipos";

// ---------------------------------------------------------------------------
// Datos de entrada
// ---------------------------------------------------------------------------

const positiveNumber = z.number().positive().finite();

const stretchKeys = Object.keys(VOLTAGE_DROP_LIMITS) as [InstallationStretch, ...InstallationStretch[]];

/** Validación de los datos (la misma en el navegador y en el servidor). */
export const voltageDropInputSchema = z.object({
  lineType: z.enum(["singlePhase", "threePhase"]),
  /** La carga se da como potencia activa o como intensidad con su cos φ. */
  load: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("power"), powerW: positiveNumber }),
    z.object({
      kind: z.literal("current"),
      currentA: positiveNumber,
      powerFactor: z.number().gt(0).lte(1),
    }),
  ]),
  /** Longitud de la línea en metros (solo ida). */
  lengthM: positiveNumber,
  /** Sección del conductor en mm². */
  sectionMm2: positiveNumber,
  material: z.enum(["copper", "aluminium"]),
  insulation: z.enum(["PVC", "XLPE"]),
  stretch: z.enum(stretchKeys),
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
}

// ---------------------------------------------------------------------------
// Criterios de la herramienta (no son valores normativos)
// ---------------------------------------------------------------------------

/**
 * A partir de este porcentaje del límite, el semáforo pasa a ámbar ("al
 * límite"): sigue cumpliendo, pero casi sin margen.
 */
export const NEAR_LIMIT_RATIO = 0.95;

/** Tolerancia para que un resultado justo en el límite no falle por redondeos internos. */
const LIMIT_TOLERANCE = 1e-9;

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

/** Caída de tensión en voltios para una sección dada. */
function dropVolts(input: VoltageDropInput, sectionMm2: number, conductivity: number, voltageV: number): number {
  const { lineType, load, lengthM } = input;
  if (load.kind === "power") {
    const factor = lineType === "singlePhase" ? 2 : 1;
    return (factor * lengthM * load.powerW) / (conductivity * sectionMm2 * voltageV);
  }
  const factor = lineType === "singlePhase" ? 2 : Math.sqrt(3);
  return (factor * lengthM * load.currentA * load.powerFactor) / (conductivity * sectionMm2);
}

function withinLimit(dropPercent: number, limitPercent: number): boolean {
  return dropPercent <= limitPercent * (1 + LIMIT_TOLERANCE);
}

const materialNames = { copper: "Cobre", aluminium: "Aluminio" } as const;

/**
 * Calcula la caída de tensión de una línea.
 * Los datos deben haber pasado antes por `voltageDropInputSchema`.
 */
export function calculateVoltageDrop(input: VoltageDropInput): VoltageDropResult {
  const { lineType, load, lengthM, sectionMm2, material, insulation, stretch } = input;

  const voltageV = NOMINAL_VOLTAGE[lineType];
  const temperatureC = INSULATION_MAX_TEMPERATURE[insulation];
  const conductivity = CONDUCTIVITY[material][temperatureC];
  const limit = VOLTAGE_DROP_LIMITS[stretch];

  const dropV = dropVolts(input, sectionMm2, conductivity, voltageV);
  const dropPercent = (100 * dropV) / voltageV;

  const compliant = withinLimit(dropPercent, limit.percent);
  let status: ComplianceStatus = "no-cumple";
  if (compliant) status = dropPercent >= limit.percent * NEAR_LIMIT_RATIO ? "limite" : "cumple";

  // Si no cumple: la menor sección normalizada (mayor que la actual) que sí cumple.
  let minimumSection: MinimumSection | null = null;
  if (!compliant) {
    for (const candidate of STANDARD_SECTIONS_MM2) {
      if (candidate <= sectionMm2) continue;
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

  if (load.kind === "power") {
    const P = formatCompact(load.powerW);
    steps.push({
      title: `Caída de tensión en voltios (${isSinglePhase ? "monofásica" : "trifásica"}, a partir de la potencia)`,
      formula: isSinglePhase ? "e = 2 · L · P / (γ · S · U)" : "e = L · P / (γ · S · U)",
      substitution: isSinglePhase
        ? `e = 2 · ${L} · ${P} / (${gamma} · ${S} · ${voltageV})`
        : `e = ${L} · ${P} / (${gamma} · ${S} · ${voltageV})`,
      result: `${dropText} V`,
    });
  } else {
    const I = formatCompact(load.currentA);
    const cos = formatCompact(load.powerFactor);
    steps.push({
      title: `Caída de tensión en voltios (${isSinglePhase ? "monofásica" : "trifásica"}, a partir de la intensidad)`,
      formula: isSinglePhase ? "e = 2 · L · I · cos φ / (γ · S)" : "e = √3 · L · I · cos φ / (γ · S)",
      substitution: isSinglePhase
        ? `e = 2 · ${L} · ${I} · ${cos} / (${gamma} · ${S})`
        : `e = 1,732 · ${L} · ${I} · ${cos} / (${gamma} · ${S})`,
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
  if (load.kind === "power" && load.powerW > UNUSUAL.powerW) {
    warnings.push({
      code: "power-very-high",
      message: "Más de 1.000 kW es poco habitual en baja tensión. Comprueba la potencia y su unidad (W o kW).",
    });
  }
  if (load.kind === "current") {
    if (load.currentA > UNUSUAL.currentA) {
      warnings.push({
        code: "current-very-high",
        message: "Más de 1.000 A es poco habitual en baja tensión. Revisa la intensidad.",
      });
    }
    if (load.powerFactor < UNUSUAL.powerFactor) {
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
// Solo tienen en cuenta la caída de tensión: la intensidad admisible del cable
// y la protección se comprueban aparte (E2).

export const maxLengthInputSchema = voltageDropInputSchema.omit({ lengthM: true });
export type MaxLengthInput = z.infer<typeof maxLengthInputSchema>;

export const maxPowerInputSchema = voltageDropInputSchema.omit({ load: true }).extend({
  /** Factor de potencia para dar también la intensidad máxima. */
  powerFactor: z.number().gt(0).lte(1),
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

const ONLY_VOLTAGE_DROP: CalcWarning = {
  code: "only-voltage-drop",
  message:
    "Este resultado solo cuenta la caída de tensión. Comprueba también que el cable aguanta la intensidad y que la protección es la adecuada (calculadora de sección de cable).",
};

/** Longitud máxima de la línea para no pasar del límite de caída de su tramo. */
export function calculateMaxLength(input: MaxLengthInput): MaxLengthResult {
  const { lineType, load, sectionMm2 } = input;
  const base = reverseBase(input);
  const { voltageV, conductivity, maxDropV } = base;
  const isSinglePhase = lineType === "singlePhase";
  const gamma = formatCompact(conductivity);
  const S = formatCompact(sectionMm2);
  const eMax = formatNumber(maxDropV, 2);

  let maxLengthM: number;
  if (load.kind === "power") {
    const k = isSinglePhase ? 2 : 1;
    maxLengthM = (maxDropV * conductivity * sectionMm2 * voltageV) / (k * load.powerW);
    base.steps.push({
      title: `Longitud máxima (${isSinglePhase ? "monofásica" : "trifásica"}, a partir de la potencia)`,
      formula: isSinglePhase ? "L máx = e máx · γ · S · U / (2 · P)" : "L máx = e máx · γ · S · U / P",
      substitution: isSinglePhase
        ? `L máx = ${eMax} · ${gamma} · ${S} · ${voltageV} / (2 · ${formatCompact(load.powerW)})`
        : `L máx = ${eMax} · ${gamma} · ${S} · ${voltageV} / ${formatCompact(load.powerW)}`,
      result: `${formatNumber(maxLengthM, 1)} m`,
    });
  } else {
    const k = isSinglePhase ? 2 : Math.sqrt(3);
    maxLengthM = (maxDropV * conductivity * sectionMm2) / (k * load.currentA * load.powerFactor);
    base.steps.push({
      title: `Longitud máxima (${isSinglePhase ? "monofásica" : "trifásica"}, a partir de la intensidad)`,
      formula: isSinglePhase ? "L máx = e máx · γ · S / (2 · I · cos φ)" : "L máx = e máx · γ · S / (√3 · I · cos φ)",
      substitution: `L máx = ${eMax} · ${gamma} · ${S} / (${isSinglePhase ? "2" : "1,732"} · ${formatCompact(load.currentA)} · ${formatCompact(load.powerFactor)})`,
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
    warnings: [ONLY_VOLTAGE_DROP],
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
  const maxPowerW = (maxDropV * conductivity * sectionMm2 * voltageV) / (k * lengthM);
  // Intensidad de esa potencia: I = P / (U · cos φ) en monofásica y P / (√3 · U · cos φ) en trifásica
  const maxCurrentA = maxPowerW / ((isSinglePhase ? 1 : Math.sqrt(3)) * voltageV * powerFactor);

  base.steps.push(
    {
      title: `Potencia máxima (${isSinglePhase ? "monofásica" : "trifásica"})`,
      formula: isSinglePhase ? "P máx = e máx · γ · S · U / (2 · L)" : "P máx = e máx · γ · S · U / L",
      substitution: isSinglePhase
        ? `P máx = ${formatNumber(maxDropV, 2)} · ${formatCompact(conductivity)} · ${formatCompact(sectionMm2)} · ${voltageV} / (2 · ${formatCompact(lengthM)})`
        : `P máx = ${formatNumber(maxDropV, 2)} · ${formatCompact(conductivity)} · ${formatCompact(sectionMm2)} · ${voltageV} / ${formatCompact(lengthM)}`,
      result: `${formatNumber(maxPowerW, 0)} W`,
    },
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
    warnings: [ONLY_VOLTAGE_DROP],
    normativeVersion: NORMATIVE_VERSION,
    maxDropV,
    voltageV,
    conductivity,
    temperatureC: base.temperatureC,
    limitPercent: base.limit.percent,
    maxPowerW,
    maxCurrentA,
  };
}
