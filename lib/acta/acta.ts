// Acta de pruebas de una instalación: aislamiento, continuidad de los
// conductores de protección, resistencia de tierra y diferenciales.
// Se rellena en el móvil en la obra, se guarda en el dispositivo, se
// descarga en PDF y pasa sola a las verificaciones del expediente de
// /documentos (certificado y memoria).
// Aquí no hay interfaz: tipos, validación, comprobaciones y almacén.

import { z } from "zod";
import { parseItems, shortList, shortText as text } from "@/lib/dispositivo/lista";
import type { Dossier, Verification } from "@/lib/documentos/tipos";
import { formatCompact } from "@/lib/formato";
import { photosSchema } from "@/lib/fotos/fotos";
import { BT19_INSULATION_RESISTANCE } from "@/lib/normativa/itc-bt-19";
import { RCD_MAX_TRIP_TIME_MS, RCD_TRIP_CURRENT_RANGE } from "@/lib/normativa/pruebas";
import { TOUCH_VOLTAGE_LIMIT_V } from "@/lib/normativa/rebt";

// ---------------------------------------------------------------------------
// Datos
// ---------------------------------------------------------------------------

const nullableNumber = z.number().finite().nonnegative().nullable();

/** Lo que cabe en un acta: lo que pase se quita al leerla, así que la página no deja añadir más. */
export const MAX_CIRCUITS = 100;
export const MAX_RCDS = 40;

export const circuitTestSchema = z.object({
  id: z.string().min(1).max(40),
  /** Nombre del circuito o tramo: "C1 Iluminación", "Derivación individual". */
  name: text(120),
  /** Resistencia de aislamiento medida, en MΩ. */
  insulationMohm: nullableNumber,
  /** Continuidad del conductor de protección: correcta, mal o sin medir. */
  continuity: z.enum(["ok", "fail", "pending"]).default("pending"),
});
export type CircuitTest = z.infer<typeof circuitTestSchema>;

export const rcdTestSchema = z.object({
  id: z.string().min(1).max(40),
  name: text(120),
  /** Sensibilidad asignada IΔn, en mA. */
  sensitivityMa: nullableNumber,
  /** Tiempo de disparo medido con 1 × IΔn, en ms. */
  tripTimeMs: nullableNumber,
  /** Corriente a la que dispara en la prueba en rampa, en mA. */
  tripCurrentMa: nullableNumber,
  /** Botón de prueba: dispara, no dispara o sin probar. */
  testButton: z.enum(["ok", "fail", "pending"]).default("pending"),
});
export type RcdTest = z.infer<typeof rcdTestSchema>;

/** Índice de la fila de la tabla 3 de la ITC-BT-19 que se aplica. */
export const insulationClassSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);

export const testReportSchema = z.object({
  id: z.string().min(1).max(40),
  /** Obra: titular o nombre corto. */
  title: text(200),
  address: text(300),
  /** Instalación de la agenda de la que salió, si se eligió. */
  installationId: z.string().max(40).nullable().default(null),
  /** Proyecto de la cuenta al que pertenece, si pertenece a alguno. */
  projectId: z.string().max(80).nullable().default(null),
  /** Fecha de las pruebas, AAAA-MM-DD. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  tester: text(200),
  /** Aparato de medida: marca, modelo y número de serie. */
  instrument: text(200),
  insulationClass: insulationClassSchema.default(1),
  /** Local o emplazamiento conductor (tensión de contacto de 24 V). */
  conductiveLocation: z.boolean().default(false),
  circuits: shortList(circuitTestSchema, MAX_CIRCUITS),
  earthOhm: nullableNumber,
  rcds: shortList(rcdTestSchema, MAX_RCDS),
  notes: text(2000),
  /** Fichas de las fotos; las imágenes están en IndexedDB (lib/fotos). */
  photos: photosSchema,
  updatedAt: z.string().max(40),
});
export type TestReport = z.infer<typeof testReportSchema>;

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Quién mide y con qué aparato, de la última acta en que se escribió: casi siempre son los mismos. */
export function lastMeasurer(reports: ReadonlyArray<TestReport>): Pick<TestReport, "tester" | "instrument"> | null {
  let latest: TestReport | null = null;
  for (const report of reports) {
    if (report.tester.trim() === "" && report.instrument.trim() === "") continue;
    if (!latest || report.updatedAt > latest.updatedAt) latest = report;
  }
  return latest ? { tester: latest.tester, instrument: latest.instrument } : null;
}

