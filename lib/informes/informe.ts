// Informe PDF de una calculadora: lo que lleva y el resumen que se guarda
// para el código de verificación. Sin interfaz: la página recoge los datos y
// lib/informes/pdf.ts dibuja el PDF.
//
// Contenido (según la especificación de InstalaCalc):
//  1. Membrete de la empresa (logo con Pro o documentos sueltos) y número de informe y fecha.
//  2. Datos de la obra: cliente, dirección y referencia (todo opcional).
//  3. Objeto del cálculo y normativa aplicada.
//  4. Tabla de datos de entrada con sus unidades.
//  5. Desarrollo del cálculo: fórmula, valores sustituidos y resultados intermedios.
//  6. Resultado y conclusión (CUMPLE / NO CUMPLE) con el límite comparado.
//  7. Observaciones del instalador.
//  8. Pie: aviso de responsabilidad, «Hecho con InstalaCalc» (plan gratuito),
//     página y código de verificación con su QR.

import type { CalcStep, ComplianceStatus } from "@/lib/calc/tipos";
import type { ReportSummary } from "./verificacion";

/** Una fila de los datos de entrada; `heading` es el título de un grupo de casillas. */
export type ReportInput =
  | { kind: "value"; label: string; value: string; unit: string }
  | { kind: "heading"; label: string };

/** Título de los datos que van después de un grupo y no son de ninguno. */
export const OTHER_INPUTS_HEADING = "Otros datos";

/** Tabla de detalle de la calculadora (circuitos, tomas, comprobaciones...). */
export interface ReportTable {
  caption: string;
  headers: string[];
  rows: string[][];
}

/** Datos de la obra que escribe el instalador antes de descargar (todo opcional). */
export interface ReportObra {
  client: string;
  address: string;
  reference: string;
}

export interface CalcReport {
  calculator: {
    /** Código interno (E1, T3...). */
    code: string;
    /** Nombre de la calculadora: «Caída de tensión». */
    title: string;
    /** Qué calcula, en una línea. */
    description: string;
    /** «REBT · ITC-BT-19». */
    norm: string;
    /** «/electricidad/caida-de-tension». */
    path: string;
  };
  /** Fecha y hora del informe. */
  date: Date;
  obra: ReportObra;
  notes: string;
  inputs: ReportInput[];
  result: {
    label: string;
    valueText: string;
    unit: string;
    status: ComplianceStatus;
    /** Lo que falta por comprobar, si todo lo demás cumple (`CalcResult.pending`). */
    pending?: string;
    limit: { valueText: string; unit: string; label: string; reference: string } | null;
  };
  secondary: Array<{ label: string; value: string }>;
  steps: CalcStep[];
  warnings: string[];
  tables: ReportTable[];
  normativeVersion: string;
  /** Parte de la dirección que vuelve a abrir la calculadora con estos datos. */
  reopen: string | null;
}

/** Texto de la conclusión en el PDF y en /verificar. */
export const STATUS_TEXT: Record<ComplianceStatus, string> = {
  cumple: "CUMPLE",
  limite: "CUMPLE, AL LÍMITE",
  "no-cumple": "NO CUMPLE",
  informativo: "RESULTADO INFORMATIVO",
};

/** El texto de arriba, contando lo que le quede por comprobar al resultado. */
export const verdictText = (result: { status: ComplianceStatus; pending?: string }): string =>
  result.pending ? "CUMPLE, FALTA UN DATO" : STATUS_TEXT[result.status];

/** Número tal como sale impreso («1.234,5») o `null` si el texto no es un número. */
function printedNumber(text: string): number | null {
  const match = /^-?\d{1,3}(\.\d{3})*(,\d+)?$|^-?\d+(,\d+)?$/.exec(text.trim());
  return match ? Number(match[0].replaceAll(".", "").replace(",", ".")) : null;
}

