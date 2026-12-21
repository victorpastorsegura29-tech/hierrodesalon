// Esquema unifilar del cuadro: del suministro al último circuito, con las
// protecciones, las secciones y los tubos. Se dibuja con el mismo modelo de
// página que el resto de documentos (líneas, rectángulos y textos), así que
// sale igual en la vista previa y en el PDF.
//
// No depende del impreso de ninguna comunidad: lo usan la memoria (en su
// recuadro del esquema, si cabe) y la hoja anexa.

import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { formatCompact } from "@/lib/formato";
import type { LineType } from "@/lib/normativa/rebt";
import type { DossierResult } from "./calculo";
import { BLACK, GREY, type PageItem, type Rgb } from "./pagina";
import { sanitizeText, truncateText, wrapText } from "./texto";
import type { Circuit, Dossier, Rcd } from "./tipos";

/** Rectángulo de la página donde se dibuja el esquema. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Circuitos que cuelgan de un mismo diferencial. */
export interface UnifilarGroup {
  /** `null` = circuitos sin diferencial asignado. */
  rcd: Rcd | null;
  /** Número del diferencial en el cuadro, desde 1. */
  rcdNumber: number | null;
  circuits: Circuit[];
  /** `true` si el grupo es la continuación de otro que no cabía en la hoja anterior. */
  continued?: boolean;
}

// ---------------------------------------------------------------------------
// Textos
// ---------------------------------------------------------------------------

const POLES: Record<LineType, string> = { singlePhase: "2P", threePhase: "4P" };

/** Conductores de una línea: "2×2,5+T" en monofásica y "4×6+T" en trifásica con neutro. */
export function conductorsText(lineType: LineType, sectionMm2: number | null): string {
  if (sectionMm2 === null) return "";
  const active = lineType === "singlePhase" ? 2 : 4;
  const section = formatCompact(sectionMm2);
  const protective = formatCompact(protectiveConductorSection(sectionMm2));
  return protective === section ? `${active}×${section}+T` : `${active}×${section}+T${protective}`;
}

function rcdText(rcd: { ratedA: number | null; sensitivityMa: number | null }, lineType: LineType, type?: string): string {
  const parts = [POLES[lineType]];
  if (rcd.ratedA !== null) parts.push(`${formatCompact(rcd.ratedA)} A`);
  if (rcd.sensitivityMa !== null) parts.push(`${formatCompact(rcd.sensitivityMa)} mA`);
  if (type) parts.push(`tipo ${type}`);
  return parts.join(" · ");
}

/** Agrupa los circuitos por su diferencial, en el orden del cuadro. */
export function unifilarGroups(dossier: Dossier): UnifilarGroup[] {
  const groups: UnifilarGroup[] = dossier.board.rcds.map((rcd, index) => ({
    rcd,
    rcdNumber: index + 1,
    circuits: dossier.circuits.filter((circuit) => circuit.rcdId === rcd.id),
  }));
  const known = new Set(dossier.board.rcds.map((rcd) => rcd.id));
  const loose = dossier.circuits.filter((circuit) => !known.has(circuit.rcdId));
  if (loose.length > 0) groups.push({ rcd: null, rcdNumber: null, circuits: loose });
  return groups.filter((group) => group.circuits.length > 0);
}

// ---------------------------------------------------------------------------
// Símbolos
// ---------------------------------------------------------------------------

const STROKE = 0.7;

function vline(x: number, y1: number, y2: number, color: Rgb = BLACK): PageItem {
  return { kind: "line", x1: x, y1, x2: x, y2, width: STROKE, color };
}

function hline(x1: number, x2: number, y: number, width = STROKE): PageItem {
  return { kind: "line", x1, y1: y, x2, y2: y, width, color: BLACK };
}

