// Etiquetas del cuadro eléctrico.
//
// A partir de la lista de circuitos (normalmente la que da E5) reparte los
// circuitos entre los diferenciales, ordena los aparatos en el carril y los
// parte en filas, para imprimir:
//   - la tira de etiquetas que va encima de los aparatos, a tamaño real;
//   - la leyenda del cuadro (qué protege cada aparato);
//   - la placa del instalador que pide la ITC-BT-26, apdo. 5.
//
// Aquí no hay nada de interfaz: son funciones puras, con tests en tests/etiquetas.

import { formatCompact } from "@/lib/formato";
import type { CircuitRow } from "@/lib/calc/circuitos-vivienda";
import { DWELLING_RCD, PANEL_MARKING } from "@/lib/normativa/rebt";
import type { CalcWarning } from "@/lib/calc/tipos";

// ---------------------------------------------------------------------------
// Criterios de la herramienta (no son valores normativos; se pueden cambiar)
// ---------------------------------------------------------------------------

/**
 * Ancho de un módulo del carril DIN, en mm. Es la medida que usan casi todos
 * los fabricantes (aparatos modulares de 17,5 mm o 18 mm); no sale del REBT.
 */
export const DEFAULT_MODULE_WIDTH_MM = 17.5;

/** Alto de la tira de etiquetas, en mm. Cabe en el hueco de casi todas las tapas. */
export const DEFAULT_LABEL_HEIGHT_MM = 14;

/** Módulos por fila del cuadro. 12 es el carril más corriente en viviendas. */
export const DEFAULT_ROW_MODULES = 12;

/**
 * Módulos que ocupa cada aparato. IGA y diferencial de 2 polos ocupan 2; el
 * magnetotérmico de fase y neutro (1P+N) más habitual ocupa 1, pero los hay
 * de 2 módulos. Se cambia en la página.
 */
export const DEFAULT_DEVICE_MODULES = { main: 2, rcd: 2, breaker: 1 } as const;

/** Calibre habitual de los diferenciales de una vivienda, en A (criterio, no norma). */
export const DEFAULT_RCD_RATING_A = 40;

/** Nombres cortos para que quepan en una etiqueta de un módulo. */
export const SHORT_CIRCUIT_NAMES: Record<string, string> = {
  C1: "Iluminación",
  C2: "Tomas generales",
  C3: "Cocina y horno",
  C4: "Lavadora, lavavajillas, termo",
  C5: "Tomas baño y cocina",
  C6: "Iluminación",
  C7: "Tomas generales",
  C8: "Calefacción",
  C9: "Aire acondicionado",
  C10: "Secadora",
  C11: "Domótica y seguridad",
  C12: "Tomas baño y cocina",
};

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/** Un circuito del cuadro, ya con su propio interruptor (C6 x 2 son dos). */
export interface LabelCircuit {
  /** Identificador estable para la interfaz. */
  id: string;
  /** Código que se imprime: "C1", "C6-2"... */
  code: string;
  /** Texto de la etiqueta: "Iluminación", "Dormitorios"... */
  label: string;
  /** Calibre del magnetotérmico, en A. */
  breakerA: number;
  /** Sección del conductor, en mm². */
  sectionMm2: number;
}

export type DeviceKind = "main" | "rcd" | "breaker";

/** Un aparato del carril con su etiqueta. */
export interface PanelDevice {
  key: string;
  kind: DeviceKind;
  /** Módulos que ocupa. */
  modules: number;
  /** Línea grande de la etiqueta: "IGA", "ID 1", "C3". */
  heading: string;
  /** Texto de la etiqueta: "General", "C1 a C5", "Cocina y horno". */
  title: string;
  /** Línea pequeña: "40 A", "40 A · 30 mA", "16 A · 2,5 mm²". */
  detail: string;
}

export interface RcdGroup {
  /** Número del diferencial, desde 1. */
  number: number;
  circuits: LabelCircuit[];
}

export interface PanelInput {
  circuits: LabelCircuit[];
  /** Calibre del interruptor general automático, en A. */
  mainBreakerA: number;
  /** Número de diferenciales que se quieren poner (si es menor que el mínimo, se usa el mínimo). */
  rcdCount: number;
  rcdRatingA: number;
  rcdSensitivityMa: number;
  modules: { main: number; rcd: number; breaker: number };
  /** Módulos útiles de cada fila del cuadro. */
  rowModules: number;
  /**
   * Circuitos de cada diferencial, en orden, cuando el reparto ya viene hecho
   * (del simulador de cuadros). Si no cuadra con los circuitos, se reparte a
   * partes iguales como siempre.
   */
  groupSizes?: ReadonlyArray<number>;
}

