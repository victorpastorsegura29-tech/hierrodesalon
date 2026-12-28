// Cuándo le toca a cada instalación la inspección de un organismo de control.
// Función pura: recibe la instalación y devuelve el plazo con su motivo.

import {
  COMMON_AREAS_INSPECTION_YEARS,
  COMMON_AREAS_MIN_POWER_KW,
  CONDITIONAL_FIX_MONTHS,
  INSTALLATION_KINDS,
  PARKING_MIN_SPACES,
  PERIODIC_INSPECTION_YEARS,
} from "@/lib/normativa/itc-bt-05";
import { addMonths, addYears } from "./fechas";
import type { Inspection, Installation } from "./tipos";

/** Dato que falta para poder decidir o fechar la inspección. */
export type MissingData = "potencia" | "plazas" | "fecha";

export interface InitialInspectionCheck {
  /** null si falta un dato para decidirlo. */
  required: boolean | null;
  reason: string;
  missing: MissingData | null;
}

/** ¿Precisó inspección inicial? (ITC-BT-05, apartado 4.1). */
export function initialInspection(installation: Pick<Installation, "kind" | "powerKw" | "parkingSpaces" | "initialOverride">): InitialInspectionCheck {
  if (installation.initialOverride === "si") {
    return { required: true, reason: "Marcada a mano: pasó inspección inicial.", missing: null };
  }
  if (installation.initialOverride === "no") {
    return { required: false, reason: "Marcada a mano: no necesitó inspección inicial.", missing: null };
  }

  const rule = INSTALLATION_KINDS[installation.kind].initial;
  if (!rule) {
    return { required: false, reason: "Este tipo de instalación no está en la lista del apartado 4.1 de la ITC-BT-05.", missing: null };
  }

  const letter = `ITC-BT-05, 4.1.${rule.letter}`;

  if (installation.kind === "aparcamiento") {
    if (installation.parkingSpaces === null) {
      return { required: null, reason: `Falta el número de plazas: desde ${PARKING_MIN_SPACES} plazas necesita inspección (${letter}).`, missing: "plazas" };
    }
    const required = installation.parkingSpaces >= PARKING_MIN_SPACES;
    return {
      required,
      reason: required
        ? `Aparcamiento de ${installation.parkingSpaces} plazas: local con riesgo de incendio de clase I (${letter}).`
        : `Aparcamiento de menos de ${PARKING_MIN_SPACES} plazas: queda fuera de la inspección (${letter}).`,
      missing: null,
    };
  }

  if (rule.minPowerKw !== null) {
    if (installation.powerKw === null) {
      return { required: null, reason: `Falta la potencia: necesita inspección si supera ${rule.minPowerKw} kW (${letter}).`, missing: "potencia" };
    }
    const required = installation.powerKw > rule.minPowerKw;
    return {
      required,
      reason: required
        ? `${rule.text} (${letter}).`
        : `No supera ${rule.minPowerKw} kW, así que no necesita inspección (${letter}).`,
      missing: null,
    };
  }

  return { required: true, reason: `${rule.text} (${letter}).`, missing: null };
}

export interface PeriodicInspectionPlan {
  /** Cada cuántos años, o null si no tiene inspecciones periódicas. */
  everyYears: number | null;
  reason: string;
  /** Fecha desde la que se cuenta el plazo (última inspección o certificado). */
  baseDate: string | null;
  baseLabel: string | null;
  /** Fecha límite de la próxima inspección. */
  nextDue: string | null;
  /** Último resultado y, si fue condicionada, el plazo para corregir. */
  last: Inspection | null;
  fixDeadline: string | null;
  /** Fecha de la última inspección si salió negativa: hasta que se anote otra, está sin corregir. */
  failedOn: string | null;
  missing: MissingData | null;
}

/** Última inspección por fecha; si hay varias el mismo día, la última anotada. */
export function lastInspection(inspections: ReadonlyArray<Inspection>): Inspection | null {
  let last: Inspection | null = null;
  for (const inspection of inspections) {
    if (!last || inspection.date >= last.date) last = inspection;
  }
  return last;
}

/** Inspecciones periódicas (ITC-BT-05, apartado 4.2). */
export function periodicInspection(installation: Installation): PeriodicInspectionPlan {
  const initial = initialInspection(installation);
  const last = lastInspection(installation.inspections);
  const fixDeadline = last?.result === "condicionada" ? addMonths(last.date, CONDITIONAL_FIX_MONTHS) : null;

  const failedOn = last?.result === "negativa" ? last.date : null;

  let everyYears: number | null = null;
  let reason: string;
  let missing: MissingData | null = initial.missing;

  if (initial.required) {
    everyYears = PERIODIC_INSPECTION_YEARS;
    reason = `Cada ${PERIODIC_INSPECTION_YEARS} años porque precisó inspección inicial (ITC-BT-05, 4.2).`;
  } else if (installation.kind === "zonas-comunes") {
    if (installation.powerKw === null) {
      reason = `Falta la potencia total del edificio: si supera ${COMMON_AREAS_MIN_POWER_KW} kW, inspección cada ${COMMON_AREAS_INSPECTION_YEARS} años (ITC-BT-05, 4.2).`;
      missing = "potencia";
    } else if (installation.powerKw > COMMON_AREAS_MIN_POWER_KW) {
      everyYears = COMMON_AREAS_INSPECTION_YEARS;
      reason = `Cada ${COMMON_AREAS_INSPECTION_YEARS} años: zonas comunes de un edificio de viviendas de más de ${COMMON_AREAS_MIN_POWER_KW} kW (ITC-BT-05, 4.2).`;
    } else {
      reason = `Edificio de ${COMMON_AREAS_MIN_POWER_KW} kW o menos: sin inspecciones periódicas obligatorias (ITC-BT-05, 4.2).`;
    }
  } else if (initial.required === null) {
    reason = initial.reason;
  } else {
    reason = "Sin inspecciones periódicas obligatorias.";
  }

  if (everyYears === null) {
    return { everyYears, reason, baseDate: null, baseLabel: null, nextDue: null, last, fixDeadline, failedOn, missing };
  }

  // Con una negativa no empieza a contar el plazo siguiente: primero hay que corregir y volver a pasarla
  if (failedOn) return { everyYears, reason, baseDate: null, baseLabel: null, nextDue: null, last, fixDeadline, failedOn, missing: null };

  // El plazo se cuenta desde la última inspección; si no hay ninguna anotada,
  // desde el certificado (la inspección inicial va justo antes de tramitarlo).
  const baseDate = last?.date ?? installation.certificateDate;
  const baseLabel = last ? "la última inspección" : installation.certificateDate ? "el certificado" : null;
  if (!baseDate) {
    return { everyYears, reason, baseDate: null, baseLabel: null, nextDue: null, last, fixDeadline, failedOn, missing: "fecha" };
  }
  return { everyYears, reason, baseDate, baseLabel, nextDue: addYears(baseDate, everyYears), last, fixDeadline, failedOn, missing: null };
}