/** Interruptor: contacto fijo arriba y cuchilla abierta hacia la izquierda. Ocupa `height` puntos de alto. */
function switchSymbol(x: number, y: number, height: number, breaker: boolean): PageItem[] {
  const top = y + height * 0.3;
  const bottom = y + height * 0.72;
  const items: PageItem[] = [
    vline(x, y, top),
    vline(x, bottom, y + height),
    { kind: "line", x1: x, y1: bottom, x2: x - height * 0.24, y2: top + 0.6, width: STROKE, color: BLACK },
  ];
  if (breaker) {
    // Aspa del interruptor automático en el contacto fijo
    const r = 1.9;
    items.push(
      { kind: "line", x1: x - r, y1: top - r, x2: x + r, y2: top + r, width: STROKE, color: BLACK },
      { kind: "line", x1: x - r, y1: top + r, x2: x + r, y2: top - r, width: STROKE, color: BLACK },
    );
  }
  return items;
}

/** Diferencial: interruptor con el toroidal (un aro) alrededor del conductor. */
function rcdSymbol(x: number, y: number, height: number): PageItem[] {
  const ring = y + height * 0.86;
  return [
    ...switchSymbol(x, y, height * 0.72, false),
    vline(x, y + height * 0.72, y + height),
    { kind: "circle", cx: x, cy: ring, r: 2.6, stroke: BLACK, width: STROKE },
    // Enlace entre el toroidal y la cuchilla
    { kind: "line", x1: x - 2.6, y1: ring, x2: x - 5.2, y2: ring, width: 0.5, color: BLACK },
    { kind: "line", x1: x - 5.2, y1: ring, x2: x - 5.2, y2: y + height * 0.4, width: 0.5, color: BLACK, dash: [1.2, 1.2] },
  ];
}

function fuseSymbol(x: number, y: number, height: number): PageItem[] {
  const boxTop = y + height * 0.25;
  const boxHeight = height * 0.5;
  return [vline(x, y, y + height), { kind: "rect", x: x - 2.6, y: boxTop, w: 5.2, h: boxHeight, stroke: BLACK, width: STROKE }];
}

function meterSymbol(x: number, y: number, height: number): PageItem[] {
  const boxHeight = height * 0.6;
  const boxTop = y + (height - boxHeight) / 2;
  return [
    vline(x, y, boxTop),
    vline(x, boxTop + boxHeight, y + height),
    { kind: "rect", x: x - 11, y: boxTop, w: 22, h: boxHeight, stroke: BLACK, width: STROKE },
    { kind: "text", x, y: boxTop + boxHeight / 2 + 2.2, text: "kWh", size: 6, align: "center" },
  ];
}

function earthSymbol(x: number, y: number): PageItem[] {
  return [
    vline(x, y, y + 4),
    hline(x - 4.5, x + 4.5, y + 4),
    hline(x - 3, x + 3, y + 5.8),
    hline(x - 1.5, x + 1.5, y + 7.6),
  ];
}

/** Descargador de sobretensiones: derivación desde la barra con su toma de tierra. */
function surgeSymbol(x: number, y: number): PageItem[] {
  return [
    vline(x, y, y + 5),
    { kind: "rect", x: x - 3.5, y: y + 5, w: 7, h: 10, stroke: BLACK, width: STROKE },
    { kind: "line", x1: x - 2, y1: y + 7, x2: x + 2, y2: y + 13, width: 0.5, color: BLACK },
    { kind: "polyline", points: [x + 2, y + 13, x + 0.2, y + 12.4, x + 1.6, y + 11.2], closed: true, fill: BLACK },
    ...earthSymbol(x, y + 15),
  ];
}

function label(x: number, y: number, value: string, size: number, options: { bold?: boolean; color?: Rgb; align?: "left" | "center" | "right" } = {}): PageItem {
  return { kind: "text", x, y, text: sanitizeText(value), size, font: options.bold ? "bold" : "regular", color: options.color, align: options.align };
}

// ---------------------------------------------------------------------------
// Dibujo
// ---------------------------------------------------------------------------

