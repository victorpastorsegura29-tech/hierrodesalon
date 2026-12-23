// «Guardar imagen»: lo que se ve en el modelo, en una lámina limpia para
// mandársela a un cliente.
//
// El motor dibuja la misma vista con más píxeles y cuenta lo que lleva encima
// (rótulos, cotas, aro de lo elegido y escala). Aquí se juntan en un lienzo y
// se les pone un pie con el plano, los circuitos que se ven y la empresa.

import { fitLogo } from "@/lib/marca/marca";
import { MEASURE_COLORS, paintMeasures, type MeasureDrawing } from "./medir-vista";
import type { LabelLayer } from "./rotulos";

/** Lo que se ve en el visor ahora mismo. Todas las medidas, en píxeles de la vista. */
export interface ViewerSnapshot {
  /** Copia del modelo, a `scale` píxeles por píxel de la vista. */
  picture: HTMLCanvasElement;
  scale: number;
  width: number;
  height: number;
  night: boolean;
  labels: ReturnType<LabelLayer["shownLabels"]>;
  marker: { x: number; y: number } | null;
  measures: MeasureDrawing;
  /** Regla (solo en las vistas a escala: planta, alzados e isométrica). */
  scaleBar: { text: string; widthPx: number } | null;
  /** Qué se ve: la planta, la estancia y la vista. */
  caption: string;
  furniture: boolean;
  /** Circuitos o redes que se ven, con su color. */
  legend: Array<{ label: string; color: string }>;
}

/** Con qué marca sale la imagen. */
export interface ImageBrand {
  /** `true`: con el logo de la empresa y sin la marca de la web. */
  own: boolean;
  name: string;
  contact: string;
  logo: { src: string; width: number; height: number } | null;
}

export interface ImageText {
  /** Nombre del plano. */
  title: string;
  date: string;
  /** Nombre y dirección de la web. */
  site: { name: string; address: string };
  brand: ImageBrand;
}

/** Nombre del plano para el título: el del archivo, sin su terminación y con espacios («piso-3_dorm.dxf», «Piso 3 dorm»). */
export function planTitle(files: ReadonlyArray<{ name: string }>): string {
  const names = files.map(({ name }) => {
    const bare = name.replace(/\.[a-z0-9]{2,4}$/i, "").trim();
    const spaced = /\s/.test(bare) ? bare : bare.replace(/[-_]+/g, " ").trim();
    return spaced.charAt(0).toUpperCase() + spaced.slice(1);
  });
  return names.filter(Boolean).join(" + ") || "Modelo de la instalación";
}

/** Colores del pie y de los rótulos, de día y de noche. */
const PALETTE = {
  day: { stage: "#f4f5f0", paper: "#ffffff", ink: "#0e1110", muted: "#4f5650", line: "#daddd4", label: "rgba(255,255,255,0.88)", box: "#0e1110", stroke: "#f4f5f0", dot: "#d7f53b" },
  night: { stage: "#060807", paper: "#141816", ink: "#f1f3ee", muted: "#a3aba5", line: "#29302c", label: "rgba(20,24,22,0.88)", box: "#d7f53b", stroke: "#0e1110", dot: "#0e1110" },
} as const;

/**
 * Medidas del pie. Se compone a su propio ancho y se lleva al de la imagen: en
 * una estrecha la letra no se queda enana, ni gigante en una ancha. Por debajo
 * de `sideBySide` la marca va debajo de la leyenda, y no al lado del título.
 */
const FOOTER = { minWidth: 560, maxWidth: 1180, sideBySide: 640, pad: 20, titleRow: 21, legendRow: 20, legendGap: 18, brandHeight: 34 } as const;

export interface LegendItem {
  label: string;
  color: string;
  x: number;
  row: number;
}

/** Reparte la leyenda en filas de como mucho `width`. */
export function wrapLegend(items: ReadonlyArray<{ label: string; color: string }>, width: number, measure: (text: string) => number): { items: LegendItem[]; rows: number } {
  const placed: LegendItem[] = [];
  let x = 0;
  let row = 0;
  for (const { label, color } of items) {
    const wide = 14 + measure(label);
    if (x > 0 && x + wide > width) {
      x = 0;
      row++;
    }
    placed.push({ label, color, x, row });
    x += wide + FOOTER.legendGap;
  }
  return { items: placed, rows: items.length === 0 ? 0 : row + 1 };
}

