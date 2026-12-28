// Niveles de señal de la TDT en las tomas de un edificio y elección del
// derivador de cada planta.
//
//   Nivel en toma = nivel de salida de la cabecera − atenuaciones del camino
//
//   Camino hasta una toma:
//     · repartidor de cabecera, si alimenta plantas por encima y por debajo
//     · cable: bajante hasta su planta + dispersión hasta el PAU + red interior
//     · paso por los derivadores de las plantas anteriores
//     · derivación del derivador de su planta
//     · PAU con su distribuidor, y la toma
//
// Es la misma cuenta que la calculadora de niveles de señal (T1), hecha sola
// sobre la red leída en el plano y para cada toma dibujada. Se calcula a la
// frecuencia más baja y a la más alta de la banda de la TDT; la banda de
// satélite no se calcula.
//
// El margen admisible en toma es de norma (/lib/normativa/ict.ts). Las
// pérdidas de las piezas son de catálogo (teleco-catalogo.ts) y se pueden
// cambiar: por eso esto no va en el análisis del plano, sino aparte, para que
// cambiar un valor no obligue a leer el plano otra vez.

import { LIMIT_TOLERANCE } from "@/lib/calc/comun";
import { NEAR_EDGE_DB } from "@/lib/calc/niveles-senal";
import type { CalcWarning, ComplianceStatus } from "@/lib/calc/tipos";
import { formatCompact, formatNumber } from "@/lib/formato";
import { RTV_DEFAULT_FREQUENCIES_MHZ, RTV_OUTLET_LEVEL_DBUV } from "@/lib/normativa/ict";
import { RTV_HEADEND } from "@/lib/normativa/ict-rtv";
import type { TelecomModel } from "./teleco";
import { PAU_DISTRIBUTOR_LOSS_DB, RTV_CATALOG_DEFAULTS, TAP_CATALOG, pauLossDb, tapsWithOutputs, type TapModel } from "./teleco-catalogo";
import type { NetworkLevel } from "./teleco-red";

// ---------------------------------------------------------------------------
// Ajustes
// ---------------------------------------------------------------------------

export interface RtvSettings {
  /** Nivel de salida de la cabecera, en dBµV. `null`: lo propone la herramienta. */
  headLevelDbuv: number | null;
  /** Frecuencias de cálculo, en MHz. */
  frequenciesMhz: { low: number; high: number };
  /** Atenuación del cable a cada frecuencia, en dB cada 100 m. */
  cableDbPer100m: { low: number; high: number };
  /** Pérdida de la toma, en dB. */
  outletDb: number;
  /** Pérdida del repartidor de dos salidas de la cabecera, en dB. */
  splitter2Db: number;
  /** Derivadores disponibles. */
  taps: TapModel[];
  /** Pérdida del PAU con distribuidor según sus salidas, en dB. */
  pauLossDb: Record<number, number>;
  /** Derivador elegido a mano en una planta: su pérdida de derivación, por identificador de nivel. */
  tapChoice: Record<string, number>;
}

/**
 * Lo que vale de unos ajustes al abrir otro edificio: las pérdidas del
 * material, que son las del instalador. El nivel de cabecera puesto a mano y
 * los derivadores elegidos planta a planta son de un edificio y no se llevan.
 */
export function settingsForAnotherBuilding(settings: RtvSettings): RtvSettings {
  return { ...settings, headLevelDbuv: null, tapChoice: {} };
}

export const DEFAULT_RTV_SETTINGS: RtvSettings = {
  headLevelDbuv: null,
  frequenciesMhz: { ...RTV_DEFAULT_FREQUENCIES_MHZ },
  cableDbPer100m: { ...RTV_CATALOG_DEFAULTS.cableDbPer100m },
  outletDb: RTV_CATALOG_DEFAULTS.outletDb,
  splitter2Db: RTV_CATALOG_DEFAULTS.splitter2Db,
  taps: TAP_CATALOG.map((tap) => ({ ...tap })),
  pauLossDb: { ...PAU_DISTRIBUTOR_LOSS_DB },
  tapChoice: {},
};