export interface UnifilarOptions {
  /** Versión reducida para el recuadro del impreso: empieza en el interruptor general. */
  compact: boolean;
  /** Grupos a dibujar (por defecto, todos). Sirve para repartir el esquema en varias hojas. */
  groups?: UnifilarGroup[];
  /** Hoja de continuación: no repite el suministro. */
  continuation?: boolean;
}

/** Ancho mínimo de la columna de un circuito para que se lea, en puntos. */
export const MIN_CIRCUIT_PITCH = 25;
/** Separación entre grupos, en columnas. */
const GROUP_GAP = 0.45;

/** Columnas que ocupan unos grupos (circuitos más separaciones). */
export function unifilarColumns(groups: ReadonlyArray<UnifilarGroup>): number {
  const circuits = groups.reduce((sum, group) => sum + group.circuits.length, 0);
  return circuits + Math.max(0, groups.length - 1) * GROUP_GAP;
}

/** Circuitos que caben, como máximo, en un ancho dado. */
export function unifilarCapacity(width: number): number {
  return Math.floor(width / MIN_CIRCUIT_PITCH);
}

/** `true` si el esquema reducido cabe en ese recuadro sin dejar de leerse. */
export function compactUnifilarFits(dossier: Dossier, box: Box): boolean {
  const groups = unifilarGroups(dossier);
  if (groups.length === 0) return false;
  return unifilarColumns(groups) * MIN_CIRCUIT_PITCH <= box.width - 8 && box.height >= 150;
}

/**
 * Reparte los grupos en hojas de `capacity` columnas. Un grupo que no cabe
 * entero en lo que queda pasa a la hoja siguiente; uno mayor que una hoja se
 * parte y sigue (marcado como continuación).
 */
export function splitUnifilarGroups(groups: ReadonlyArray<UnifilarGroup>, capacity: number): UnifilarGroup[][] {
  const sheets: UnifilarGroup[][] = [];
  let current: UnifilarGroup[] = [];
  const used = () => unifilarColumns(current) + (current.length > 0 ? GROUP_GAP : 0);
  for (const group of groups) {
    let rest = group.circuits;
    let continued = false;
    while (rest.length > 0) {
      const free = Math.floor(capacity - used());
      if (free < Math.min(rest.length, 2) && current.length > 0) {
        sheets.push(current);
        current = [];
        continue;
      }
      const take = Math.max(1, Math.min(rest.length, free));
      current.push({ ...group, circuits: rest.slice(0, take), continued });
      rest = rest.slice(take);
      continued = true;
      if (rest.length > 0) {
        sheets.push(current);
        current = [];
      }
    }
  }
  if (current.length > 0) sheets.push(current);
  return sheets;
}

