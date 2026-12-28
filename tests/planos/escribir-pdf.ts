// «Impresora» de planos a PDF para las pruebas: hace con un DXF lo mismo que
// «Exportar a PDF» de un programa de CAD. Cada capa puede ir como capa del PDF
// (grupo de contenido opcional) o perderse, los arcos van como curvas o como
// muchos tramos rectos, y se añaden marco, cajetín con la escala y leyenda de
// símbolos si se pide. Escribe un PDF mínimo pero válido, sin comprimir.

import { classifyLayer } from "@/lib/planos/clasificar";
import { flattenDxf, type FlatPlan } from "@/lib/planos/aplanar";
import { parseDxf, type Point2 } from "@/lib/planos/dxf";

export interface PrintOptions {
  /** Denominador de la escala (50 = 1:50). */
  scale: number;
  /** Unidad del DXF en metros (0,001 si está en mm). */
  unitM: number;
  /** Guardar las capas en el PDF. */
  layers: boolean;
  /** Arcos como muchos tramos rectos en lugar de curvas. */
  tessellateArcs: boolean;
  /** Marco y cajetín con «ESCALA 1:xx». */
  titleBlock: boolean;
  /** Escribir la escala en el cajetín (si hay cajetín). */
  writeScale: boolean;
  /** Leyenda: un dibujo de cada bloque con su texto, fuera de la planta. */
  legend: Record<string, string> | null;
  /** Grosor de los muros y del resto, en mm de papel. */
  wallWidthMm: number;
  thinWidthMm: number;
  /** Escala que se escribe en el cajetín, si no es la del dibujo (un plano impreso en otro papel). */
  writtenScale?: number;
  /** Guardar la hoja tumbada con su giro aparte (`/Rotate`): en pantalla se ve igual. */
  rotate?: 90 | 180 | 270;
  /** Texto de letra SHX, que AutoCAD guarda aparte como comentario, a 40 mm de la esquina de abajo. */
  shxText?: string;
}

const PT_PER_MM = 72 / 25.4;

/** Texto de PDF entre paréntesis, en WinAnsi. */
function pdfString(text: string): string {
  let out = "";
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (char === "(" || char === ")" || char === "\\") out += `\\${char}`;
    else if (code < 32 || code > 255) out += "?";
    else out += char;
  }
  return `(${out})`;
}

const f = (value: number) => (Math.round(value * 1000) / 1000).toFixed(3);

/** Curvas de Bézier de un arco (de `from` a `from + sweep`, en radianes, sentido antihorario). */
function arcBeziers(center: Point2, radius: number, from: number, sweep: number): Array<[Point2, Point2, Point2, Point2]> {
  const parts = Math.max(1, Math.ceil(sweep / (Math.PI / 2) - 1e-9));
  const step = sweep / parts;
  const k = (4 / 3) * Math.tan(step / 4);
  const out: Array<[Point2, Point2, Point2, Point2]> = [];
  for (let i = 0; i < parts; i++) {
    const a0 = from + i * step;
    const a1 = a0 + step;
    const p0 = { x: center.x + radius * Math.cos(a0), y: center.y + radius * Math.sin(a0) };
    const p3 = { x: center.x + radius * Math.cos(a1), y: center.y + radius * Math.sin(a1) };
    const c1 = { x: p0.x - k * radius * Math.sin(a0), y: p0.y + k * radius * Math.cos(a0) };
    const c2 = { x: p3.x + k * radius * Math.sin(a1), y: p3.y - k * radius * Math.cos(a1) };
    out.push([p0, c1, c2, p3]);
  }
  return out;
}