/**
 * Acta en blanco con los circuitos y el diferencial típicos de una vivienda.
 * Con `previous`, el técnico y el aparato de medida de la última acta.
 */
export function emptyReport(today: string, previous: Pick<TestReport, "tester" | "instrument"> | null = null): TestReport {
  const circuit = (name: string): CircuitTest => ({ id: newId("c"), name, insulationMohm: null, continuity: "pending" });
  return {
    id: newId("acta"),
    title: "",
    address: "",
    installationId: null,
    projectId: null,
    date: today,
    tester: previous?.tester ?? "",
    instrument: previous?.instrument ?? "",
    insulationClass: 1,
    conductiveLocation: false,
    circuits: [
      circuit("Derivación individual"),
      circuit("C1 Iluminación"),
      circuit("C2 Tomas de uso general"),
      circuit("C3 Cocina y horno"),
      circuit("C4 Lavadora, lavavajillas y termo"),
      circuit("C5 Baño y cocina"),
    ],
    earthOhm: null,
    rcds: [{ id: newId("d"), name: "Diferencial 1", sensitivityMa: 30, tripTimeMs: null, tripCurrentMa: null, testButton: "pending" }],
    notes: "",
    photos: [],
    updatedAt: new Date(0).toISOString(),
  };
}

/** Obra y dirección con las que un expediente pone nombre a su acta. */
function dossierHeading(dossier: Dossier): { title: string; address: string } {
  const { holder, site } = dossier;
  const town = [site.postalCode.trim(), site.town.trim()].filter(Boolean).join(" ");
  return {
    title: (holder.name.trim() || site.use.trim() || dossier.plan?.unitName || "").slice(0, 200),
    address: [site.address.trim(), town].filter(Boolean).join(", ").slice(0, 300),
  };
}

/** Tramos del acta de un expediente: la derivación individual y cada circuito, con su nombre del esquema. */
function dossierCircuitNames(dossier: Dossier): string[] {
  const names = dossier.circuits.map((circuit) => [circuit.code.trim(), circuit.name.trim()].filter(Boolean).join(" ") || "Circuito");
  return ["Derivación individual", ...names].slice(0, MAX_CIRCUITS);
}

/**
 * Acta nueva con los tramos y diferenciales de un expediente de /documentos
 * (los que salieron del plano, si salió de un plano): en la obra solo queda
 * apuntar lo medido. El aparato de medida y quien prueba se copian del acta
 * anterior (`previous`), porque suelen ser los mismos.
 */
export function reportFromDossier(
  dossier: Dossier,
  today: string,
  now: string,
  options: { previous?: TestReport | null; projectId?: string | null; installationId?: string | null } = {},
): TestReport {
  const { title, address } = dossierHeading(dossier);
  const { board } = dossier;
  const circuits: CircuitTest[] = dossierCircuitNames(dossier).map((name) => ({ id: newId("c"), name: name.slice(0, 120), insulationMohm: null, continuity: "pending" }));
  const rcds: RcdTest[] = [];
  if (board.mainRcd.present) {
    rcds.push({ id: newId("d"), name: "Diferencial general", sensitivityMa: board.mainRcd.sensitivityMa, tripTimeMs: null, tripCurrentMa: null, testButton: "pending" });
  }
  board.rcds.forEach((rcd, index) => {
    // Qué circuitos cuelgan de él, para saber cuál es en el cuadro
    const codes = dossier.circuits.filter((circuit) => circuit.rcdId === rcd.id).map((circuit) => circuit.code.trim()).filter(Boolean);
    const name = `Diferencial ${index + 1}${codes.length > 0 ? ` (${codes.join(", ")})` : ""}`;
    rcds.push({ id: newId("d"), name: name.slice(0, 120), sensitivityMa: rcd.sensitivityMa, tripTimeMs: null, tripCurrentMa: null, testButton: "pending" });
  });
  const previous = options.previous ?? null;
  return {
    id: newId("acta"),
    title,
    address,
    installationId: options.installationId ?? null,
    projectId: options.projectId ?? null,
    date: today,
    tester: (dossier.installer.installerName.trim() || previous?.tester || "").slice(0, 200),
    instrument: previous?.instrument ?? "",
    insulationClass: 1,
    conductiveLocation: dossier.link.earth.conductiveLocation,
    circuits,
    earthOhm: null,
    rcds: rcds.slice(0, MAX_RCDS),
    notes: "",
    photos: [],
    // Ya tiene contenido: se guarda al abrirla
    updatedAt: now,
  };
}