/** Dibuja el esquema unifilar dentro de `box`. */
export function drawUnifilar(dossier: Dossier, result: DossierResult, box: Box, options: UnifilarOptions): PageItem[] {
  const items: PageItem[] = [];
  const groups = options.groups ?? unifilarGroups(dossier);
  const { board, link, supply } = dossier;
  const supplyType = supply.lineType;
  const compact = options.compact;
  const size = compact ? 5.2 : 7.2;
  const small = compact ? 4.6 : 6.2;
  const rowHeight = compact ? 19 : 27;
  const maxPitch = compact ? 54 : 62;

  // ----- Reparto horizontal -----
  const columns = Math.max(unifilarColumns(groups), 1);
  const pitch = Math.max(Math.min((box.width - 10) / columns, maxPitch), Math.min(MIN_CIRCUIT_PITCH, (box.width - 10) / columns));
  const totalWidth = columns * pitch;
  const left = box.x + (box.width - totalWidth) / 2;
  let cursor = left;
  const groupSpans = groups.map((group) => {
    const start = cursor;
    const centers = group.circuits.map((_, index) => start + (index + 0.5) * pitch);
    cursor += group.circuits.length * pitch + GROUP_GAP * pitch;
    return { group, centers, centre: (centers[0] + centers[centers.length - 1]) / 2 };
  });
  const feedX = groupSpans.length > 0 ? (groupSpans[0].centre + groupSpans[groupSpans.length - 1].centre) / 2 : box.x + box.width / 2;
  // Los rótulos del suministro van a la derecha de la línea si hay sitio, y si no a la izquierda
  const labelRight = feedX + 150 < box.x + box.width;
  const sideX = labelRight ? feedX + 16 : feedX - 16;
  const sideAlign: "left" | "right" = labelRight ? "left" : "right";
  const side = (y: number, value: string, bold = false) => items.push(label(sideX, y, value, size, { bold, align: sideAlign }));

  let y = box.y + 2;

  // ----- Suministro, contador y derivación individual -----
  if (options.continuation) {
    items.push(label(feedX, y + size, "Viene de la hoja anterior (mismo interruptor general)", size, { align: "center", color: GREY }));
    y += size + 4;
    items.push(vline(feedX, y, y + 12));
    y += 12;
  } else if (!compact) {
    const voltage = supplyType === "singlePhase" ? "230 V, monofásico" : "3×230/400 V, trifásico";
    items.push(label(feedX, y + size, `Red de distribución · ${voltage}`, size, { align: "center", bold: true }));
    y += size + 4;
    items.push(vline(feedX, y, y + 8));
    y += 8;
    if (link.cgp.present || link.cgp.fuseA !== null || link.di.protectionA !== null) {
      const fuseA = link.di.protectionA ?? link.cgp.fuseA;
      items.push(...fuseSymbol(feedX, y, rowHeight));
      const place = link.meters.placement === "cpm" ? "CPM" : link.cgp.present ? "CGP" : "Fusibles de seguridad";
      side(y + rowHeight / 2 + 2, `${place}${fuseA !== null ? ` · fusibles ${formatCompact(fuseA)} A` : ""}`);
      y += rowHeight;
    }
    items.push(...meterSymbol(feedX, y, rowHeight + 4));
    side(y + (rowHeight + 4) / 2 + 2, "Contador");
    y += rowHeight + 4;
    // Derivación individual
    const diHeight = rowHeight + 6;
    items.push(vline(feedX, y, y + diHeight));
    const diParts = [
      `${conductorsText(supplyType, link.di.sectionMm2)} mm² ${link.di.material === "copper" ? "Cu" : "Al"}`.trim(),
      link.di.cable.trim(),
      link.di.conduitMm !== null ? `tubo Ø${formatCompact(link.di.conduitMm)}` : "",
      link.di.lengthM !== null ? `${formatCompact(link.di.lengthM)} m` : "",
    ].filter(Boolean);
    side(y + diHeight / 2 - 1, "Derivación individual", true);
    side(y + diHeight / 2 + size + 0.5, diParts.join(" · "));
    if (result.di.dropPercent !== null) side(y + diHeight / 2 + 2 * size + 2, `ΔU = ${formatCompact(result.di.dropPercent, 2)} %`);
    y += diHeight;
  } else {
    items.push(label(feedX, y + small, "De la derivación individual", small, { align: "center", color: GREY }));
    y += small + 2;
    items.push(vline(feedX, y, y + 4));
    y += 4;
  }

  // ----- Interruptor general -----
  if (!options.continuation) {
    items.push(...switchSymbol(feedX, y, rowHeight, true));
    const mainParts = ["IGA", POLES[supplyType]];
    if (board.mainBreakerA !== null) mainParts.push(`${formatCompact(board.mainBreakerA)} A`);
    if (board.mainBreakingKa !== null) mainParts.push(`${formatCompact(board.mainBreakingKa)} kA`);
    side(y + rowHeight / 2 + 2, mainParts.join(" · "), true);
    y += rowHeight;

    if (board.mainRcd.present) {
      items.push(...rcdSymbol(feedX, y, rowHeight));
      side(y + rowHeight / 2 + 2, `Diferencial general · ${rcdText(board.mainRcd, supplyType)}`);
      y += rowHeight;
    }
  }

  // ----- Barra principal -----
  items.push(vline(feedX, y, y + 5));
  y += 5;
  const busLeft = groupSpans.length > 0 ? groupSpans[0].centre : feedX;
  const busRight = groupSpans.length > 0 ? groupSpans[groupSpans.length - 1].centre : feedX;
  let busStart = busLeft;
  let busEnd = busRight;
  if (board.surge.trim() && !options.continuation) {
    // El descargador cuelga de la barra, a la izquierda del primer grupo
    const surgeX = Math.max(box.x + 8, busLeft - Math.min(pitch, 30));
    busStart = Math.min(busStart, surgeX);
    items.push(...surgeSymbol(surgeX, y));
    // Su rótulo va a la izquierda, en la franja libre entre las dos barras; si no hay sitio, no se pone
    const room = surgeX - 7 - box.x;
    if (!compact && room >= 70) {
      const lines = wrapText(`Sobretensiones: ${board.surge.trim()}`, Math.min(room, 150), small).slice(0, 3);
      lines.forEach((line, index) => items.push(label(surgeX - 7, y + 9 + index * (small + 1), line, small, { color: GREY, align: "right" })));
    }
  }
  busStart = Math.min(busStart, feedX);
  busEnd = Math.max(busEnd, feedX);
  if (busEnd > busStart) items.push(hline(busStart, busEnd, y, 1.2));

  // ----- Diferenciales, barras de grupo y automáticos -----
  const rcdTop = y;
  const groupBusY = rcdTop + rowHeight + 6;
  const breakerTop = groupBusY;
  const breakerBottom = breakerTop + rowHeight;
  const labelTop = breakerBottom + (compact ? 10 : 13);
  const earthNoteHeight = compact ? 0 : size + 6;
  const labelSpace = Math.max(20, box.y + box.height - labelTop - earthNoteHeight - 2);

  for (const { group, centers, centre } of groupSpans) {
    if (group.rcd) {
      items.push(...rcdSymbol(centre, rcdTop, rowHeight + 6));
      const name = `ID${group.rcdNumber ?? ""}${group.continued ? " (sigue)" : ""}`;
      const detail = rcdText(group.rcd, supplyType, compact ? undefined : group.rcd.type);
      const room = Math.max(centers.length * pitch - 12, 30);
      items.push(label(centre + 5, rcdTop + rowHeight * 0.42, name, size, { bold: true }));
      items.push(label(centre + 5, rcdTop + rowHeight * 0.42 + small + 1, truncateText(sanitizeText(detail), room + pitch * 0.4, small), small));
    } else {
      items.push(vline(centre, rcdTop, groupBusY));
      items.push(label(centre + 4, rcdTop + rowHeight * 0.5, board.mainRcd.present ? "Solo ID general" : "Sin diferencial", small, { color: GREY }));
    }
    if (centers.length > 1) items.push(hline(centers[0], centers[centers.length - 1], groupBusY, 1));

    group.circuits.forEach((circuit, index) => {
      const x = centers[index];
      items.push(...switchSymbol(x, breakerTop, rowHeight, true));
      if (circuit.protectionA !== null) {
        items.push(label(x + 3.5, breakerTop + rowHeight * 0.5, `${formatCompact(circuit.protectionA)} A`, small));
      }
      if (circuit.lineType !== supplyType || !compact) {
        items.push(label(x + 3.5, breakerTop + rowHeight * 0.5 + small + 0.5, POLES[circuit.lineType], small - 0.6, { color: GREY }));
      }
      // Salida del circuito con su flecha
      const arrowY = labelTop - 3;
      items.push(vline(x, breakerBottom, arrowY - 3));
      items.push({ kind: "polyline", points: [x - 1.8, arrowY - 3.4, x + 1.8, arrowY - 3.4, x, arrowY], closed: true, fill: BLACK });

      // Rótulos en vertical: nombre del circuito y, debajo, cable y tubo
      const title = [circuit.code.trim(), circuit.name.trim()].filter(Boolean).join(" ");
      const cable = [
        conductorsText(circuit.lineType, circuit.sectionMm2) ? `${conductorsText(circuit.lineType, circuit.sectionMm2)} mm²` : "",
        circuit.conduitMm !== null ? `Ø${formatCompact(circuit.conduitMm)}` : "",
        circuit.powerW !== null ? `${formatCompact(circuit.powerW)} W` : "",
        !compact && circuit.lengthM !== null ? `${formatCompact(circuit.lengthM)} m` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      const twoLines = pitch >= 2 * size + 6;
      const firstX = twoLines ? x - 1.2 : x + size * 0.35;
      items.push({
        kind: "text",
        x: firstX,
        y: labelTop,
        text: truncateText(sanitizeText(twoLines ? title : `${title} · ${cable}`), labelSpace, size, "bold"),
        size,
        font: "bold",
        vertical: true,
        align: "right",
      });
      if (twoLines) {
        items.push({
          kind: "text",
          x: x + small + 0.6,
          y: labelTop,
          text: truncateText(sanitizeText(cable), labelSpace, small),
          size: small,
          vertical: true,
          align: "right",
        });
      }
    });
  }

  // ----- Puesta a tierra -----
  if (!compact) {
    const earthParts = [
      link.earth.electrode.trim() ? `Toma de tierra: ${link.earth.electrode.trim()}` : "Toma de tierra",
      link.earth.resistanceOhm !== null ? `R = ${formatCompact(link.earth.resistanceOhm, 1)} Ω` : "",
      result.earth.maxResistanceOhm !== null ? `máximo ${formatCompact(result.earth.maxResistanceOhm, 0)} Ω` : "",
    ].filter(Boolean);
    const earthY = box.y + box.height - 3;
    items.push(...earthSymbol(box.x + 6, earthY - 9));
    items.push(label(box.x + 16, earthY - 1, truncateText(sanitizeText(earthParts.join(" · ")), box.width - 20, size), size));
  }

  return items;
}

/** Diagrama de bloques para el recuadro del impreso cuando el unifilar no cabe en él. */
export function drawBlockDiagram(dossier: Dossier, box: Box): PageItem[] {
  const items: PageItem[] = [];
  const size = 7;
  const blockWidth = Math.min(170, box.width * 0.34);
  const blockHeight = 26;
  const centreY = box.y + box.height / 2;
  const blocks = [
    dossier.link.meters.placement === "cpm" ? "Caja de protección y medida" : "Contador",
    "Cuadro general de mando y protección",
  ];
  const gap = 46;
  const total = blocks.length * blockWidth + (blocks.length - 1) * gap;
  let x = box.x + (box.width - total) / 2;
  blocks.forEach((name, index) => {
    items.push({ kind: "rect", x, y: centreY - blockHeight / 2, w: blockWidth, h: blockHeight, stroke: BLACK, width: 0.8 });
    items.push(label(x + blockWidth / 2, centreY + 2.4, truncateText(name, blockWidth - 8, size), size, { align: "center", bold: true }));
    if (index < blocks.length - 1) {
      items.push(hline(x + blockWidth, x + blockWidth + gap, centreY, 0.8));
      items.push(label(x + blockWidth + gap / 2, centreY - 3, "DI", size - 1, { align: "center" }));
    }
    x += blockWidth + gap;
  });
  const circuits = dossier.circuits.length;
  const note = `${circuits} ${circuits === 1 ? "circuito" : "circuitos"} · el esquema unifilar completo va en la hoja adjunta`;
  items.push(label(box.x + box.width / 2, centreY + blockHeight / 2 + 14, note, size - 0.5, { align: "center", color: GREY }));
  return items;
}
