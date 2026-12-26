// Esquema de principio de la ICT de un edificio: de las antenas a las tomas y
// de la arqueta de entrada a cada PAU, en un solo dibujo.
//
// Arriba, el mástil con sus antenas; debajo, la cabecera; las dos bajantes
// recorren las plantas y, en el registro secundario de cada una, un derivador
// por bajante reparte a los usuarios, cada uno con su PAU y el nivel de sus
// tomas. Por la izquierda suben, desde los registros principales, las redes
// de los operadores, que entran por la arqueta.
//
// Aquí solo se decide dónde va cada trazo (en píxeles de un dibujo sin
// escala) y qué texto lleva. Lo pinta la página (`teleco-esquema.tsx`) y, para
// descargarlo, `schematicSvg`. Las medidas del dibujo son criterios de la
// herramienta; los datos salen de la red y de los niveles.

import type { ComplianceStatus } from "@/lib/calc/tipos";
import { formatCompact, formatNumber } from "@/lib/formato";
import { RTV_IMPEDANCE_OHM } from "@/lib/normativa/ict";
import { RTV_CAPTURE } from "@/lib/normativa/ict-rtv";
import type { TelecomModel } from "./teleco";
import type { RtvLevels } from "./teleco-niveles";
import { shownLength, type AntennaKind, type NetworkLevel } from "./teleco-red";

/** Color de cada trazo: la página y la descarga ponen el suyo. */
export type SchematicTone = "ink" | "muted" | "strong" | "card" | "soft" | "rtv" | "pairs" | "fiber" | "register" | "ok" | "warn" | "bad";

export type SchematicShape =
  | { kind: "line"; points: number[]; tone: SchematicTone; width: number; dashed?: boolean }
  | { kind: "rect"; x: number; y: number; w: number; h: number; fill: SchematicTone | null; stroke: SchematicTone | null; radius?: number; width?: number; dashed?: boolean }
  | { kind: "circle"; x: number; y: number; r: number; fill: SchematicTone | null; stroke: SchematicTone | null; dashed?: boolean }
  | { kind: "text"; x: number; y: number; text: string; size: number; tone: SchematicTone; bold?: boolean; anchor?: "start" | "middle" | "end" };

/** Recuadro de un usuario: se puede tocar para verlo en el modelo. */
export interface SchematicCell {
  unitKey: string;
  /** Lo que lee un lector de pantalla. */
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  shapes: SchematicShape[];
}

export interface Schematic {
  width: number;
  height: number;
  /** Descripción del dibujo entero. */
  title: string;
  shapes: SchematicShape[];
  cells: SchematicCell[];
}

export interface SchematicNames {
  floor: (floorKey: string) => string;
  unit: (unitKey: string) => string;
}

// ---------------------------------------------------------------------------
// Medidas del dibujo, en píxeles
// ---------------------------------------------------------------------------

const PAD = 16;
/** Columna de los nombres de las plantas. */
const LABEL_W = 132;
/** Las tres redes de los operadores, a la izquierda de la vertical. */
const OPERATOR_X = [LABEL_W + 14, LABEL_W + 22, LABEL_W + 30] as const;
/** Registro secundario y, dentro, las dos bajantes con su derivador. */
const REGISTER_X = LABEL_W + 48;
const REGISTER_W = 104;
const REGISTER_MIN_H = 44;
const TRUNK_X = [REGISTER_X + 30, REGISTER_X + 74] as const;
const CENTER_X = (TRUNK_X[0] + TRUNK_X[1]) / 2;
const TAP_W = 26;
const TAP_H = 16;
/** Cabecera y registros principales: un poco más anchos que el registro. */
const BOX_X = REGISTER_X - 8;
const BOX_W = REGISTER_W + 16;
/** Usuarios de cada planta, y separación entre los cables que van a cada uno. */
const USERS_X = REGISTER_X + REGISTER_W + 30;
const CELL_W = 150;
const CELL_W_NARROW = 124;
const CELL_H = 52;
const CELL_GAP = 10;
const FAN_STEP = 6;
/** Alto de la parte de las antenas, de la cabecera y de los registros principales. */
const ANTENNA_H = 108;
const HEADEND_H = 72;
const ORIGIN_H = 86;
const LEGEND_ROW_H = 18;
const MIN_WIDTH = 660;
/** Ancho medio de una letra respecto al cuerpo del texto, para recortar lo que no cabe. */
const CHAR_RATIO = 0.53;