const fontOf = (name: string, fallback: string): string => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** Símbolo de la web: el contacto abierto (mismas medidas que `components/layout/logo.tsx`). */
function drawMark(context: CanvasRenderingContext2D, x: number, y: number, size: number, colors: { box: string; stroke: string; dot: string }) {
  context.save();
  context.translate(x, y);
  context.scale(size / 64, size / 64);
  context.beginPath();
  context.roundRect(0, 0, 64, 64, 14);
  context.clip();
  context.fillStyle = colors.box;
  context.fillRect(0, 0, 64, 64);
  context.strokeStyle = colors.stroke;
  context.lineWidth = 9;
  context.lineCap = "round";
  context.beginPath();
  context.moveTo(-8, 40);
  context.lineTo(21, 40);
  context.moveTo(47, 40);
  context.lineTo(72, 40);
  context.moveTo(21, 40);
  const open = (40 * Math.PI) / 180;
  context.lineTo(21 + 26 * Math.cos(open), 40 - 26 * Math.sin(open));
  context.stroke();
  context.fillStyle = colors.dot;
  context.beginPath();
  context.arc(47, 40, 7, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

/** Texto recortado con puntos suspensivos para que quepa. */
export function clipText(text: string, width: number, measure: (text: string) => number): string {
  if (measure(text) <= width) return text;
  let end = text.length;
  while (end > 1 && measure(`${text.slice(0, end).trimEnd()}…`) > width) end--;
  return `${text.slice(0, end).trimEnd()}…`;
}

/** Parte un texto en como mucho `rows` renglones de `width`; lo que no cabe acaba en puntos suspensivos. */
export function wrapText(text: string, width: number, rows: number, measure: (text: string) => number): string[] {
  const lines: string[] = [];
  let rest = text.trim().split(/\s+/);
  while (rest.length > 0 && lines.length < rows) {
    let count = 1;
    while (count < rest.length && measure(rest.slice(0, count + 1).join(" ")) <= width) count++;
    const last = lines.length === rows - 1;
    lines.push(clipText((last ? rest : rest.slice(0, count)).join(" "), width, measure));
    rest = rest.slice(count);
  }
  return lines;
}

async function loadLogo(brand: ImageBrand): Promise<HTMLImageElement | null> {
  if (!brand.own || !brand.logo) return null;
  const image = new Image();
  image.src = brand.logo.src;
  try {
    await image.decode();
    return image;
  } catch {
    return null;
  }
}

/** Compone la lámina y la devuelve en PNG. */
export async function composeImage(shot: ViewerSnapshot, text: ImageText): Promise<Blob> {
  await document.fonts?.ready;
  const logo = await loadLogo(text.brand);
  const sans = fontOf("--font-sans", "system-ui, sans-serif");
  const mono = fontOf("--font-mono", "ui-monospace, monospace");
  const display = fontOf("--font-display", "Arial, sans-serif");
  const colors = shot.night ? PALETTE.night : PALETTE.day;

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Sin lienzo");

  // Lo que ocupa el pie, con su propia medida.
  const outputWidth = Math.round(shot.width * shot.scale);
  const footWidth = Math.min(FOOTER.maxWidth, Math.max(FOOTER.minWidth, shot.width));
  const footScale = outputWidth / footWidth;
  const inner = footWidth - 2 * FOOTER.pad;
  const beside = footWidth >= FOOTER.sideBySide;
  const widthOf = (font: string) => (value: string) => {
    context.font = font;
    return context.measureText(value).width;
  };
  const titleFont = `700 16px ${sans}`;
  const captionFont = `500 13px ${sans}`;
  const legendFont = `500 12.5px ${sans}`;
  const smallFont = `500 11px ${sans}`;
  const brandBox = { height: FOOTER.brandHeight, sans, display, colors };
  const brandWidth = drawBrand(context, text, logo, { ...brandBox, x: 0, top: 0, right: true, dry: true });
  const titleRoom = beside ? inner - brandWidth - 24 : inner;
  const title = wrapText(text.title, titleRoom, 2, widthOf(titleFont));
  const captionTop = 31 + (title.length - 1) * FOOTER.titleRow + 18;
  const legend = wrapLegend(shot.legend, inner, widthOf(legendFont));
  const legendTop = captionTop + 17;
  const legendEnd = legendTop + legend.rows * FOOTER.legendRow + (legend.rows > 0 ? 8 : -4);
  // En una imagen estrecha, la marca y la fecha comparten el último renglón.
  const smallTop = beside || brandWidth === 0 ? legendEnd : legendEnd + 8 + FOOTER.brandHeight + 10;
  const notes = [shot.furniture ? "Muebles de ejemplo: no salen del plano" : "", !text.brand.own && text.brand.name ? `Hecho con ${text.site.name} · ${text.site.address}` : ""].filter(Boolean).join("  ·  ");
  const footHeight = smallTop + 26;

  const pictureHeight = Math.round(shot.height * shot.scale);
  canvas.width = outputWidth;
  canvas.height = pictureHeight + Math.round(footHeight * footScale);

  // El modelo, con sus rótulos y sus cotas.
  context.fillStyle = colors.stage;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(shot.picture, 0, 0, outputWidth, pictureHeight);
  context.save();
  context.beginPath();
  context.rect(0, 0, outputWidth, pictureHeight);
  context.clip();
  context.scale(shot.scale, shot.scale);
  drawLabels(context, shot, colors, sans);
  if (shot.marker) drawMarker(context, shot.marker);
  paintMeasures(context, shot.measures, mono);
  if (shot.scaleBar) drawScaleBar(context, shot, colors, mono);
  context.restore();

  // El pie.
  context.save();
  context.translate(0, pictureHeight);
  context.scale(footScale, footScale);
  context.fillStyle = colors.paper;
  context.fillRect(0, 0, footWidth, footHeight + 1);
  context.fillStyle = colors.line;
  context.fillRect(0, 0, footWidth, 1);
  context.textBaseline = "alphabetic";
  const right = footWidth - FOOTER.pad;
  drawBrand(context, text, logo, { ...brandBox, x: beside ? right : FOOTER.pad, top: beside ? 16 : legendEnd + 8, right: beside });
  context.textAlign = "left";
  context.fillStyle = colors.ink;
  context.font = titleFont;
  title.forEach((line, row) => context.fillText(line, FOOTER.pad, 31 + row * FOOTER.titleRow));
  const caption = clipText(shot.caption, titleRoom, widthOf(captionFont));
  context.font = captionFont;
  context.fillStyle = colors.muted;
  context.fillText(caption, FOOTER.pad, captionTop);
  for (const item of legend.items) {
    const y = legendTop + item.row * FOOTER.legendRow;
    context.fillStyle = item.color;
    context.beginPath();
    context.arc(FOOTER.pad + item.x + 4.5, y + 7, 4.5, 0, Math.PI * 2);
    context.fill();
    context.font = legendFont;
    context.fillStyle = colors.ink;
    context.fillText(item.label, FOOTER.pad + item.x + 14, y + 11.5);
  }
  const small = clipText(notes, inner - widthOf(smallFont)(text.date) - 16, widthOf(smallFont));
  context.font = smallFont;
  context.fillStyle = colors.muted;
  context.fillText(small, FOOTER.pad, smallTop + 12);
  context.textAlign = "right";
  context.fillText(text.date, right, smallTop + 12);
  context.restore();

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Sin imagen"))), "image/png"));
}

type Colors = (typeof PALETTE)[keyof typeof PALETTE];

/** Rótulos como los de la página: tarjeta clara con el nombre y, debajo, su dato. */
function drawLabels(context: CanvasRenderingContext2D, shot: ViewerSnapshot, colors: Colors, sans: string) {
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const label of shot.labels) {
    const dark = label.kind === "floor";
    context.save();
    context.shadowColor = "rgba(0,0,0,0.12)";
    context.shadowBlur = 3 * shot.scale;
    context.shadowOffsetY = shot.scale;
    context.fillStyle = dark ? colors.ink : colors.label;
    context.beginPath();
    context.roundRect(label.x, label.y, label.width, label.height, 6);
    context.fill();
    context.restore();
    const cx = label.x + label.width / 2;
    const middle = label.y + label.height / 2;
    context.fillStyle = dark ? colors.paper : colors.ink;
    context.font = `600 13px ${sans}`;
    context.fillText(label.title, cx, label.subtitle ? middle - 7 : middle + 0.5);
    if (!label.subtitle) continue;
    context.font = `400 11.5px ${sans}`;
    context.fillStyle = dark ? colors.paper : colors.muted;
    context.fillText(label.subtitle, cx, middle + 8);
  }
}

/** Aro del mecanismo elegido. */
function drawMarker(context: CanvasRenderingContext2D, { x, y }: { x: number; y: number }) {
  for (const [radius, width, color] of [
    [10, 6, MEASURE_COLORS.ink],
    [10, 3, MEASURE_COLORS.accent],
  ] as const) {
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.lineWidth = width;
    context.strokeStyle = color;
    context.stroke();
  }
}

function drawScaleBar(context: CanvasRenderingContext2D, shot: ViewerSnapshot, colors: Colors, mono: string) {
  const bar = shot.scaleBar!;
  const x = 16;
  const y = shot.height - 18;
  context.font = `600 12px ${mono}`;
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  const room = bar.widthPx + 10 + context.measureText(bar.text).width;
  context.fillStyle = colors.label;
  context.beginPath();
  context.roundRect(x - 8, y - 14, room + 16, 24, 6);
  context.fill();
  context.strokeStyle = colors.ink;
  context.lineWidth = 2;
  context.lineCap = "butt";
  context.beginPath();
  context.moveTo(x + 1, y - 5);
  context.lineTo(x + 1, y + 1);
  context.lineTo(x + bar.widthPx - 1, y + 1);
  context.lineTo(x + bar.widthPx - 1, y - 5);
  context.stroke();
  context.fillStyle = colors.ink;
  context.fillText(bar.text, x + bar.widthPx + 10, y + 1);
}

interface BrandBox {
  /** Borde por el que se alinea: el derecho (`right`) o el izquierdo. */
  x: number;
  right: boolean;
  top: number;
  height: number;
  sans: string;
  display: string;
  colors: Colors;
  /** Solo medir, sin pintar. */
  dry?: boolean;
}

/** La empresa (o la web) en el pie. Devuelve lo que ocupa a lo ancho. */
function drawBrand(context: CanvasRenderingContext2D, text: ImageText, logo: HTMLImageElement | null, { x, right, top, height, sans, display, colors, dry }: BrandBox): number {
  const { brand, site } = text;
  if (logo && brand.logo) {
    const size = fitLogo(brand.logo, 150, height);
    // Un logo con letra oscura se pierde en el pie de noche: lleva su papel.
    const paper = colors === PALETTE.night ? 6 : 0;
    const wide = size.width + 2 * paper;
    if (dry) return wide;
    const left = right ? x - wide : x;
    const y = top + (height - size.height) / 2;
    if (paper) {
      context.fillStyle = "#ffffff";
      context.beginPath();
      context.roundRect(left, y - 4, wide, size.height + 8, 5);
      context.fill();
    }
    context.drawImage(logo, left + paper, y, size.width, size.height);
    return wide;
  }
  if (!brand.name && brand.own) return 0;
  const measured = (font: string, value: string): number => {
    context.font = font;
    return context.measureText(value).width;
  };
  // Dos renglones: el nombre y, debajo, cómo encontrarla. La web lleva además su símbolo.
  const ours = !brand.name;
  const nameFont = ours ? `800 17px ${display}` : `700 14px ${sans}`;
  const smallFont = `500 12px ${sans}`;
  const name = ours ? site.name : clipText(brand.name, 240, (value) => measured(nameFont, value));
  const contact = ours ? site.address : clipText(brand.contact, 240, (value) => measured(smallFont, value));
  const mark = ours ? height + 10 : 0;
  const wide = mark + Math.max(measured(nameFont, name), measured(smallFont, contact));
  if (dry) return wide;
  context.textAlign = right ? "right" : "left";
  const at = right ? x : x + mark;
  context.font = nameFont;
  context.fillStyle = colors.ink;
  context.fillText(name, at, top + (contact ? 15 : 22));
  context.font = smallFont;
  context.fillStyle = colors.muted;
  context.fillText(contact, at, top + 32);
  if (ours) drawMark(context, right ? x - wide : x, top, height, colors);
  return wide;
}