/** Explicación corta de la conclusión, bajo el recuadro de color. */
export function conclusionText(report: Pick<CalcReport, "result">): string {
  const { result } = report;
  const value = `${result.valueText} ${result.unit}`.trim();
  if (result.pending) {
    const within = result.limit ? `, dentro del límite de ${`${result.limit.valueText} ${result.limit.unit}`.trim()} (${result.limit.reference})` : "";
    return `${result.label}: ${value}${within}. Cumple las comprobaciones hechas en el desarrollo del cálculo. Falta comprobar ${result.pending}.`;
  }
  if (!result.limit) {
    switch (result.status) {
      case "cumple":
        return `${result.label}: ${value}. Cumple las comprobaciones de la norma del desarrollo del cálculo.`;
      case "limite":
        return `${result.label}: ${value}. Cumple las comprobaciones de la norma del desarrollo del cálculo, pero muy cerca del límite.`;
      case "no-cumple":
        return `${result.label}: ${value}. No cumple alguna de las comprobaciones de la norma del desarrollo del cálculo.`;
      case "informativo":
        return `${result.label}: ${value}. Este cálculo no tiene un límite de la norma con el que comparar.`;
    }
  }
  const limit = `${result.limit.valueText} ${result.limit.unit}`.trim();
  // El estado puede venir de otra comprobación (la intensidad del cable, un requisito), no de este límite
  const amount = printedNumber(result.valueText);
  const maximum = printedNumber(result.limit.valueText);
  const known = amount !== null && maximum !== null;
  if (known && amount <= maximum && result.status === "no-cumple") {
    return `${result.label}: ${value}, dentro del límite de ${limit} (${result.limit.reference}), pero no cumple otra de las comprobaciones de la norma del desarrollo del cálculo.`;
  }
  if (known && amount < maximum * 0.9 && result.status === "limite") {
    return `${result.label}: ${value}, dentro del límite de ${limit} (${result.limit.reference}), pero hay otra comprobación que mirar en el desarrollo del cálculo.`;
  }
  switch (result.status) {
    case "cumple":
      return `${result.label}: ${value}, dentro del límite de ${limit} (${result.limit.reference}).`;
    case "limite":
      return `${result.label}: ${value}, dentro del límite de ${limit} (${result.limit.reference}) pero muy cerca de él.`;
    case "no-cumple":
      return `${result.label}: ${value}, por encima del límite de ${limit} (${result.limit.reference}).`;
    case "informativo":
      return `${result.label}: ${value}. Referencia: ${limit} (${result.limit.reference}).`;
  }
}

/** La misma conclusión, a partir del resumen guardado (página /verificar). */
export function summaryConclusion(summary: ReportSummary): string {
  const { result } = summary;
  return conclusionText({
    result: {
      label: result.label,
      valueText: result.value,
      unit: result.unit,
      status: result.status,
      pending: result.pending,
      limit: result.limit
        ? { valueText: result.limit.value, unit: result.limit.unit, label: result.limit.label, reference: result.limit.reference }
        : null,
    },
  });
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Datos de entrada que admite el resumen guardado (`summarySchema`). */
const MAX_INPUTS = 80;

/**
 * Datos de entrada del resumen: sin los títulos de grupo, así que cada dato
 * lleva delante el suyo («1. Planta 3 · Pérdida de derivación») para que no
 * se confundan los que se repiten.
 */
function summaryInputs(inputs: ReportInput[]): ReportSummary["inputs"] {
  const rows: ReportSummary["inputs"] = [];
  let group = "";
  for (const input of inputs) {
    if (input.kind === "heading") {
      group = input.label === OTHER_INPUTS_HEADING ? "" : input.label;
      continue;
    }
    const label = group ? `${group} · ${input.label}` : input.label;
    rows.push([clip(label, 160), clip(input.value, 200), clip(input.unit, 24)]);
  }
  if (rows.length <= MAX_INPUTS) return rows;
  // La última fila dice cuántos se quedan fuera: si no, /verificar parecería tenerlos todos
  const kept = rows.slice(0, MAX_INPUTS - 1);
  return [...kept, ["Datos que solo están en el PDF", `${rows.length - kept.length} más: aquí caben los ${kept.length} primeros`, ""]];
}

/**
 * Resumen para el código de verificación: lo técnico del informe, sin el
 * cliente, la dirección de la obra ni las observaciones.
 */
export function reportSummary(report: CalcReport): ReportSummary {
  return {
    v: 1,
    title: clip(report.calculator.title, 120),
    norm: clip(report.calculator.norm, 120),
    path: report.calculator.path,
    date: report.date.toISOString(),
    inputs: summaryInputs(report.inputs),
    result: {
      label: clip(report.result.label, 160),
      value: clip(report.result.valueText, 60),
      unit: clip(report.result.unit, 24),
      status: report.result.status,
      ...(report.result.pending ? { pending: clip(report.result.pending, 120) } : {}),
      limit: report.result.limit
        ? {
            value: clip(report.result.limit.valueText, 60),
            unit: clip(report.result.limit.unit, 24),
            label: clip(report.result.limit.label, 160),
            reference: clip(report.result.limit.reference, 160),
          }
        : null,
    },
    secondary: report.secondary.slice(0, 40).map((item) => [clip(item.label, 160), clip(item.value, 200)]),
    warnings: report.warnings.slice(0, 20).map((warning) => clip(warning, 400)),
    normativeVersion: clip(report.normativeVersion, 40),
    reopen: report.reopen && report.reopen.length <= 1500 && /^[A-Za-z0-9\-._~%=&+,;:]*$/.test(report.reopen) ? report.reopen : null,
  };
}

/** Nombre del archivo: «informe-caida-de-tension-2026-12-17.pdf». */
export function reportFileName(report: Pick<CalcReport, "calculator" | "date">): string {
  const slug = report.calculator.path.split("/").filter(Boolean).pop() ?? "calculo";
  // La misma hora que la fecha de dentro del PDF; «sv-SE» escribe AAAA-MM-DD
  const day = report.date.toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
  return `informe-${slug}-${day}.pdf`;
}