/**
 * Acta que ya se hizo desde este expediente (misma obra, misma dirección y
 * mismos tramos), para abrirla en vez de hacer otra igual. `null` si no hay.
 */
export function findReportForDossier(list: ReadonlyArray<TestReport>, dossier: Dossier): TestReport | null {
  const { title, address } = dossierHeading(dossier);
  const names = dossierCircuitNames(dossier).join("\n");
  return list.find((report) => report.title === title && report.address === address && report.circuits.map((circuit) => circuit.name).join("\n") === names) ?? null;
}

// ---------------------------------------------------------------------------
// Comprobaciones
// ---------------------------------------------------------------------------

export type TestStatus = "cumple" | "no-cumple" | "pendiente";

export interface TestCheck {
  /** Qué se comprueba: "Aislamiento · C1 Iluminación". */
  subject: string;
  status: TestStatus;
  message: string;
  reference: string;
  /** Casilla de la que sale: `<id del circuito o diferencial>:<dato>`, o «tierra». */
  field?: string;
  /** `true` si el límite viene de una norma no leída (VERIFICAR). */
  unverified?: boolean;
}

export interface ReportEvaluation {
  checks: TestCheck[];
  status: TestStatus;
  minInsulationMohm: number;
  testVoltageV: number;
  touchVoltageV: number;
  /** Mayor IΔn de los diferenciales, en mA. */
  worstSensitivityMa: number | null;
  /** Resistencia de tierra máxima para que RA · IΔn ≤ U, en Ω. */
  maxEarthOhm: number | null;
}

/**
 * Escribe la medida y su límite con los decimales que hagan falta para que se
 * vea cuál es mayor: 0,499 frente a 0,5 no puede salir «0,5 < 0,5».
 */
function comparedValues(value: number, valueDecimals: number, limit: number, limitDecimals: number): [string, string] {
  const rounded = (number: number, decimals: number) => Number(number.toFixed(decimals));
  let extra = 0;
  while (extra < 6 && Math.sign(rounded(value, valueDecimals + extra) - rounded(limit, limitDecimals + extra)) !== Math.sign(value - limit)) extra += 1;
  return [formatCompact(value, valueDecimals + extra), formatCompact(limit, limitDecimals + extra)];
}