export interface PanelLayout {
  devices: PanelDevice[];
  /** Aparatos partidos por filas del cuadro, sin cortar ninguno. */
  rows: PanelDevice[][];
  groups: RcdGroup[];
  /** Diferenciales mínimos por la ITC-BT-25 (uno por cada cinco circuitos). */
  minRcdCount: number;
  totalModules: number;
  warnings: CalcWarning[];
}

// ---------------------------------------------------------------------------
// De la tabla de E5 a la lista de circuitos
// ---------------------------------------------------------------------------

/**
 * Convierte la tabla de circuitos de E5 en circuitos sueltos: si hay dos C6,
 * salen "C6-1" y "C6-2", cada uno con su magnetotérmico.
 */
export function circuitsFromDwellingTable(
  rows: ReadonlyArray<
    Pick<CircuitRow, "code" | "count" | "breakerA" | "sectionMm2">
  >,
): LabelCircuit[] {
  const result: LabelCircuit[] = [];
  for (const row of rows) {
    for (let index = 1; index <= row.count; index++) {
      const code = row.count > 1 ? `${row.code}-${index}` : row.code;
      result.push({
        id: code,
        code,
        label: SHORT_CIRCUIT_NAMES[row.code] ?? row.code,
        breakerA: row.breakerA,
        sectionMm2: row.sectionMm2,
      });
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Reparto entre diferenciales
// ---------------------------------------------------------------------------

/** Diferenciales mínimos: uno por cada cinco circuitos (ITC-BT-25, apdos. 2.1 y 2.3). */
export function minimumRcdCount(circuitCount: number): number {
  return Math.max(1, Math.ceil(circuitCount / DWELLING_RCD.circuitsPerRcd));
}

/**
 * Reparte los circuitos, en orden, entre `rcdCount` diferenciales lo más
 * igualados posible (7 circuitos en 2 diferenciales: 4 y 3).
 */
export function splitIntoRcdGroups(
  circuits: ReadonlyArray<LabelCircuit>,
  rcdCount: number,
  sizes?: ReadonlyArray<number>,
): RcdGroup[] {
  if (sizes && validGroupSizes(sizes, circuits.length)) {
    let from = 0;
    return sizes.map((size, index) => {
      const group = { number: index + 1, circuits: circuits.slice(from, from + size) };
      from += size;
      return group;
    });
  }
  const count = Math.max(1, Math.floor(rcdCount));
  const base = Math.floor(circuits.length / count);
  const extra = circuits.length % count;
  const groups: RcdGroup[] = [];
  let start = 0;
  for (let number = 1; number <= count; number++) {
    const size = base + (number <= extra ? 1 : 0);
    groups.push({ number, circuits: circuits.slice(start, start + size) });
    start += size;
  }
  return groups;
}

/** El reparto dado vale: tamaños enteros, ninguno negativo y entre todos suman los circuitos. */
export function validGroupSizes(
  sizes: ReadonlyArray<number>,
  circuitCount: number,
): boolean {
  return (
    sizes.length > 0 &&
    sizes.every((size) => Number.isInteger(size) && size >= 0) &&
    sizes.reduce((sum, size) => sum + size, 0) === circuitCount
  );
}

/** "C1 a C5", "C1, C2", "C3" o "Sin circuitos". */
export function describeRange(circuits: ReadonlyArray<LabelCircuit>): string {
  if (circuits.length === 0) return "Sin circuitos";
  if (circuits.length <= 2)
    return circuits.map((circuit) => circuit.code).join(", ");
  return `${circuits[0].code} a ${circuits[circuits.length - 1].code}`;
}

// ---------------------------------------------------------------------------
// Carril y filas
// ---------------------------------------------------------------------------

/** Parte los aparatos en filas de `rowModules` módulos sin cortar ninguno. */
export function splitIntoRows(
  devices: ReadonlyArray<PanelDevice>,
  rowModules: number,
): PanelDevice[][] {
  const rows: PanelDevice[][] = [];
  let current: PanelDevice[] = [];
  let used = 0;
  for (const device of devices) {
    if (current.length > 0 && used + device.modules > rowModules) {
      rows.push(current);
      current = [];
      used = 0;
    }
    current.push(device);
    used += device.modules;
  }
  if (current.length > 0) rows.push(current);
  return rows;
}

/** Ordena el cuadro: IGA, y detrás cada diferencial seguido de sus magnetotérmicos. */
export function buildPanelLayout(input: PanelInput): PanelLayout {
  const minRcdCount = minimumRcdCount(input.circuits.length);
  // Con el reparto ya hecho (del simulador de cuadros) se respeta tal cual
  const given =
    input.groupSizes &&
    validGroupSizes(input.groupSizes, input.circuits.length)
      ? input.groupSizes
      : undefined;
  const rcdCount = given
    ? given.length
    : Math.max(minRcdCount, Math.floor(input.rcdCount));
  const groups = splitIntoRcdGroups(input.circuits, rcdCount, given);
  const warnings: CalcWarning[] = [];

  const devices: PanelDevice[] = [
    {
      key: "iga",
      kind: "main",
      modules: input.modules.main,
      heading: "IGA",
      title: "General",
      detail: `${formatCompact(input.mainBreakerA)} A`,
    },
  ];

  for (const group of groups) {
    devices.push({
      key: `id-${group.number}`,
      kind: "rcd",
      modules: input.modules.rcd,
      heading: rcdCount > 1 ? `ID ${group.number}` : "ID",
      title: describeRange(group.circuits),
      detail: `${formatCompact(input.rcdRatingA)} A · ${formatCompact(input.rcdSensitivityMa)} mA`,
    });
    for (const circuit of group.circuits) {
      devices.push({
        key: `pia-${circuit.id}`,
        kind: "breaker",
        modules: input.modules.breaker,
        heading: circuit.code,
        title: circuit.label.trim() || circuit.code,
        detail: `${formatCompact(circuit.breakerA)} A · ${formatCompact(circuit.sectionMm2)} mm²`,
      });
    }
  }

  const rowModules = Math.max(1, Math.floor(input.rowModules));
  const rows = splitIntoRows(devices, rowModules);
  const totalModules = devices.reduce((sum, device) => sum + device.modules, 0);

  // ----- Avisos (no bloquean) -----
  if (input.circuits.length === 0) {
    warnings.push({
      code: "no-circuits",
      message: "No hay circuitos: solo se imprimen el IGA y el diferencial.",
    });
  }
  if (!given && Math.floor(input.rcdCount) < minRcdCount) {
    warnings.push({
      code: "rcd-raised",
      message: `Con ${input.circuits.length} circuitos hacen falta al menos ${minRcdCount} diferenciales (uno por cada ${DWELLING_RCD.circuitsPerRcd}, ITC-BT-25). Se han puesto ${minRcdCount}.`,
    });
  }
  if (devices.some((device) => device.modules > rowModules)) {
    warnings.push({
      code: "device-wider-than-row",
      message:
        "Hay un aparato más ancho que la fila del cuadro. Revisa los módulos por fila.",
    });
  }
  const breakerAboveMain = input.circuits.filter(
    (circuit) => circuit.breakerA > input.mainBreakerA,
  );
  if (breakerAboveMain.length > 0) {
    warnings.push({
      code: "breaker-above-main",
      message: `${breakerAboveMain.map((circuit) => circuit.code).join(", ")} tiene un magnetotérmico mayor que el IGA (${formatCompact(input.mainBreakerA)} A). Revisa los calibres.`,
    });
  }
  const codes = input.circuits.map((circuit) => circuit.code.trim());
  const repeated = [
    ...new Set(
      codes.filter((code, index) => code && codes.indexOf(code) !== index),
    ),
  ];
  if (repeated.length > 0) {
    warnings.push({
      code: "repeated-code",
      message: `Hay códigos repetidos: ${repeated.join(", ")}. Cada etiqueta debería ser única.`,
    });
  }

  return { devices, rows, groups, minRcdCount, totalModules, warnings };
}

// ---------------------------------------------------------------------------
// Placa del instalador (ITC-BT-26, apdo. 5)
// ---------------------------------------------------------------------------

export interface InstallerPlateInput {
  /** Nombre o marca comercial del instalador. */
  installer: string;
  /** Número de instalador o de empresa instaladora (opcional, no lo pide la ITC). */
  registration: string;
  /** Fecha de la instalación, AAAA-MM-DD. */
  date: string;
  mainBreakerA: number;
}

export interface InstallerPlate {
  lines: { label: string; value: string }[];
  /** Faltan datos que pide la ITC-BT-26. */
  missing: string[];
  reference: string;
}

/** Fecha AAAA-MM-DD a DD/MM/AAAA. Si no es una fecha válida, la devuelve tal cual. */
export function formatPlateDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  return match ? `${match[3]}/${match[2]}/${match[1]}` : date.trim();
}

/** Datos de la placa: nombre o marca, fecha e intensidad del IGA (ITC-BT-26, apdo. 5). */
export function buildInstallerPlate(
  input: InstallerPlateInput,
): InstallerPlate {
  const missing: string[] = [];
  if (!input.installer.trim())
    missing.push("el nombre o la marca comercial del instalador");
  if (!input.date.trim()) missing.push("la fecha de la instalación");

  const lines = [
    { label: "Instalador", value: input.installer.trim() || "—" },
    ...(input.registration.trim()
      ? [{ label: "N.º de instalador", value: input.registration.trim() }]
      : []),
    {
      label: "Fecha de la instalación",
      value: input.date.trim() ? formatPlateDate(input.date) : "—",
    },
    {
      label: "Interruptor general automático",
      value: `${formatCompact(input.mainBreakerA)} A`,
    },
  ];
  return { lines, missing, reference: PANEL_MARKING.installerPlate.reference };
}