/** El nivel de cabecera propuesto se redondea a este paso, en dB. */
const HEAD_STEP_DB = 0.5;

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------

export type Band = "low" | "high";

/** Derivador de una planta: el elegido y los que había para elegir. */
export interface LevelTap {
  levelId: string;
  outputs: number;
  tapDb: number;
  throughDb: number;
  /** `true` si lo ha fijado el instalador. */
  manual: boolean;
  /** Pérdidas de derivación disponibles con esas salidas, de más a menos. */
  options: number[];
}

/** Desglose del camino hasta una toma, a una frecuencia. */
export interface OutletPath {
  cableM: number;
  cableDb: number;
  splitterDb: number;
  throughDb: number;
  tapDb: number;
  pauDb: number;
  outletDb: number;
  totalDb: number;
}

export interface OutletLevel {
  unitKey: string;
  /** Copia de la unidad (planta tipo), desde 0. */
  copy: number;
  levelId: string;
  /** Punto del plano, o `null` si la unidad no tiene tomas de RTV dibujadas y se da el nivel a la salida del distribuidor. */
  pointId: number | null;
  floorKey: string;
  roomName: string;
  /** Metros de cable desde el PAU. */
  interiorM: number;
  lossDb: Record<Band, number>;
  levelDbuv: Record<Band, number>;
  status: ComplianceStatus;
}

export interface UnitLevels {
  unitKey: string;
  copy: number;
  levelId: string;
  /** Pérdida del PAU con su distribuidor. */
  pauDb: number;
  distributorOutputs: number;
  outlets: OutletLevel[];
  /** Nivel más bajo y más alto entre sus tomas y las dos frecuencias. */
  lowestDbuv: number;
  highestDbuv: number;
  status: ComplianceStatus;
}

/** Una toma a una frecuencia (para señalar la mejor y la peor). */
export interface ExtremeOutlet {
  outlet: OutletLevel;
  band: Band;
  levelDbuv: number;
}

export interface RtvLevels {
  taps: LevelTap[];
  units: UnitLevels[];
  /** Tomas calculadas (con las copias de las plantas tipo) y cuántas son tomas dibujadas. */
  outlets: number;
  drawnOutlets: number;
  /** Pérdida del camino más corto y del más largo, en dB. */
  minLossDb: number;
  maxLossDb: number;
  /** Diferencia entre la toma con más nivel y la que menos, en dB. */
  spreadDb: number;
  /** Niveles de cabecera que dejan todas las tomas dentro del margen (ya con el máximo de salida de la norma). */
  window: { minDbuv: number; maxDbuv: number };
  /** `true` si existe un nivel de cabecera que deja todas las tomas dentro del margen. */
  feasible: boolean;
  headLevelDbuv: number;
  /** `true` si el nivel de cabecera lo ha propuesto la herramienta. */
  headAuto: boolean;
  worst: ExtremeOutlet | null;
  best: ExtremeOutlet | null;
  /** Margen admisible en toma, en dBµV. */
  range: { min: number; max: number };
  status: ComplianceStatus;
  warnings: CalcWarning[];
}

// ---------------------------------------------------------------------------
// Cálculo
// ---------------------------------------------------------------------------

function statusOf(levels: number[], range: { min: number; max: number }): ComplianceStatus {
  const lowest = Math.min(...levels);
  const highest = Math.max(...levels);
  if (lowest < range.min - LIMIT_TOLERANCE || highest > range.max + LIMIT_TOLERANCE) return "no-cumple";
  if (lowest < range.min + NEAR_EDGE_DB || highest > range.max - NEAR_EDGE_DB) return "limite";
  return "cumple";
}

/** Toma (o salida de distribuidor) con lo que no depende de los derivadores. */
interface OutletDraft {
  unitKey: string;
  copy: number;
  levelId: string;
  pointId: number | null;
  floorKey: string;
  roomName: string;
  interiorM: number;
  /** Metros de cable de la cabecera a la toma. */
  cableM: number;
  pauDb: number;
  outletDb: number;
}