export function evaluateReport(report: TestReport): ReportEvaluation {
  const insulation = BT19_INSULATION_RESISTANCE[report.insulationClass];
  const touchVoltageV = report.conductiveLocation ? TOUCH_VOLTAGE_LIMIT_V.conductive : TOUCH_VOLTAGE_LIMIT_V.normal;
  const checks: TestCheck[] = [];

  // Un acta sin ningún circuito no ha comprobado nada: no puede dar «cumple»
  if (report.circuits.length === 0) {
    checks.push({ subject: "Circuitos", status: "pendiente", message: "No hay ningún circuito en el acta.", reference: "ITC-BT-19, apdo. 2.9" });
  }
  for (const circuit of report.circuits) {
    const name = circuit.name || "Circuito sin nombre";
    if (circuit.insulationMohm === null) {
      checks.push({ subject: `Aislamiento · ${name}`, status: "pendiente", message: "Sin medir.", reference: "ITC-BT-19, apdo. 2.9" });
    } else {
      const ok = circuit.insulationMohm >= insulation.minMegaohm;
      const [measured, minimum] = comparedValues(circuit.insulationMohm, 2, insulation.minMegaohm, 3);
      checks.push({
        subject: `Aislamiento · ${name}`,
        status: ok ? "cumple" : "no-cumple",
        message: `${measured} MΩ ${ok ? "≥" : "<"} ${minimum} MΩ (ensayo a ${insulation.testVoltageV} V c.c.)`,
        field: `${circuit.id}:aislamiento`,
        reference: "ITC-BT-19, apdo. 2.9, tabla 3",
      });
    }
    checks.push({
      subject: `Continuidad del conductor de protección · ${name}`,
      status: circuit.continuity === "ok" ? "cumple" : circuit.continuity === "fail" ? "no-cumple" : "pendiente",
      message: circuit.continuity === "ok" ? "Correcta." : circuit.continuity === "fail" ? "Sin continuidad." : "Sin comprobar.",
      reference: "ITC-BT-18 e ITC-BT-19",
    });
  }

  const sensitivities = report.rcds.map((rcd) => rcd.sensitivityMa).filter((value): value is number => value !== null && value > 0);
  const worstSensitivityMa = sensitivities.length > 0 ? Math.max(...sensitivities) : null;
  const maxEarthOhm = worstSensitivityMa !== null ? touchVoltageV / (worstSensitivityMa / 1000) : null;
  /** Diferenciales sin su sensibilidad: puede ser mayor que las demás, así que la tierra no se puede dar por buena. */
  const unknownRcds = report.rcds.filter((rcd) => rcd.sensitivityMa === null || rcd.sensitivityMa <= 0).map((rcd) => rcd.name || "Diferencial");

  if (report.earthOhm === null) {
    checks.push({ subject: "Resistencia de tierra", status: "pendiente", message: "Sin medir.", reference: "ITC-BT-24, apdo. 4.1.2" });
  } else if (maxEarthOhm === null || worstSensitivityMa === null) {
    checks.push({
      subject: "Resistencia de tierra",
      status: "pendiente",
      message: `${formatCompact(report.earthOhm, 1)} Ω medidos. Falta la sensibilidad del diferencial para compararla.`,
      reference: "ITC-BT-24, apdo. 4.1.2",
    });
  } else if (unknownRcds.length > 0 && report.earthOhm <= maxEarthOhm) {
    checks.push({
      subject: "Resistencia de tierra",
      status: "pendiente",
      message: `${formatCompact(report.earthOhm, 1)} Ω medidos. Falta la sensibilidad de ${unknownRcds.join(", ")} para compararla.`,
      reference: "ITC-BT-24, apdo. 4.1.2",
    });
  } else {
    const ok = report.earthOhm <= maxEarthOhm;
    const [measured, maximum] = comparedValues(report.earthOhm, 1, maxEarthOhm, 0);
    checks.push({
      subject: "Resistencia de tierra",
      status: ok ? "cumple" : "no-cumple",
      message: `${measured} Ω ${ok ? "≤" : ">"} ${maximum} Ω (RA · IΔn ≤ ${touchVoltageV} V con ${formatCompact(worstSensitivityMa)} mA)`,
      field: "tierra",
      reference: "ITC-BT-24, apdo. 4.1.2 e ITC-BT-18, apdo. 9",
    });
  }

  for (const rcd of report.rcds) {
    const name = rcd.name || "Diferencial";
    if (rcd.tripTimeMs === null) {
      checks.push({ subject: `Tiempo de disparo · ${name}`, status: "pendiente", message: "Sin medir.", reference: "UNE-EN 61008-1", unverified: true });
    } else if (rcd.tripTimeMs <= 0) {
      // Ningún diferencial salta en 0 ms: la casilla se rellenó sin medir
      checks.push({ subject: `Tiempo de disparo · ${name}`, status: "pendiente", message: "0 ms no es una medida: apunta lo que marcó el comprobador.", reference: "UNE-EN 61008-1", unverified: true });
    } else {
      const ok = rcd.tripTimeMs <= RCD_MAX_TRIP_TIME_MS;
      checks.push({
        subject: `Tiempo de disparo · ${name}`,
        status: ok ? "cumple" : "no-cumple",
        message: `${formatCompact(rcd.tripTimeMs)} ms ${ok ? "≤" : ">"} ${RCD_MAX_TRIP_TIME_MS} ms con 1 × IΔn`,
        field: `${rcd.id}:tiempo`,
        reference: "UNE-EN 61008-1 / 61009-1 (valor pendiente de comprobar)",
        unverified: true,
      });
    }
    if (rcd.tripCurrentMa !== null && rcd.sensitivityMa !== null && rcd.sensitivityMa > 0) {
      const low = rcd.sensitivityMa * RCD_TRIP_CURRENT_RANGE.minRatio;
      const high = rcd.sensitivityMa * RCD_TRIP_CURRENT_RANGE.maxRatio;
      // Con 0,5 × IΔn o menos no debe saltar: justo en la mitad ya no cumple
      const ok = rcd.tripCurrentMa > low && rcd.tripCurrentMa <= high;
      checks.push({
        subject: `Corriente de disparo · ${name}`,
        status: ok ? "cumple" : "no-cumple",
        message: ok
          ? `${formatCompact(rcd.tripCurrentMa, 1)} mA, dentro de ${formatCompact(low, 1)}–${formatCompact(high, 1)} mA`
          : rcd.tripCurrentMa <= low
            ? `${comparedValues(rcd.tripCurrentMa, 1, low, 1)[0]} mA: con ${formatCompact(low, 1)} mA o menos no debe saltar`
            : `${comparedValues(rcd.tripCurrentMa, 1, high, 1).join(" mA > ")} mA`,
        field: `${rcd.id}:corriente`,
        reference: "UNE-EN 61008-1 / 61009-1 (valor pendiente de comprobar)",
        unverified: true,
      });
    }
    checks.push({
      subject: `Botón de prueba · ${name}`,
      status: rcd.testButton === "ok" ? "cumple" : rcd.testButton === "fail" ? "no-cumple" : "pendiente",
      message: rcd.testButton === "ok" ? "Dispara." : rcd.testButton === "fail" ? "No dispara." : "Sin probar.",
      reference: "ITC-BT-24",
    });
  }

  const status: TestStatus = checks.some((check) => check.status === "no-cumple")
    ? "no-cumple"
    : checks.some((check) => check.status === "pendiente")
      ? "pendiente"
      : "cumple";

  return {
    checks,
    status,
    minInsulationMohm: insulation.minMegaohm,
    testVoltageV: insulation.testVoltageV,
    touchVoltageV,
    worstSensitivityMa,
    maxEarthOhm,
  };
}

