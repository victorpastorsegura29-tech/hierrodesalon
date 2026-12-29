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
import { assignDwellingRcds, CONFLICTIVE_DWELLING_CODES } from "@/lib/calc/reparto-diferenciales";
import { EV_MIN_SECTION_MM2, REFERENCE_STATION_BREAKER_A } from "@/lib/normativa/itc-bt-52";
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
  C13: "Recarga de coche",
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
  /**
   * Va detrás en el carril, pero cuelga de un diferencial de antes: su número
   * de grupo, o 0 si no se sabe cuál. Solo cuenta con el reparto ya hecho.
   */
  hostRcd?: number;
  /** Aparatos de mando que van detrás de él en el carril (telerruptor, automático de escalera...). */
  controls?: LabelControl[];
}

/** Aparato de mando del carril: lleva etiqueta, pero no protege ningún circuito. */
export interface LabelControl {
  /** Código que se imprime: «TL1». */
  code: string;
  /** Qué es: «Telerruptor». */
  label: string;
  modules: number;
}

export type DeviceKind = "main" | "rcd" | "breaker" | "control";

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
  /** Número del grupo en el carril, desde 1. */
  number: number;
  circuits: LabelCircuit[];
  /** Lo que se imprime en su diferencial: «ID», «ID 2», «ID VE»; `null` si cuelgan de otro que va antes. */
  heading: string | null;
  /** Diferencial solo para la recarga de coche. */
  ev: boolean;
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

/**
 * Circuitos de una vivienda en el orden del carril y cuántos lleva cada
 * diferencial, con el mismo reparto que /cuadro y la memoria: los que más
 * hacen saltar el diferencial (lavadora, calefacción, aire y secadora) juntos
 * en el último. La recarga de coche (C13), si la hay, va sola en el suyo
 * (ITC-BT-52), con el calibre y la sección de partida de /cuadro.
 */
export function dwellingLabelPanel(
  rows: Parameters<typeof circuitsFromDwellingTable>[0],
  evCharging: boolean,
): { circuits: LabelCircuit[]; groupSizes: number[] } {
  const list = circuitsFromDwellingTable(rows);
  const ids = Array.from({ length: minimumRcdCount(list.length) }, (_, index) =>
    String(index + 1),
  );
  // Solo cuenta si es de los conflictivos; los demás (también C6, C7 y C12) van por turnos
  const codes = list.map(
    (circuit) =>
      CONFLICTIVE_DWELLING_CODES.find((code) => code === circuit.code) ?? null,
  );
  const rcdOf = assignDwellingRcds(codes, ids);
  const groups = ids.map((id) => list.filter((_, index) => rcdOf[index] === id));
  if (evCharging) {
    groups.push([
      {
        id: "C13",
        code: "C13",
        label: SHORT_CIRCUIT_NAMES.C13,
        breakerA: REFERENCE_STATION_BREAKER_A,
        sectionMm2: EV_MIN_SECTION_MM2.copper,
      },
    ]);
  }
  return {
    circuits: groups.flat(),
    groupSizes: groups.map((group) => group.length),
  };
}

// ---------------------------------------------------------------------------
// Reparto entre diferenciales
// ---------------------------------------------------------------------------

/** Diferenciales mínimos: uno por cada cinco circuitos (ITC-BT-25, apdos. 2.1 y 2.3). */
export function minimumRcdCount(circuitCount: number): number {
  return Math.max(1, Math.ceil(circuitCount / DWELLING_RCD.circuitsPerRcd));
}

/** El circuito de recarga de coche: C13, o C13-1, C13-2... si hay varios. */
export function isEvCircuit(circuit: Pick<LabelCircuit, "code">): boolean {
  const code = parseCode(circuit.code);
  return code?.prefix === "C" && Math.floor(code.order / 1000) === 13;
}

/** Diferenciales de un reparto: los grupos que no cuelgan de otro que va antes. */
export function ownRcdCount(circuits: ReadonlyArray<LabelCircuit>, groupSizes: ReadonlyArray<number>): number {
  return splitIntoRcdGroups(circuits, groupSizes.length, groupSizes).filter((group) => group.heading !== null).length;
}

/** Código para un circuito nuevo: el primero libre desde el número que toca. El C13 no, que es el de la recarga. */
export function nextCircuitCode(circuits: ReadonlyArray<LabelCircuit>): string {
  const used = new Set(circuits.map((circuit) => circuit.code.trim().toUpperCase()));
  let number = circuits.length + 1;
  while (number === 13 || used.has(`C${number}`)) number++;
  return `C${number}`;
}

/** Pone a cada grupo el nombre de su diferencial, con los mismos números que en /cuadro. */
function nameGroups(groups: ReadonlyArray<LabelCircuit[]>): RcdGroup[] {
  const hung = groups.map((circuits) => circuits.length > 0 && circuits.every((circuit) => circuit.hostRcd !== undefined));
  const many = hung.filter((value) => !value).length > 1;
  let number = 0;
  return groups.map((circuits, index) => {
    const ev = !hung[index] && circuits.length > 0 && circuits.every(isEvCircuit);
    const heading = hung[index] ? null : ev && many ? "ID VE" : many ? `ID ${++number}` : "ID";
    return { number: index + 1, circuits, heading, ev };
  });
}

/**
 * Reparte los circuitos, en orden, entre `rcdCount` diferenciales lo más
 * igualados posible (7 circuitos en 2 diferenciales: 4 y 3). El de la recarga
 * de coche va siempre solo en el suyo, el último (ITC-BT-25, apdo. 2.3).
 */