/**
 * Elige el derivador de cada planta para que las tomas queden lo más parejas
 * posible. Primero se prueba, planta a planta, el que más estrecha la
 * diferencia entre el camino con más pérdida y el de menos, hasta que ningún
 * cambio suelto mejora. En edificios altos puede hacer falta cambiar varios a
 * la vez: lo busca `evenestTaps`, y su elección se queda si es más pareja.
 * A igual diferencia, gana la red con menos pérdida.
 */
function chooseTaps(
  levels: NetworkLevel[],
  options: TapModel[][],
  fixed: Array<number | null>,
  /** Pérdida sin derivadores del camino más largo y del más corto de cada planta. */
  bounds: Array<{ high: number; low: number } | null>,
): number[] {
  const count = levels.length;
  /** Plantas anteriores de la misma rama (las que el cable atraviesa antes de llegar). */
  const before = levels.map((level) => levels.flatMap((other, at) => (other.branch === level.branch && other.order < level.order ? [at] : [])));
  const score = (choice: number[]): [number, number] => {
    let max = -Infinity;
    let min = Infinity;
    for (let index = 0; index < count; index++) {
      const bound = bounds[index];
      if (!bound) continue;
      let through = 0;
      for (const at of before[index]) through += options[at][choice[at]].throughDb;
      const tap = options[index][choice[index]].tapDb;
      max = Math.max(max, bound.high + through + tap);
      min = Math.min(min, bound.low + through + tap);
    }
    return [max - min, max];
  };
  const better = (a: [number, number], b: [number, number]) => a[0] < b[0] - 1e-9 || (Math.abs(a[0] - b[0]) <= 1e-9 && a[1] < b[1] - 1e-9);
  const descend = (start: number[]): { choice: number[]; score: [number, number] } => {
    const choice = [...start];
    let best = score(choice);
    for (let sweep = 0; sweep < 40; sweep++) {
      let changed = false;
      for (let index = 0; index < count; index++) {
        if (fixed[index] !== null) continue;
        let kept = choice[index];
        for (let option = 0; option < options[index].length; option++) {
          if (option === kept) continue;
          choice[index] = option;
          const candidate = score(choice);
          if (better(candidate, best)) {
            best = candidate;
            kept = option;
            changed = true;
          }
        }
        choice[index] = kept;
      }
      if (!changed) break;
    }
    return { choice, score: best };
  };

  // Dos puntos de partida: todos con la mayor pérdida de derivación y todos con la menor.
  const starts = [0, 1].map((end) => levels.map((_, index) => (fixed[index] !== null ? fixed[index]! : end === 0 ? 0 : options[index].length - 1)));
  const results = starts.map(descend);
  let found = better(results[1].score, results[0].score) ? results[1] : results[0];
  for (;;) {
    const evener = evenestTaps(levels, options, fixed, bounds, found.score[0]);
    if (!evener) return found.choice;
    const next = { choice: evener, score: score(evener) };
    if (next.score[0] > found.score[0] - 1e-6) return found.choice;
    found = next;
  }
}

/**
 * Una elección con menos diferencia que `spreadDb`, o `null` si no la hay.
 *
 * Con un mínimo de pérdida para todas las tomas ya puesto, lo que queda por
 * saber de las plantas anteriores es cuánto se ha perdido de paso: basta
 * guardar, para cada pérdida de paso, el camino cuyo máximo es menor. Ese
 * mínimo se va subiendo; subirlo nunca baja el máximo, así que se salta de una
 * vez hasta donde la diferencia pueda mejorar.
 */