/** Imprime un DXF (texto) en una página de PDF. Devuelve los bytes del PDF. */
export function printDxfToPdf(dxf: string, options: PrintOptions): Uint8Array {
  const plan: FlatPlan = flattenDxf(parseDxf(dxf));
  // Del dibujo (unidades del DXF) al papel (puntos de PDF).
  const paperMm = (value: number) => (value * options.unitM * 1000) / options.scale;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (p: Point2) => {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  };
  for (const segment of plan.segments) {
    grow(segment.a);
    grow(segment.b);
  }
  const margin = 25;
  const legendEntries = options.legend ? Object.entries(options.legend) : [];
  const legendWidth = legendEntries.length > 0 ? 90 : 0;
  const drawW = paperMm(maxX - minX);
  const drawH = paperMm(maxY - minY);
  const pageW = Math.max(420, drawW + 2 * margin + legendWidth);
  const pageH = Math.max(297, drawH + 2 * margin + (options.titleBlock ? 50 : 0));
  const offsetY = options.titleBlock ? 50 : 0;
  const toPaper = (p: Point2): Point2 => ({
    x: (margin + paperMm(p.x - minX)) * PT_PER_MM,
    y: (margin + offsetY + paperMm(p.y - minY)) * PT_PER_MM,
  });

  // ----- Contenido, agrupado por capa -----
  const layerNames: string[] = [];
  const byLayer = new Map<string, string[]>();
  const out = (layer: string, command: string) => {
    let list = byLayer.get(layer);
    if (!list) {
      list = [];
      byLayer.set(layer, list);
      layerNames.push(layer);
    }
    list.push(command);
  };
  const widthOf = (layer: string) => (classifyLayer(layer) === "wall" ? options.wallWidthMm : options.thinWidthMm) * PT_PER_MM;
  const strokeLine = (layer: string, a: Point2, b: Point2) => out(layer, `${f(widthOf(layer))} w ${f(a.x)} ${f(a.y)} m ${f(b.x)} ${f(b.y)} l S`);
  const strokeArc = (layer: string, center: Point2, radius: number, from: number, sweep: number) => {
    if (options.tessellateArcs) {
      const steps = Math.max(8, Math.ceil(sweep / (Math.PI / 24)));
      const points: string[] = [];
      for (let i = 0; i <= steps; i++) {
        const angle = from + (sweep * i) / steps;
        points.push(`${f(center.x + radius * Math.cos(angle))} ${f(center.y + radius * Math.sin(angle))} ${i === 0 ? "m" : "l"}`);
      }
      out(layer, `${f(widthOf(layer))} w ${points.join(" ")} S`);
      return;
    }
    const beziers = arcBeziers(center, radius, from, sweep);
    const parts = [`${f(beziers[0][0].x)} ${f(beziers[0][0].y)} m`];
    for (const [, c1, c2, p3] of beziers) parts.push(`${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(p3.x)} ${f(p3.y)} c`);
    out(layer, `${f(widthOf(layer))} w ${parts.join(" ")} S`);
  };
  const text = (layer: string, at: Point2, heightPt: number, value: string, centered: boolean) => {
    // Courier: cada letra mide 0,6 veces la altura.
    const width = 0.6 * heightPt * value.length;
    const x = centered ? at.x - width / 2 : at.x;
    const y = centered ? at.y - heightPt / 3 : at.y;
    out(layer, `BT /F1 ${f(heightPt)} Tf 1 0 0 1 ${f(x)} ${f(y)} Tm ${pdfString(value)} Tj ET`);
  };

  const drawPlan = (shift: (p: Point2) => Point2, filter: (owner: number) => boolean, layerOverride?: string) => {
    for (const segment of plan.segments) if (filter(segment.owner)) strokeLine(layerOverride ?? segment.layer, shift(toPaper(segment.a)), shift(toPaper(segment.b)));
    for (const arc of plan.arcs) {
      if (!filter(arc.owner)) continue;
      const center = toPaper(arc.center);
      const start = toPaper(arc.start);
      const radius = Math.hypot(start.x - center.x, start.y - center.y);
      const from = Math.atan2(start.y - center.y, start.x - center.x);
      strokeArc(layerOverride ?? arc.layer, shift(center), radius, from, arc.sweep);
    }
    for (const circle of plan.circles) {
      if (!filter(circle.owner)) continue;
      const center = toPaper(circle.center);
      strokeArc(layerOverride ?? circle.layer, shift(center), paperMm(circle.radius) * PT_PER_MM, 0, 2 * Math.PI);
    }
  };
  drawPlan((p) => p, () => true);
  for (const item of plan.texts) {
    const heightPt = paperMm(item.height) * PT_PER_MM;
    if (heightPt <= 0.5) continue;
    text(item.layer, toPaper(item.position), heightPt, item.text, true);
  }

  // ----- Leyenda: un dibujo de cada bloque y su texto -----
  if (options.legend) {
    let row = 0;
    for (const [blockName, label] of legendEntries) {
      const index = plan.inserts.findIndex((insert) => insert.name === blockName && insert.parent === -1);
      if (index < 0) continue;
      const insert = plan.inserts[index];
      const origin = toPaper(insert.position);
      const target = { x: (pageW - legendWidth + 5) * PT_PER_MM, y: (pageH - margin - 12 * row) * PT_PER_MM };
      const shift = (p: Point2): Point2 => ({ x: p.x - origin.x + target.x, y: p.y - origin.y + target.y });
      const owned = (owner: number) => {
        let current = owner;
        while (current >= 0) {
          if (current === index) return true;
          current = plan.inserts[current].parent;
        }
        return false;
      };
      drawPlan(shift, owned, insert.layer);
      text("LEYENDA", { x: target.x + 8 * PT_PER_MM, y: target.y - 1.2 * PT_PER_MM }, 2.5 * PT_PER_MM, label, false);
      row++;
    }
  }

  // ----- Marco y cajetín -----
  if (options.titleBlock) {
    const m = 10 * PT_PER_MM;
    const W = pageW * PT_PER_MM;
    const H = pageH * PT_PER_MM;
    out("MARCO", `${f(0.7 * PT_PER_MM)} w ${f(m)} ${f(m)} ${f(W - 2 * m)} ${f(H - 2 * m)} re S`);
    const bx = W - m - 180 * PT_PER_MM;
    out("MARCO", `${f(0.35 * PT_PER_MM)} w ${f(bx)} ${f(m)} ${f(180 * PT_PER_MM)} ${f(30 * PT_PER_MM)} re S`);
    out("MARCO", `${f(0.35 * PT_PER_MM)} w ${f(bx)} ${f(m + 15 * PT_PER_MM)} m ${f(W - m)} ${f(m + 15 * PT_PER_MM)} l S`);
    text("MARCO", { x: bx + 5 * PT_PER_MM, y: m + 20 * PT_PER_MM }, 3.5 * PT_PER_MM, "PROYECTO DE INSTALACION ELECTRICA", false);
    if (options.writeScale) text("MARCO", { x: bx + 5 * PT_PER_MM, y: m + 5 * PT_PER_MM }, 3 * PT_PER_MM, `ESCALA 1:${options.writtenScale ?? options.scale}`, false);
  }

  // ----- Archivo -----
  const objects: string[] = [];
  const add = (body: string) => {
    objects.push(body);
    return objects.length;
  };
  const useLayers = options.layers;
  const ocgIds = new Map<string, number>();
  if (useLayers) for (const name of layerNames) ocgIds.set(name, add(`<< /Type /OCG /Name ${pdfString(name)} >>`));
  const content: string[] = [];
  for (const name of layerNames) {
    if (useLayers) content.push(`/OC /oc${ocgIds.get(name)} BDC`);
    content.push(...(byLayer.get(name) ?? []));
    if (useLayers) content.push("EMC");
  }
  // La hoja como se guarda: tumbada si lleva giro, y entonces con la esquina fuera del origen.
  const [W, H] = [pageW * PT_PER_MM, pageH * PT_PER_MM];
  const [left, bottom] = options.rotate ? [30, -40] : [0, 0];
  const lying = options.rotate === 90 || options.rotate === 270;
  const stored = {
    0: (x: number, y: number) => [x, y],
    90: (x: number, y: number) => [H - y, x],
    180: (x: number, y: number) => [W - x, H - y],
    270: (x: number, y: number) => [y, W - x],
  }[options.rotate ?? 0];
  const place = (x: number, y: number) => stored(x, y).map((value, axis) => value + [left, bottom][axis]);
  if (options.rotate) {
    const [e, g] = place(0, 0);
    const [ax, ay] = place(1, 0);
    const [cx, cy] = place(0, 1);
    content.unshift(`${[ax - e, ay - g, cx - e, cy - g, e, g].map(f).join(" ")} cm`);
  }
  let annotations = "";
  if (options.shxText) {
    const [height, width] = [3 * PT_PER_MM, 0.6 * 3 * PT_PER_MM * options.shxText.length];
    const [x, y] = [40 * PT_PER_MM, 40 * PT_PER_MM];
    const id = add(`<< /Type /Annot /Subtype /Square /Rect [${[...place(x, y), ...place(x + width, y + height)].map(f).join(" ")}] /T (AutoCAD SHX Text) /Contents ${pdfString(options.shxText)} >>`);
    annotations = `/Annots [${id} 0 R]`;
  }
  const sheet = `/MediaBox [${[left, bottom, left + (lying ? H : W), bottom + (lying ? W : H)].map(f).join(" ")}]${options.rotate ? ` /Rotate ${options.rotate}` : ""}`;
  const stream = `0 0 0 RG 0 0 0 rg 1 J 1 j\n${content.join("\n")}\n`;
  const contentId = add(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
  const fontId = add("<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>");
  const properties = useLayers ? `/Properties << ${[...ocgIds].map(([, id]) => `/oc${id} ${id} 0 R`).join(" ")} >>` : "";
  const pagesId = objects.length + 2;
  const pageId = add(
    `<< /Type /Page /Parent ${pagesId} 0 R ${sheet} ${annotations} /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> ${properties} >> >>`,
  );
  add(`<< /Type /Pages /Kids [${pageId} 0 R] /Count 1 >>`);
  const ocProperties = useLayers ? `/OCProperties << /OCGs [${[...ocgIds.values()].map((id) => `${id} 0 R`).join(" ")}] /D << /Order [${[...ocgIds.values()].map((id) => `${id} 0 R`).join(" ")}] >> >>` : "";
  const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R ${ocProperties} >>`);

  let body = "%PDF-1.6\n%\xe2\xe3\xcf\xd3\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(body.length);
  for (let i = 0; i < body.length; i++) bytes[i] = body.charCodeAt(i) & 0xff;
  return bytes;
}
