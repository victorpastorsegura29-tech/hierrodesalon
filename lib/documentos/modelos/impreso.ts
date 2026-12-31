// Lo que comparten los certificados oficiales de las comunidades: escribir en
// sus casillas, apuntar lo que no cabe y montar el archivo con su fondo.

import { protectiveConductorSection } from "@/lib/calc/seccion-cable";
import { formatCompact } from "@/lib/formato";
import { fieldCross, fieldText, INK, type Box, type DocFile, type DocPage, type FieldTextOptions, type FormField, type OverflowNote, type PageItem } from "../pagina";
import type { Dossier, Line, Rcd } from "../tipos";
import { cableRatedKv, num } from "./comunes";
import { KIND_NAMES } from "./hojas";

export const MONTHS_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"] as const;

export type Rect = readonly [x: number, y: number, w: number, h: number];

/** Casilla de texto medida en el dibujo del impreso (los que no son un formulario). */
export function textCell(page: number, [x, y, w, h]: Rect, extra: Partial<FormField> = {}): FormField {
  return { page, x, y, w, h, kind: "text", ...extra };
}

/** Cuadradito de marcar medido en el dibujo del impreso. */
export function checkCell(page: number, [x, y, w, h]: Rect): FormField {
  return { page, x, y, w, h, kind: "check" };
}

export interface FormWriter {
  pages: PageItem[][];
  overflow: OverflowNote[];
  put(field: FormField, label: string, value: string | number | null, options?: FieldTextOptions): void;
  cross(field: FormField, on: boolean): void;
  /** Rellena el círculo de una opción (los impresos que no llevan cuadraditos). */
  dot(circle: Box & { page: number }, radius: number): void;
}

/** Escribe en las casillas de un impreso de `pageCount` hojas, con letra de `size` puntos como mucho. */
export function formWriter(pageCount: number, size: number): FormWriter {
  const pages: PageItem[][] = Array.from({ length: pageCount }, () => []);
  const overflow: OverflowNote[] = [];
  return {
    pages,
    overflow,
    put(field, label, value, options) {
      const textValue = typeof value === "number" ? num(value) : (value ?? "");
      if (!textValue.trim()) return;
      const drawn = fieldText(field, textValue, { size, ...options });
      pages[field.page - 1].push(...drawn.items);
      if (drawn.truncated) overflow.push({ field: label, text: textValue });
    },
    cross(field, on) {
      if (on) pages[field.page - 1].push(...fieldCross(field));
    },
    dot(circle, radius) {
      pages[circle.page - 1].push({ kind: "circle", cx: circle.x + circle.w / 2, cy: circle.y + circle.h / 2, r: radius, fill: INK });
    },
  };
}

/** El certificado con su fondo, listo para la vista previa y el PDF. */
export function certificateFile(
  title: string,
  pages: PageItem[][],
  size: { width: number; height: number },
  files: { pdf: string; image: (page: number) => string },
): DocFile {
  return {
    title: `Certificado de instalación (${title})`,
    fileName: "certificado-de-instalacion",
    pages: pages.map(
      (items, index): DocPage => ({
        label: `Certificado de instalación, hoja ${index + 1} de ${pages.length}`,
        width: size.width,
        height: size.height,
        template: { pdf: files.pdf, pageIndex: index, image: files.image(index + 1) },
        items,
      }),
    ),
  };
}

/** Lugar y fecha de la firma, en trozos: «Zaragoza», «14», «diciembre», «2026». */
export function signatureParts(dossier: Dossier): { place: string; day: string; month: string; year: string } {
  const [year = "", month = "", day = ""] = dossier.signature.date.split("-");
  if (!year || !month || !day) return { place: dossier.signature.place, day: "", month: "", year: "" };
  return { place: dossier.signature.place, day: String(Number(day)), month: MONTHS_ES[Number(month) - 1] ?? "", year };
}

/** Resistencia de aislamiento medida, en kΩ (los impresos que la piden así; el expediente la lleva en MΩ). */
export function insulationKohm(dossier: Dossier): number | null {
  const { insulationMohm } = dossier.verification;
  return insulationMohm === null ? null : Math.round(insulationMohm * 1000);
}

/** «16/16/16»: secciones de fase, neutro y protección. */
export function sectionTriple(line: Pick<Line, "sectionMm2">): string {
  if (line.sectionMm2 === null) return "";
  const section = formatCompact(line.sectionMm2);
  return `${section}/${section}/${formatCompact(protectiveConductorSection(line.sectionMm2))}`;
}

/** Todos los diferenciales del cuadro: el general, si lo hay, y los demás. */
export function allRcds(board: Dossier["board"]): Array<Pick<Rcd, "ratedA" | "sensitivityMa">> {
  return [...(board.mainRcd.present ? [board.mainRcd] : []), ...board.rcds];
}

/** Valores distintos en una casilla: «25 / 40». */
export function distinct(values: ReadonlyArray<number | null>): string {
  const known = [...new Set(values.filter((value): value is number => value !== null))].sort((a, b) => a - b);
  return known.map((value) => formatCompact(value)).join(" / ");
}

/** Medidas y notas de la verificación, en frases, para la casilla de observaciones. */
export function verificationRemarks(dossier: Dossier, measures: { insulation?: boolean; earth?: boolean } = {}): string[] {
  const { verification } = dossier;
  const remarks: string[] = [];
  if (measures.insulation && verification.insulationMohm !== null) remarks.push(`Resistencia de aislamiento medida: ${num(verification.insulationMohm)} MΩ.`);
  if (measures.earth && verification.earthResistanceOhm !== null) remarks.push(`Resistencia de puesta a tierra medida: ${num(verification.earthResistanceOhm)} Ω.`);
  if (verification.notes.trim()) remarks.push(verification.notes.trim());
  return remarks;
}

/** Certificado oficial relleno, con lo que hay que decirle a quien lo firma. */
export interface CertificateResult {
  file: DocFile;
  overflow: OverflowNote[];
  /** Lo que queda en blanco y lo que hay que revisar, en frases. */
  blanks: string;
}

/** Tensión del cable como la escriben los certificados: «0,6/1 kV» o «450/750 V». */
export function cableLevel(cable: string): string {
  const rated = cableRatedKv(cable);
  return rated === "0,6/1" ? "0,6/1 kV" : rated ? "450/750 V" : "";
}

/** «Cobre» o «Aluminio». */
export function materialName(line: Pick<Line, "material">): string {
  return line.material === "copper" ? "Cobre" : "Aluminio";
}

/** Uso con las palabras del usuario o, si no ha puesto nada, la clase de instalación. */
export function siteUse(dossier: Dossier): string {
  return dossier.site.use.trim() || KIND_NAMES[dossier.kind];
}

/** Uso de un local de pública concurrencia cuando sus palabras lo dicen sin dudas. */
export function publicUse(use: string): "bar" | "hotel" | "hostel" | "nursery" | null {
  if (/\b(bar|restaurante|cafeter[ií]a|mes[oó]n|taberna|pizzer[ií]a)\b/i.test(use)) return "bar";
  if (/\bhotel\b/i.test(use)) return "hotel";
  if (/\bhostal\b/i.test(use)) return "hostel";
  if (/\bguarder[ií]a\b/i.test(use)) return "nursery";
  return null;
}