function evenestTaps(levels: NetworkLevel[], options: TapModel[][], fixed: Array<number | null>, bounds: Array<{ high: number; low: number } | null>, spreadDb: number): number[] | null {
  interface Path {
    throughDb: number;
    min: number;
    max: number;
    option: number;
    previous: Path | null;
  }
  const branches = [...new Set(levels.map((level) => level.branch))].map((branch) => levels.flatMap((level, index) => (level.branch === branch ? [index] : [])).sort((a, b) => levels[a].order - levels[b].order));
  const allowed = options.map((list, index) => list.flatMap((_, option) => (fixed[index] === null || fixed[index] === option ? [option] : [])));
  /** De los caminos de una rama con todas las tomas entre `floor` y `ceiling`, el de menor máximo. */
  const narrowest = (branch: number[], floor: number, ceiling: number): Path | null => {
    let paths = new Map<number, Path>([[0, { throughDb: 0, min: Infinity, max: -Infinity, option: -1, previous: null }]]);
    for (const index of branch) {
      const bound = bounds[index];
      const next = new Map<number, Path>();
      for (const path of paths.values()) {
        for (const option of allowed[index]) {
          const tap = options[index][option];
          let { min, max } = path;
          if (bound) {
            const low = bound.low + path.throughDb + tap.tapDb;
            const high = bound.high + path.throughDb + tap.tapDb;
            if (low < floor || high > ceiling) continue;
            min = Math.min(min, low);
            max = Math.max(max, high);
          }
          const throughDb = path.throughDb + tap.throughDb;
          // Las pérdidas de catálogo van a la décima: a la centésima no se juntan dos distintas
          const key = Math.round(throughDb * 100);
          const known = next.get(key);
          if (!known || max < known.max || (max === known.max && min > known.min)) next.set(key, { throughDb, min, max, option, previous: path });
        }
      }
      paths = next;
    }
    let best: Path | null = null;
    for (const path of paths.values()) if (!best || path.max < best.max || (path.max === best.max && path.min > best.min)) best = path;
    return best;
  };

  // El mínimo no puede pasar de lo que da la primera planta con usuarios de cada rama con su mayor derivación
  const first = branches.flatMap((branch) => {
    const index = branch[0];
    const bound = bounds[index];
    return bound ? [{ least: bound.low + Math.min(...allowed[index].map((option) => options[index][option].tapDb)), most: bound.low + Math.max(...allowed[index].map((option) => options[index][option].tapDb)) }] : [];
  });
  if (first.length !== branches.length) return null;
  const highestFloor = Math.min(...first.map((item) => item.most));
  const STEP_DB = 2;
  let floor = Math.min(...first.map((item) => item.least)) - spreadDb;
  while (floor <= highestFloor + 1e-9) {
    const found = branches.map((branch) => narrowest(branch, floor - 1e-9, floor + spreadDb + STEP_DB));
    if (found.some((path) => path === null)) {
      floor += STEP_DB;
      continue;
    }
    const max = Math.max(...found.map((path) => path!.max));
    const min = Math.min(...found.map((path) => path!.min));
    if (max - min < spreadDb - 1e-6) {
      const choice = levels.map(() => 0);
      branches.forEach((branch, at) => {
        let path = found[at];
        for (let position = branch.length - 1; position >= 0 && path; position--) {
          choice[branch[position]] = path.option;
          path = path.previous;
        }
      });
      return choice;
    }
    floor = Math.max(min + 1e-6, max - spreadDb);
  }
  return null;
}

/**
 * Niveles de señal de la TDT en todas las tomas de RTV del edificio.
 * `null` si el edificio no tiene red (no es un edificio o no hay vertical) o no hay ningún usuario.
 */