/**
 * Lo que pasa a las verificaciones del expediente (certificado y memoria):
 * el aislamiento más bajo medido, la tierra, si todos los diferenciales y
 * todas las continuidades están bien, y una nota con la fecha del acta. Van
 * también los límites con los que las ha juzgado el acta: una medida que aquí
 * no cumple no puede salir «cumple» en la memoria.
 */
export function reportToVerification(report: TestReport, current: Verification): Verification {
  const evaluation = evaluateReport(report);
  const measured = report.circuits.map((circuit) => circuit.insulationMohm).filter((value): value is number => value !== null);
  const rcdChecks = evaluation.checks.filter((check) => /^(Tiempo de disparo|Corriente de disparo|Botón de prueba)/.test(check.subject));
  const continuity = report.circuits.map((circuit) => circuit.continuity);
  const date = report.date.split("-").reverse().join("/");
  const note = `Acta de pruebas del ${date}${report.instrument ? ` con ${report.instrument}` : ""}.`;
  return {
    ...current,
    insulationMohm: measured.length > 0 ? Math.min(...measured) : current.insulationMohm,
    earthResistanceOhm: report.earthOhm ?? current.earthResistanceOhm,
    rcdTripOk: report.rcds.length > 0 && rcdChecks.length > 0 && rcdChecks.every((check) => check.status === "cumple"),
    continuityOk: continuity.length > 0 && continuity.every((value) => value === "ok"),
    notes: current.notes.includes(note) ? current.notes : [current.notes.trim(), note].filter(Boolean).join("\n").slice(0, 2000),
    reportLimits: {
      insulationMohm: evaluation.minInsulationMohm,
      earthOhm: report.earthOhm !== null ? evaluation.maxEarthOhm : null,
      unmeasuredCircuits: measured.length > 0 ? report.circuits.length - measured.length : 0,
    },
  };
}

/** Lo que el acta deja sin cumplir o sin probar, en frases para la lista «Revisa» de la memoria. */
export function reportIssues(report: TestReport): string[] {
  const { checks } = evaluateReport(report);
  const list = (status: TestStatus) => checks.filter((check) => check.status === status).map((check) => check.subject);
  const sentence = (subjects: string[], text: string) =>
    subjects.length === 0 ? [] : [`${text}: ${subjects.slice(0, 6).join("; ")}${subjects.length > 6 ? ` y ${subjects.length - 6} más` : ""}.`];
  return [...sentence(list("no-cumple"), "En el acta de pruebas no cumple"), ...sentence(list("pendiente"), "En el acta de pruebas falta por probar")];
}

// ---------------------------------------------------------------------------
// Almacén: actas guardadas y la que se manda a /documentos
// ---------------------------------------------------------------------------

export const REPORTS_STORAGE_KEY = "instalacalc:actas:v1";
/** Acta que /documentos debe aplicar al abrirse (se borra al aplicarla). */
export const REPORT_TO_DOSSIER_KEY = "instalacalc:actas:al-expediente";

export function parseReports(raw: string | null): TestReport[] {
  return parseItems(raw, testReportSchema);
}

export function parseReport(raw: string | null): TestReport | null {
  if (!raw) return null;
  try {
    const parsed = testReportSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Guarda o sustituye un acta, la más reciente primero. Nunca quita otra para hacer sitio. */
export function upsertReport(list: TestReport[], report: TestReport): TestReport[] {
  return [report, ...list.filter((item) => item.id !== report.id)];
}