export function splitIntoRcdGroups(
  circuits: ReadonlyArray<LabelCircuit>,
  rcdCount: number,
  sizes?: ReadonlyArray<number>,
): RcdGroup[] {
  if (sizes && validGroupSizes(sizes, circuits.length)) {
    let from = 0;
    return nameGroups(
      sizes.map((size) => {
        const group = circuits.slice(from, from + size);
        from += size;
        return group;
      }),
    );
  }
  // Al repartir otra vez, cada circuito cuelga del diferencial que le toque ahora
  const list = circuits.map((circuit) => ({ ...circuit, hostRcd: undefined }));
  const ev = list.filter(isEvCircuit);
  const rest = list.filter((circuit) => !isEvCircuit(circuit));
  const count = Math.max(ev.length && !rest.length ? 0 : 1, Math.floor(rcdCount) - ev.length);
  const base = Math.floor(rest.length / count);
  const extra = rest.length % count;
  const groups: LabelCircuit[][] = [];
  let start = 0;
  for (let number = 1; number <= count; number++) {
    const size = base + (number <= extra ? 1 : 0);
    groups.push(rest.slice(start, start + size));
    start += size;
  }
  return nameGroups([...groups, ...ev.map((circuit) => [circuit])]);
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

/** Letras, número y subnúmero de un código: «C6-2» y «C6.2» son C, 6 y 2. */
function parseCode(code: string): { prefix: string; order: number } | null {
  const match = /^([A-Za-z]+)\s?(\d{1,4})(?:[.-](\d{1,3}))?$/.exec(code.trim());
  if (!match) return null;
  return {
    prefix: match[1].toUpperCase(),
    order: Number(match[2]) * 1000 + Number(match[3] ?? 0),
  };
}

/**
 * Qué circuitos cuelgan de un diferencial: "C1 a C5", "C1, C2", "C3" o "Sin
 * circuitos". Solo se escribe «de X a Y» si en el cuadro no hay otro circuito
 * por medio que cuelgue de otro diferencial: con C4 en el segundo, el primero
 * es "C1 a C3, C5" y no "C1 a C5".
 */
export function describeRange(
  circuits: ReadonlyArray<LabelCircuit>,
  all: ReadonlyArray<LabelCircuit> = circuits,
): string {
  if (circuits.length === 0) return "Sin circuitos";
  if (circuits.length <= 2)
    return circuits.map((circuit) => circuit.code).join(", ");
  const own = new Set(circuits.map((circuit) => circuit.id));
  const others = all.flatMap((circuit) =>
    own.has(circuit.id) ? [] : (parseCode(circuit.code) ?? []),
  );
  const between = (from: LabelCircuit, to: LabelCircuit): boolean => {
    const a = parseCode(from.code);
    const b = parseCode(to.code);
    // Con nombres sueltos («Cocina») no hay orden que seguir: se escriben uno a uno
    if (!a || !b || a.prefix !== b.prefix || b.order <= a.order) return true;
    return others.some(
      (code) =>
        code.prefix === a.prefix && code.order > a.order && code.order < b.order,
    );
  };
  const runs: LabelCircuit[][] = [];
  for (const circuit of circuits) {
    const run = runs[runs.length - 1];
    if (run && !between(run[run.length - 1], circuit)) run.push(circuit);
    else runs.push([circuit]);
  }
  return runs
    .map((run) =>
      run.length <= 2
        ? run.map((circuit) => circuit.code).join(", ")
        : `${run[0].code} a ${run[run.length - 1].code}`,
    )
    .join(", ");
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

/** Circuitos que cuelgan del diferencial de un grupo: los suyos y los que van detrás en el carril. */
export function circuitsOfRcd(group: RcdGroup, groups: ReadonlyArray<RcdGroup>): LabelCircuit[] {
  return [...group.circuits, ...groups.flatMap((other) => (other.heading === null ? other.circuits.filter((circuit) => circuit.hostRcd === group.number) : []))];
}

/** Ordena el cuadro: IGA, y detrás cada diferencial seguido de sus magnetotérmicos. */
export function buildPanelLayout(input: PanelInput): PanelLayout {
  // Uno por cada cinco circuitos y, aparte, uno para cada circuito de recarga
  const evCount = input.circuits.filter(isEvCircuit).length;
  const restCount = input.circuits.length - evCount;
  const minRcdCount = (evCount && !restCount ? 0 : minimumRcdCount(restCount)) + evCount;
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
    if (group.heading !== null) {
      devices.push({
        key: `id-${group.number}`,
        kind: "rcd",
        modules: input.modules.rcd,
        heading: group.heading,
        title: describeRange(circuitsOfRcd(group, groups), input.circuits),
        detail: `${formatCompact(input.rcdRatingA)} A · ${formatCompact(input.rcdSensitivityMa)} mA${group.ev ? " · clase A" : ""}`,
      });
    }
    for (const circuit of group.circuits) {
      devices.push({
        key: `pia-${circuit.id}`,
        kind: "breaker",
        modules: input.modules.breaker,
        heading: circuit.code,
        title: circuit.label.trim() || circuit.code,
        detail: `${formatCompact(circuit.breakerA)} A · ${formatCompact(circuit.sectionMm2)} mm²`,
      });
      for (const control of circuit.controls ?? []) {
        devices.push({ key: `mando-${circuit.id}-${control.code}`, kind: "control", modules: control.modules, heading: control.code, title: control.label, detail: "" });
      }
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
      message: `Con ${input.circuits.length} circuitos hacen falta al menos ${minRcdCount} diferenciales (uno por cada ${DWELLING_RCD.circuitsPerRcd}${evCount && restCount ? " y uno solo para la recarga de coche" : ""}, ITC-BT-25). Se han puesto ${minRcdCount}.`,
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