export function calculateRtvLevels(model: TelecomModel, settings: RtvSettings = DEFAULT_RTV_SETTINGS): RtvLevels | null {
  const network = model.network;
  if (!network || network.levels.length === 0 || network.users.length === 0) return null;
  const warnings: CalcWarning[] = [];
  const range = { min: RTV_OUTLET_LEVEL_DBUV.min, max: RTV_OUTLET_LEVEL_DBUV.max };
  const levels = network.levels;
  const levelIndex = new Map(levels.map((level, index) => [level.id, index]));
  const unitOf = new Map(model.units.map((unit) => [unit.unitKey, unit]));

  /** Metros de bajante de la cabecera al derivador de cada planta. */
  const trunkM = levels.map((level) => levels.filter((other) => other.branch === level.branch && other.order <= level.order).reduce((sum, other) => sum + other.trunkM, 0));

  // ----- Tomas, con lo que no depende de los derivadores -----
  const drafts: OutletDraft[] = [];
  for (const user of network.users) {
    const unit = unitOf.get(user.unitKey);
    if (!unit) continue;
    const pauDb = pauLossDb(settings.pauLossDb, user.distributorOutputs);
    const rtv = unit.outlets.filter((outlet) => outlet.services.includes("rtv"));
    user.levelIds.forEach((levelId, copy) => {
      const index = levelIndex.get(levelId);
      if (index === undefined) return;
      const base = trunkM[index] + user.dropM;
      if (rtv.length === 0) {
        drafts.push({ unitKey: user.unitKey, copy, levelId, pointId: null, floorKey: levels[index].floorKey, roomName: "Salida del distribuidor", interiorM: 0, cableM: base, pauDb, outletDb: 0 });
        return;
      }
      for (const outlet of rtv) {
        drafts.push({
          unitKey: user.unitKey,
          copy,
          levelId,
          pointId: outlet.pointId,
          floorKey: outlet.floorKey,
          roomName: outlet.roomName,
          interiorM: outlet.lengthM,
          cableM: base + outlet.lengthM,
          pauDb,
          outletDb: settings.outletDb,
        });
      }
    });
  }
  if (drafts.length === 0) return null;

  // ----- Derivador de cada planta -----
  const cable = settings.cableDbPer100m;
  const fixedLoss = (draft: OutletDraft, band: Band) => (draft.cableM * cable[band]) / 100 + draft.pauDb + draft.outletDb;
  const options = levels.map((level) => {
    const found = tapsWithOutputs(settings.taps, level.tapOutputs);
    if (found.length > 0) return found;
    // Sin derivadores de ese tamaño en el catálogo: los del tamaño siguiente que haya.
    const larger = [...new Set(settings.taps.map((tap) => tap.outputs))].filter((outputs) => outputs > level.tapOutputs).sort((a, b) => a - b)[0];
    return larger ? tapsWithOutputs(settings.taps, larger) : [];
  });
  // Si la lista de derivadores no tiene ninguno con salidas suficientes para una planta, no hay nada que calcular. No pasa
  // con el catálogo de partida, que tiene todos los tamaños con los que dimensiona `teleco-red.ts`.
  if (options.some((list) => list.length === 0)) return null;
  const fixed = levels.map((level, index) => {
    const wanted = settings.tapChoice[level.id];
    if (wanted === undefined) return null;
    const at = options[index].findIndex((tap) => Math.abs(tap.tapDb - wanted) < 1e-9);
    return at >= 0 ? at : null;
  });
  const bounds = levels.map((level) => {
    const own = drafts.filter((draft) => draft.levelId === level.id);
    if (own.length === 0) return null;
    const losses = own.flatMap((draft) => [fixedLoss(draft, "low"), fixedLoss(draft, "high")]);
    return { high: Math.max(...losses), low: Math.min(...losses) };
  });
  const choice = chooseTaps(levels, options, fixed, bounds);
  const taps: LevelTap[] = levels.map((level, index) => {
    const tap = options[index][choice[index]];
    return { levelId: level.id, outputs: tap.outputs, tapDb: tap.tapDb, throughDb: tap.throughDb, manual: fixed[index] !== null, options: options[index].map((item) => item.tapDb) };
  });
  const throughBefore = levels.map((level) => levels.reduce((sum, other, at) => (other.branch === level.branch && other.order < level.order ? sum + taps[at].throughDb : sum), 0));
  const splitterDb = network.split ? settings.splitter2Db : 0;

  // ----- Pérdida de cada camino -----
  const pathOf = (draft: OutletDraft, band: Band): OutletPath => {
    const index = levelIndex.get(draft.levelId)!;
    const cableDb = (draft.cableM * cable[band]) / 100;
    const totalDb = splitterDb + cableDb + throughBefore[index] + taps[index].tapDb + draft.pauDb + draft.outletDb;
    return { cableM: draft.cableM, cableDb, splitterDb, throughDb: throughBefore[index], tapDb: taps[index].tapDb, pauDb: draft.pauDb, outletDb: draft.outletDb, totalDb };
  };
  const losses = drafts.map((draft) => ({ low: pathOf(draft, "low").totalDb, high: pathOf(draft, "high").totalDb }));
  const minLossDb = Math.min(...losses.map((loss) => Math.min(loss.low, loss.high)));
  const maxLossDb = Math.max(...losses.map((loss) => Math.max(loss.low, loss.high)));

  // ----- Nivel de salida de la cabecera -----
  const maxOutput = RTV_HEADEND.maxOutputDbuv.digital;
  const lowestHead = range.min + maxLossDb;
  const highestHead = Math.min(range.max + minLossDb, maxOutput);
  const feasible = lowestHead <= highestHead + LIMIT_TOLERANCE;
  let headLevelDbuv: number;
  const headAuto = settings.headLevelDbuv === null;
  if (settings.headLevelDbuv !== null) headLevelDbuv = settings.headLevelDbuv;
  else if (feasible) {
    const centered = Math.round((lowestHead + highestHead) / 2 / HEAD_STEP_DB) * HEAD_STEP_DB;
    headLevelDbuv = Math.min(Math.max(centered, lowestHead), highestHead);
  } else {
    // No hay nivel que valga para todas: el que reparte el exceso entre los dos extremos, sin pasar del máximo de salida.
    headLevelDbuv = Math.min(Math.round((lowestHead + range.max + minLossDb) / 2 / HEAD_STEP_DB) * HEAD_STEP_DB, maxOutput);
  }

  // ----- Niveles -----
  const outlets: OutletLevel[] = drafts.map((draft, index) => {
    const lossDb = losses[index];
    const levelDbuv = { low: headLevelDbuv - lossDb.low, high: headLevelDbuv - lossDb.high };
    return {
      unitKey: draft.unitKey,
      copy: draft.copy,
      levelId: draft.levelId,
      pointId: draft.pointId,
      floorKey: draft.floorKey,
      roomName: draft.roomName,
      interiorM: draft.interiorM,
      lossDb,
      levelDbuv,
      status: statusOf([levelDbuv.low, levelDbuv.high], range),
    };
  });
  const units: UnitLevels[] = [];
  for (const user of network.users) {
    user.levelIds.forEach((levelId, copy) => {
      const own = outlets.filter((outlet) => outlet.unitKey === user.unitKey && outlet.copy === copy);
      if (own.length === 0) return;
      const all = own.flatMap((outlet) => [outlet.levelDbuv.low, outlet.levelDbuv.high]);
      units.push({
        unitKey: user.unitKey,
        copy,
        levelId,
        pauDb: pauLossDb(settings.pauLossDb, user.distributorOutputs),
        distributorOutputs: user.distributorOutputs,
        outlets: own,
        lowestDbuv: Math.min(...all),
        highestDbuv: Math.max(...all),
        status: statusOf(all, range),
      });
    });
  }
  const candidates: ExtremeOutlet[] = outlets.flatMap((outlet) => [
    { outlet, band: "low" as const, levelDbuv: outlet.levelDbuv.low },
    { outlet, band: "high" as const, levelDbuv: outlet.levelDbuv.high },
  ]);
  const worst = candidates.reduce((found, item) => (item.levelDbuv < found.levelDbuv ? item : found));
  const best = candidates.reduce((found, item) => (item.levelDbuv > found.levelDbuv ? item : found));
  const status = statusOf([worst.levelDbuv, best.levelDbuv], range);

  // ----- Avisos -----
  const spreadDb = maxLossDb - minLossDb;
  if (range.min + maxLossDb > range.max + minLossDb + LIMIT_TOLERANCE) {
    warnings.push({
      code: "spread-too-wide",
      message: `Entre la toma con más nivel y la que menos hay ${formatNumber(spreadDb, 1)} dB, y el margen en toma es de ${formatCompact(range.max - range.min)} dB (de ${range.min} a ${range.max} dBµV): ningún nivel de cabecera vale para todas. Cambia los derivadores o reparte la red en más ramas.`,
    });
  } else if (!feasible) {
    warnings.push({
      code: "head-level-over-maximum",
      message: `Para que la toma más desfavorable llegue a ${range.min} dBµV la cabecera tendría que dar ${formatNumber(lowestHead, 1)} dBµV, más de los ${maxOutput} dBµV que admite el reglamento a su salida en digital (Anexo I, apdo. 4.3). Hace falta menos pérdida o amplificación intermedia.`,
    });
  } else if (!headAuto && status === "no-cumple") {
    warnings.push({
      code: "head-level-out",
      message: `Con ${formatCompact(headLevelDbuv, 1)} dBµV a la salida de la cabecera hay tomas fuera de margen. Vale cualquier nivel entre ${formatNumber(lowestHead, 1)} y ${formatNumber(highestHead, 1)} dBµV.`,
    });
  }
  if (!headAuto && headLevelDbuv > maxOutput + LIMIT_TOLERANCE) {
    warnings.push({
      code: "head-level-above-limit",
      message: `El nivel de salida de la cabecera pasa de los ${maxOutput} dBµV que admite el reglamento en digital (Anexo I, apdo. 4.3).`,
    });
  }
  const drawnOutlets = outlets.filter((outlet) => outlet.pointId !== null).length;
  if (drawnOutlets < outlets.length) {
    warnings.push({
      code: "levels-at-distributor",
      message:
        drawnOutlets === 0
          ? "El plano no tiene tomas de RTV dibujadas: se da el nivel a la salida del distribuidor de cada PAU. En la toma será algo menor (el cable de la red interior y la toma)."
          : "Alguna unidad no tiene tomas de RTV dibujadas: en ella se da el nivel a la salida del distribuidor de su PAU.",
    });
  }

  return {
    taps,
    units,
    outlets: outlets.length,
    drawnOutlets,
    minLossDb,
    maxLossDb,
    spreadDb,
    window: { minDbuv: lowestHead, maxDbuv: highestHead },
    feasible,
    headLevelDbuv,
    headAuto,
    worst,
    best,
    range,
    status,
    warnings,
  };
}