const STATUS_TONE: Record<ComplianceStatus, SchematicTone> = { cumple: "ok", limite: "warn", "no-cumple": "bad", informativo: "muted" };
const ROOM_NAMES = { riti: "RITI", rits: "RITS", ritu: "RITU", riser: "Recinto" } as const;
const ANTENNA_LABELS: Record<AntennaKind, string> = { uhf: "UHF · TDT", dab: "DAB · radio digital", fm: "FM · radio" };

const textWidth = (text: string, size: number): number => text.length * size * CHAR_RATIO;

/** Recorta un texto a lo que cabe en `width` píxeles con ese cuerpo. */
function fit(text: string, width: number, size: number): string {
  const max = Math.max(3, Math.floor(width / (size * CHAR_RATIO)));
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** Medidas de la fila de una planta: crece con sus usuarios, porque cada uno lleva su par de cables. */
interface Row {
  level: NetworkLevel;
  top: number;
  height: number;
  boxTop: number;
  boxH: number;
  tapY: number;
  cellY: number;
}

function measureRow(level: NetworkLevel, top: number): Row {
  const users = level.unitKeys.length;
  const boxTop = top + 8;
  const boxH = Math.max(REGISTER_MIN_H, users * FAN_STEP + 14);
  const cellY = boxTop + users * FAN_STEP + 12;
  const height = Math.max(boxTop + boxH + 20, boxTop + 66, cellY + CELL_H + 14) - top;
  return { level, top, height, boxTop, boxH, tapY: boxTop + boxH / 2, cellY };
}

/**
 * Esquema de principio del edificio. `null` si no tiene red. Sin niveles
 * (`levels` nulo) se dibuja igual, sin el tipo de cada derivador ni los dBµV.
 */
export function buildSchematic(model: TelecomModel, levels: RtvLevels | null, names: SchematicNames): Schematic | null {
  const network = model.network;
  if (!network || network.levels.length === 0) return null;
  const { capture, headend, origin, operators } = network;
  const shapes: SchematicShape[] = [];
  const cells: SchematicCell[] = [];
  const line = (points: number[], tone: SchematicTone, width = 1.5, dashed = false) => shapes.push({ kind: "line", points, tone, width, dashed });
  const text = (x: number, y: number, value: string, size: number, tone: SchematicTone, options: { bold?: boolean; anchor?: "start" | "middle" | "end" } = {}) =>
    shapes.push({ kind: "text", x, y, text: value, size, tone, ...options });

  // ----- Filas, de arriba abajo: las plantas por encima de la cabecera, la cabecera y las de debajo -----
  const above = network.levels.filter((level) => level.branch === 1).sort((a, b) => b.order - a.order);
  const below = network.levels.filter((level) => level.branch === 0).sort((a, b) => a.order - b.order);
  const mostUsers = Math.max(...network.levels.map((level) => level.unitKeys.length));
  const cellW = mostUsers > 5 ? CELL_W_NARROW : CELL_W;
  const width = Math.max(MIN_WIDTH, USERS_X + mostUsers * (cellW + CELL_GAP) - CELL_GAP + PAD);
  const rows: Row[] = [];
  let cursor = PAD + ANTENNA_H;
  for (const level of above) {
    const row = measureRow(level, cursor);
    rows.push(row);
    cursor += row.height;
  }
  const headTop = cursor;
  cursor += HEADEND_H;
  for (const level of below) {
    const row = measureRow(level, cursor);
    rows.push(row);
    cursor += row.height;
  }
  const originTop = cursor;
  const legendTop = originTop + ORIGIN_H;
  const rowOf = new Map(rows.map((row) => [row.level.id, row]));
  const headBox = { x: BOX_X, y: headTop + 12, w: BOX_W, h: 44 };
  const originBox = { x: BOX_X, y: originTop + 14, w: BOX_W, h: 40 };

  // ----- Antenas en el mástil -----
  const mastTop = PAD + 4;
  const mastFoot = PAD + ANTENNA_H - 12;
  line([CENTER_X, mastTop, CENTER_X, mastFoot], "ink", 2.5);
  line([CENTER_X - 12, mastFoot, CENTER_X + 12, mastFoot], "ink", 2.5);
  const antennaY: Record<AntennaKind, number> = { uhf: mastTop + 12, dab: mastTop + 38, fm: mastTop + 64 };
  for (const antenna of capture.antennas) {
    const y = antennaY[antenna];
    if (antenna === "uhf") {
      // Una espina con sus elementos, cada vez más cortos.
      line([CENTER_X - 34, y, CENTER_X + 34, y], "ink", 2);
      for (let i = -3; i <= 3; i++) line([CENTER_X + i * 10, y - 8 + Math.abs(i), CENTER_X + i * 10, y + 8 - Math.abs(i)], "ink", 1.5);
    } else if (antenna === "dab") {
      // Tres varillas.
      line([CENTER_X - 18, y, CENTER_X + 18, y], "ink", 2);
      for (const i of [-1, 0, 1]) line([CENTER_X + i * 14, y - 9, CENTER_X + i * 14, y + 9], "ink", 1.5);
    } else {
      // El aro de la FM.
      shapes.push({ kind: "circle", x: CENTER_X, y, r: 10, fill: "card", stroke: "ink" });
    }
    text(CENTER_X + 46, y + 4, ANTENNA_LABELS[antenna], 11, "muted");
  }
  text(CENTER_X - 46, mastTop + 16, capture.source === "drawn" ? "Mástil" : "Mástil (supuesto)", 12, "ink", { bold: true, anchor: "end" });
  text(CENTER_X - 46, mastTop + 31, `${formatCompact(capture.mastM, 1)} m · viento ${capture.windKmh} km/h`, 10, "muted", { anchor: "end" });
  text(CENTER_X - 46, mastTop + 44, `tierra de ${RTV_CAPTURE.earthSectionMm2} mm²`, 10, "muted", { anchor: "end" });
  // Sitio que se deja en la cubierta para las parabólicas.
  const dishX = CENTER_X + 200;
  for (let i = 0; i < capture.satelliteReserve; i++) shapes.push({ kind: "circle", x: dishX + i * 30, y: mastTop + 22, r: 11, fill: null, stroke: "muted", dashed: true });
  if (capture.satelliteReserve > 0) text(dishX - 11, mastTop + 50, `Sitio para ${plural(capture.satelliteReserve, "parabólica", "parabólicas")}`, 10, "muted");

  // ----- Bajada de las antenas a la cabecera -----
  // Con plantas por encima de la cabecera, los cables bajan por la vertical, a un lado de las bajantes.
  if (above.length > 0) line([CENTER_X, mastFoot, CENTER_X, mastFoot + 6, REGISTER_X + 9, mastFoot + 6, REGISTER_X + 9, headBox.y], "rtv", 2);
  else line([CENTER_X, mastFoot, CENTER_X, headBox.y], "rtv", 2);
  text(CENTER_X + 10, mastFoot + 15, `${plural(capture.antennas.length, "cable", "cables")} · ${formatNumber(shownLength(capture.cableM), 1)} m`, 10, "muted");

  // ----- Bajantes: de la cabecera al último derivador de cada rama -----
  const farthestBelow = below[below.length - 1];
  const farthestAbove = above[0];
  for (const x of TRUNK_X) {
    if (farthestBelow) line([x, headBox.y + headBox.h, x, rowOf.get(farthestBelow.id)!.tapY], "rtv", 2);
    if (farthestAbove) line([x, headBox.y, x, rowOf.get(farthestAbove.id)!.tapY], "rtv", 2);
  }

  // ----- Cabecera -----
  shapes.push({ kind: "rect", ...headBox, fill: "soft", stroke: "ink", radius: 4, width: 1.5 });
  text(CENTER_X, headBox.y + 18, "Cabecera de RTV", 12, "ink", { bold: true, anchor: "middle" });
  text(CENTER_X, headBox.y + 34, levels ? `salida a ${formatCompact(levels.headLevelDbuv, 1)} dBµV` : plural(network.trunks, "salida", "salidas"), 11, "muted", { anchor: "middle" });
  text(PAD, headBox.y + 18, ROOM_NAMES[headend.source], 12, "ink", { bold: true });
  text(PAD, headBox.y + 33, fit(headend.source === "riser" ? "supuesto, arriba" : names.floor(headend.floorKey), LABEL_W - 2, 10), 10, "muted");
  text(headBox.x + headBox.w + 12, headBox.y + 18, `${network.trunks} bajantes con las mismas señales`, 10, "muted");
  if (network.split) text(headBox.x + headBox.w + 12, headBox.y + 32, "Un repartidor de 2 salidas en cada una: sube y baja", 10, "muted");

  // ----- Redes de los operadores: suben desde los registros principales -----
  const operatorLines: Array<{ tone: SchematicTone; dashed: boolean }> = [
    { tone: "pairs", dashed: false },
    { tone: "rtv", dashed: true },
    { tone: "fiber", dashed: false },
  ];
  const stubY = (row: Row, index: number) => row.boxTop + 10 + index * 6;
  const highest = rows[0];
  operatorLines.forEach(({ tone, dashed }, index) => {
    const x = OPERATOR_X[index];
    const y = originBox.y + 10 + index * 10;
    line([x, stubY(highest, index), x, y, originBox.x, y], tone, 1.5, dashed);
    for (const row of rows) line([x, stubY(row, index), REGISTER_X, stubY(row, index)], tone, 1.5, dashed);
  });

  // ----- Plantas -----
  const tapOf = new Map((levels?.taps ?? []).map((tap) => [tap.levelId, tap]));
  const unitLevels = new Map((levels?.units ?? []).map((unit) => [`${unit.unitKey}#${unit.copy}`, unit]));
  const userOf = new Map(network.users.map((user) => [user.unitKey, user]));
  for (const row of rows) {
    const { level, boxTop, boxH, tapY, cellY } = row;
    const tap = tapOf.get(level.id);
    const outputs = tap?.outputs ?? level.tapOutputs;
    const users = level.unitKeys.length;
    // Nombre de la planta.
    text(PAD, boxTop + 14, fit(level.name, LABEL_W - 2, 12), 12, "ink", { bold: true });
    text(PAD, boxTop + 28, plural(level.usedOutputs, "usuario", "usuarios"), 10, "muted");
    text(PAD, boxTop + 41, `${network.trunks} derivadores de ${outputs}`, 10, "muted");
    const spare = outputs - level.usedOutputs;
    const details = [tap ? `${formatCompact(tap.tapDb, 1)} dB` : "", spare > 0 ? plural(spare, "salida libre", "salidas libres") : ""].filter(Boolean);
    if (details.length > 0) text(PAD, boxTop + 54, details.join(" · "), 10, "muted");
    // Registro secundario con un derivador en cada bajante.
    shapes.push({ kind: "rect", x: REGISTER_X, y: boxTop, w: REGISTER_W, h: boxH, fill: null, stroke: "register", radius: 4, dashed: true });
    for (const x of TRUNK_X) {
      shapes.push({ kind: "rect", x: x - TAP_W / 2, y: tapY - TAP_H / 2, w: TAP_W, h: TAP_H, fill: "card", stroke: "rtv", radius: 2, width: 1.5 });
      if (tap) text(x, tapY + 3.5, formatCompact(tap.tapDb, 1), 9, "ink", { anchor: "middle" });
    }
    // Final de la bajante: la salida de paso se cierra con una carga.
    if (level.last) {
      const towards = level.branch === 0 ? 1 : -1;
      for (const x of TRUNK_X) {
        line([x, tapY + (towards * TAP_H) / 2, x, tapY + towards * (TAP_H / 2 + 5)], "rtv", 2);
        shapes.push({ kind: "rect", x: x - 3, y: tapY + towards * (TAP_H / 2 + 8) - 3, w: 6, h: 6, fill: "rtv", stroke: null });
      }
      text(CENTER_X, tapY + towards * (TAP_H / 2 + 8) + 3, `${RTV_IMPEDANCE_OHM} Ω`, 9, "muted", { anchor: "middle" });
    }
    // Usuarios: a cada PAU, sus dos cables (un trazo doble), sin cruzarse con los de los demás.
    level.unitKeys.forEach((unitKey, at) => {
      const x = USERS_X + at * (cellW + CELL_GAP);
      const user = userOf.get(unitKey);
      const copy = user ? Math.max(0, user.levelIds.indexOf(level.id)) : 0;
      const result = unitLevels.get(`${unitKey}#${copy}`);
      const name = names.unit(unitKey);
      const distributor = !user ? "PAU" : user.distributorOutputs > 1 ? `PAU + distribuidor de ${user.distributorOutputs}` : "PAU sin distribuidor";
      const outlets = user?.rtvOutlets ?? 0;
      const inner: SchematicShape[] = [
        { kind: "rect", x, y: cellY, w: cellW, h: CELL_H, fill: "card", stroke: "strong", radius: 4, width: 1.2 },
        { kind: "text", x: x + 8, y: cellY + 16, text: fit(name, cellW - 16, 11), size: 11, tone: "ink", bold: true },
        { kind: "text", x: x + 8, y: cellY + 30, text: fit(distributor, cellW - 16, 10), size: 10, tone: "muted" },
      ];
      if (result) {
        const range =
          formatNumber(result.lowestDbuv, 0) === formatNumber(result.highestDbuv, 0)
            ? `${formatNumber(result.lowestDbuv, 0)} dBµV`
            : `${formatNumber(result.lowestDbuv, 0)} a ${formatNumber(result.highestDbuv, 0)} dBµV`;
        inner.push({ kind: "circle", x: x + 12, y: cellY + 40.5, r: 3.5, fill: STATUS_TONE[result.status], stroke: null });
        inner.push({ kind: "text", x: x + 20, y: cellY + 44, text: fit(`${plural(result.outlets.length, "toma", "tomas")} · ${range}`, cellW - 28, 10), size: 10, tone: "ink" });
      } else {
        inner.push({ kind: "text", x: x + 8, y: cellY + 44, text: plural(outlets, "toma de RTV", "tomas de RTV"), size: 10, tone: "muted" });
      }
      cells.push({
        unitKey,
        label: `${name}, ${level.name}: ${distributor}, ${plural(outlets, "toma de RTV dibujada", "tomas de RTV dibujadas")}${
          result ? `, entre ${formatNumber(result.lowestDbuv, 1)} y ${formatNumber(result.highestDbuv, 1)} dBµV` : ""
        }`,
        x,
        y: cellY,
        w: cellW,
        h: CELL_H,
        shapes: inner,
      });
      const dropX = x + cellW / 2;
      const y = boxTop + 6 + (users - 1 - at) * FAN_STEP;
      const path = [REGISTER_X + REGISTER_W, y, dropX, y, dropX, cellY];
      line(path, "rtv", 4);
      line(path, "card", 1.4);
    });
  }

  // ----- Registros principales y entrada de los operadores -----
  shapes.push({ kind: "rect", ...originBox, fill: "soft", stroke: "ink", radius: 4, width: 1.5 });
  text(CENTER_X, originBox.y + 17, "Registros principales", 11, "ink", { bold: true, anchor: "middle" });
  text(CENTER_X, originBox.y + 31, "pares · coaxial · fibra", 10, "muted", { anchor: "middle" });
  text(PAD, originBox.y + 17, ROOM_NAMES[origin.source], 12, "ink", { bold: true });
  text(PAD, originBox.y + 32, fit(origin.source === "riser" ? "supuesto, abajo" : names.floor(origin.floorKey), LABEL_W - 2, 10), 10, "muted");
  if (network.entry) {
    const entry = network.entry;
    const y = originBox.y + originBox.h / 2;
    const facadeX = originBox.x + originBox.w + 112;
    const chamberX = facadeX + 36;
    line([originBox.x + originBox.w, y, chamberX, y], "strong", 3);
    line([facadeX, originBox.y - 4, facadeX, originBox.y + originBox.h + 4], "muted", 1.2, true);
    shapes.push({ kind: "rect", x: chamberX, y: y - 11, w: 22, h: 22, fill: "card", stroke: "ink", width: 1.5 });
    text(originBox.x + originBox.w + 8, y - 8, `Enlace · ${formatNumber(shownLength(entry.linkM), 1)} m`, 10, "muted");
    text(originBox.x + originBox.w + 8, y + 17, plural(network.conduits.externalConduits, "tubo", "tubos"), 10, "muted");
    text(facadeX, originBox.y + originBox.h + 16, "fachada", 9, "muted", { anchor: "middle" });
    text(chamberX + 30, y - 2, entry.source === "drawn" ? "Arqueta de entrada" : "Arqueta de entrada (supuesta)", 11, "ink", { bold: true });
    text(chamberX + 30, y + 12, "por aquí entran los operadores", 10, "muted");
  }

  // ----- Leyenda, en las líneas que hagan falta: primero los cables y después las piezas -----
  type LegendItem = { label: string } & ({ kind: "cable"; tone: SchematicTone; dashed: boolean; double: boolean } | { kind: "tap" | "register" | "load" });
  const legend: LegendItem[] = [
    { kind: "cable", tone: "rtv", dashed: false, double: true, label: `Coaxial de RTV: ${network.trunks} bajantes y ${network.trunks} cables a cada PAU` },
    { kind: "cable", tone: "pairs", dashed: false, double: false, label: `Pares trenzados: ${plural(operators.twistedPair.total, "acometida", "acometidas")}` },
    { kind: "cable", tone: "rtv", dashed: true, double: false, label: `Coaxial de banda ancha, en ${operators.coax.topology === "star" ? "estrella" : "árbol-rama"}` },
    {
      kind: "cable",
      tone: "fiber",
      dashed: false,
      double: false,
      label: operators.fiber.topology === "direct" ? `Fibra óptica: ${plural(operators.fiber.total, "acometida", "acometidas")}` : `Fibra óptica: cable de ${operators.fiber.riserFibers} fibras por la vertical`,
    },
    { kind: "tap", label: levels ? "Derivador y su pérdida de derivación (dB)" : "Derivador" },
    { kind: "register", label: "Registro secundario de la planta" },
    { kind: "load", label: `Carga de ${RTV_IMPEDANCE_OHM} Ω: cierra el final de cada bajante` },
  ];
  let legendX = PAD;
  let legendY = legendTop + 10;
  for (const item of legend) {
    const itemW = 26 + textWidth(item.label, 10) + 18;
    if (legendX > PAD && legendX + itemW > width - PAD) {
      legendX = PAD;
      legendY += LEGEND_ROW_H;
    }
    if (item.kind === "cable") {
      line([legendX, legendY, legendX + 20, legendY], item.tone, item.double ? 4 : 2, item.dashed);
      if (item.double) line([legendX, legendY, legendX + 20, legendY], "card", 1.4);
    } else if (item.kind === "tap") {
      // El mismo recuadro que lleva cada bajante en el registro, más pequeño.
      shapes.push({ kind: "rect", x: legendX, y: legendY - 6, w: 20, h: 12, fill: "card", stroke: "rtv", radius: 2, width: 1.5 });
    } else if (item.kind === "register") {
      shapes.push({ kind: "rect", x: legendX, y: legendY - 6, w: 20, h: 12, fill: null, stroke: "register", radius: 3, dashed: true });
    } else {
      line([legendX + 10, legendY - 7, legendX + 10, legendY - 2], "rtv", 2);
      shapes.push({ kind: "rect", x: legendX + 7, y: legendY - 2, w: 6, h: 6, fill: "rtv", stroke: null });
    }
    text(legendX + 26, legendY + 3.5, item.label, 10, "muted");
    legendX += itemW;
  }
  const height = legendY + 10 + PAD;

  return {
    width,
    height,
    title: `Esquema de principio de la ICT: ${plural(capture.antennas.length, "antena", "antenas")}, cabecera con ${network.trunks} bajantes, ${
      network.levels.length * network.trunks
    } derivadores y ${plural(network.pau, "usuario", "usuarios")} con su PAU. Las redes de los operadores suben desde los registros principales.`,
    shapes,
    cells,
  };
}

// ---------------------------------------------------------------------------
// Para descargarlo
// ---------------------------------------------------------------------------

/** Colores del esquema sobre papel blanco. */
export const SCHEMATIC_PRINT_COLORS: Record<SchematicTone, string> = {
  ink: "#0e1110",
  muted: "#4f5650",
  strong: "#6b736c",
  card: "#ffffff",
  soft: "#eceee7",
  rtv: "#ea580c",
  pairs: "#2563eb",
  fiber: "#16a34a",
  register: "#7c3aed",
  ok: "#0c9d61",
  warn: "#d97706",
  bad: "#e5362c",
};

const escapeXml = (value: string): string => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const round = (value: number): string => String(Math.round(value * 100) / 100);

function shapeSvg(shape: SchematicShape, colors: Record<SchematicTone, string>): string {
  switch (shape.kind) {
    case "line": {
      const points: string[] = [];
      for (let i = 0; i < shape.points.length; i += 2) points.push(`${round(shape.points[i])},${round(shape.points[i + 1])}`);
      return `<polyline points="${points.join(" ")}" fill="none" stroke="${colors[shape.tone]}" stroke-width="${shape.width}" stroke-linejoin="round"${shape.dashed ? ' stroke-dasharray="5 3"' : ""}/>`;
    }
    case "rect":
      return `<rect x="${round(shape.x)}" y="${round(shape.y)}" width="${round(shape.w)}" height="${round(shape.h)}" rx="${shape.radius ?? 0}" fill="${shape.fill ? colors[shape.fill] : "none"}" stroke="${
        shape.stroke ? colors[shape.stroke] : "none"
      }" stroke-width="${shape.width ?? 1.2}"${shape.dashed ? ' stroke-dasharray="4 3"' : ""}/>`;
    case "circle":
      return `<circle cx="${round(shape.x)}" cy="${round(shape.y)}" r="${shape.r}" fill="${shape.fill ? colors[shape.fill] : "none"}" stroke="${shape.stroke ? colors[shape.stroke] : "none"}" stroke-width="1.5"${
        shape.dashed ? ' stroke-dasharray="3 3"' : ""
      }/>`;
    default:
      return `<text x="${round(shape.x)}" y="${round(shape.y)}" font-size="${shape.size}" fill="${colors[shape.tone]}"${shape.bold ? ' font-weight="700"' : ""}${
        shape.anchor && shape.anchor !== "start" ? ` text-anchor="${shape.anchor}"` : ""
      }>${escapeXml(shape.text)}</text>`;
  }
}

/** El esquema como archivo SVG, sobre blanco, para guardarlo o imprimirlo. */
export function schematicSvg(schematic: Schematic, colors: Record<SchematicTone, string> = SCHEMATIC_PRINT_COLORS): string {
  const body = [...schematic.shapes, ...schematic.cells.flatMap((cell) => cell.shapes)].map((shape) => shapeSvg(shape, colors)).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${round(schematic.width)} ${round(schematic.height)}" width="${round(schematic.width)}" height="${round(schematic.height)}" font-family="Inter, Arial, Helvetica, sans-serif">
<title>${escapeXml(schematic.title)}</title>
<rect width="100%" height="100%" fill="${colors.card}"/>
${body}
</svg>
`;
}