/** Desglose del camino hasta una toma, a una frecuencia (para la ficha de la toma y el paso a paso). */
export function outletPath(model: TelecomModel, levels: RtvLevels, outlet: OutletLevel, band: Band, settings: RtvSettings = DEFAULT_RTV_SETTINGS): OutletPath | null {
  const network = model.network;
  if (!network) return null;
  const index = network.levels.findIndex((level) => level.id === outlet.levelId);
  const user = network.users.find((item) => item.unitKey === outlet.unitKey);
  if (index < 0 || !user) return null;
  const level = network.levels[index];
  const tap = levels.taps[index];
  const trunkM = network.levels.filter((other) => other.branch === level.branch && other.order <= level.order).reduce((sum, other) => sum + other.trunkM, 0);
  const throughDb = network.levels.reduce((sum, other, at) => (other.branch === level.branch && other.order < level.order ? sum + levels.taps[at].throughDb : sum), 0);
  const cableM = trunkM + user.dropM + outlet.interiorM;
  const cableDb = (cableM * settings.cableDbPer100m[band]) / 100;
  const splitterDb = network.split ? settings.splitter2Db : 0;
  const pauDb = pauLossDb(settings.pauLossDb, user.distributorOutputs);
  const outletDb = outlet.pointId === null ? 0 : settings.outletDb;
  return { cableM, cableDb, splitterDb, throughDb, tapDb: tap.tapDb, pauDb, outletDb, totalDb: splitterDb + cableDb + throughDb + tap.tapDb + pauDb + outletDb };
}
