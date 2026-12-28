// Lectura de planos en PDF. Los planos al azar del generador se «imprimen» a
// PDF como lo haría un programa de CAD (escribir-pdf.ts), con o sin capas,
// con los arcos como curvas o como tramos rectos, a 1:50 o 1:100, con o sin
// la escala escrita en el cajetín, y con una leyenda de símbolos. El lector
// tiene que sacar las mismas estancias (nombre y superficie) y el mismo
// número de puntos de cada tipo que el DXF original.
//
// Pasada larga:
//   PDF_DESDE=1 PDF_HASTA=300 npx vitest run tests/planos/pdf.test.ts

import { readFileSync } from "node:fs";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { analyzePlan } from "@/lib/planos/analizar";
import { normalizeName, type PointKind } from "@/lib/planos/clasificar";
import { writeDxf, type DrawItem } from "@/lib/planos/escribir-dxf";
import { generatePlan, type SpecKind } from "@/lib/planos/generador";
import { convertPdf, extractPdf, PdfError, type PdfJsLib } from "@/lib/planos/pdf";
import { convertPdfPage, scaleFromTexts, type PdfPage, type PdfPath } from "@/lib/planos/pdf-geometria";
import { randomPlanSpec } from "./aleatorio";
import { homeDxf, homeSpec } from "./casa-sencilla";
import { printDxfToPdf, type PrintOptions } from "./escribir-pdf";

const lib = pdfjs as unknown as PdfJsLib;
const FONTS = "node_modules/pdfjs-dist/standard_fonts/";
const LONG = 3_600_000;

/** Textos de leyenda como los de un plano de verdad. */
const LEGEND: Record<SpecKind, string> = {
  panel: "Cuadro general de mando y protección",
  light: "Punto de luz",
  switch: "Interruptor",
  socket: "Toma de corriente 16 A",
  cooker: "Toma de cocina 25 A",
  washer: "Toma para lavadora 20 A",
  dryer: "Toma para secadora",
  heating: "Toma para calefacción",
  airConditioning: "Toma para aire acondicionado",
  telecom: "Toma de TV",
};

/** Tipo de punto que da el lector para cada texto de la leyenda. */
const KIND_OF: Record<SpecKind, PointKind> = {
  panel: "panel",
  light: "light",
  switch: "switch",
  socket: "socket",
  cooker: "cooker",
  washer: "washer",
  dryer: "dryer",
  heating: "heating",
  airConditioning: "airConditioning",
  telecom: "telecom",
};

interface RoundTrip {
  problems: string[];
  scale: number;
  scaleSource: string;
}

/** Variante de impresión de cada semilla. */
function printFor(seed: number): Omit<PrintOptions, "unitM" | "legend" | "scale"> & { preferScale: number } {
  return {
    preferScale: seed % 3 === 0 ? 100 : 50,
    layers: seed % 2 === 1,
    tessellateArcs: seed % 5 === 2,
    titleBlock: seed % 7 !== 3,
    writeScale: seed % 4 !== 0,
    wallWidthMm: 0.5,
    thinWidthMm: 0.18,
  };
}

/** Genera el plano, lo imprime a PDF, lo lee y compara con la verdad. */
async function roundTrip(seed: number, hard = false): Promise<RoundTrip> {
  const spec = randomPlanSpec(seed, { hard });
  const print = printFor(seed);
  // Sin capas ni grosores distintos no hay forma de separar muebles de muros:
  // ese estilo (todo en la capa 0) solo se prueba con capas.
  if (spec.naming.id === "una-capa") print.layers = true;
  const generated = generatePlan(spec);
  // El generador dibuja igual cocina, lavadora, secadora, calefacción y aire:
  // en un PDF solo se distinguen por el dibujo, así que se les añade una raya distinta.
  const kindOfBlock = new Map<string, SpecKind>();
  for (const [kind, name] of Object.entries(spec.naming.blocks) as Array<[SpecKind, string]>) kindOfBlock.set(name, kind);
  const distinctBlocks = new Set(Object.values(spec.naming.blocks)).size === Object.keys(spec.naming.blocks).length;
  const unit = spec.unit === "mm" ? 0.001 : spec.unit === "cm" ? 0.01 : 1;
  if (distinctBlocks) {
    const extra: Partial<Record<SpecKind, number>> = { cooker: 1, washer: 2, dryer: 3, heating: 4, airConditioning: 5 };
    for (const block of generated.drawing.blocks) {
      const kind = kindOfBlock.get(block.name);
      const n = kind ? extra[kind] : undefined;
      if (!n) continue;
      const line: DrawItem = { type: "line", layer: "0", a: { x: -0.09 / unit, y: 0.16 / unit }, b: { x: (-0.09 + 0.03 * n) / unit, y: (0.16 + 0.04 * n) / unit } };
      block.items.push(line);
    }
  }
  const dxf = writeDxf(generated.drawing);
  const sizeM = Math.max(spec.xs[spec.xs.length - 1] - spec.xs[0], spec.ys[spec.ys.length - 1] - spec.ys[0]);
  const scale = sizeM / print.preferScale > 0.3 ? 100 : print.preferScale;
  const legend = distinctBlocks ? Object.fromEntries((Object.entries(spec.naming.blocks) as Array<[SpecKind, string]>).map(([kind, name]) => [name, LEGEND[kind]])) : null;
  const bytes = printDxfToPdf(dxf, { ...print, scale, unitM: unit, legend });
  if (process.env.PDF_DEBUG) (await import("node:fs")).writeFileSync("/tmp/exp/depurar.pdf", bytes);
  const plan = convertPdf(await extractPdf(bytes, lib, FONTS), null);
  const page = plan.pages[0];
  const analysis = analyzePlan(page.dxf);
  if (process.env.PDF_DEBUG) (await import("node:fs")).writeFileSync("/tmp/exp/depurar.dxf", page.dxf);
  if (process.env.PDF_DEBUG) console.log(page.symbols, analysis.points.map((point) => point.kind).join(" "), analysis.warnings.map((w) => w.message).join(" | "));

  const problems: string[] = [];
  const where = `semilla ${seed} (${spec.naming.id}, capas ${print.layers ? "sí" : "no"}, arcos ${print.tessellateArcs ? "en tramos" : "curvos"}, 1:${scale})`;
  // Sin la escala escrita, se deduce por las puertas; si no hay arcos de puerta, no se puede.
  const doorArcs = spec.doors.some((door) => door.symbol === "arc" || door.symbol === "bulge" || door.symbol === "block");
  const scaleKnown = print.titleBlock && print.writeScale;
  if (page.scale !== scale && (scaleKnown || doorArcs)) problems.push(`${where}: escala 1:${page.scale} (${page.scaleSource}) y es 1:${scale}`);
  if (page.scale !== scale) return { problems, scale: page.scale, scaleSource: page.scaleSource };
  if (page.scaleDispute) problems.push(`${where}: las puertas desmienten una escala que está bien`);

  const truth = generated.truth.rooms;
  if (analysis.rooms.length !== truth.length) {
    problems.push(`${where}: ${analysis.rooms.length} estancias y son ${truth.length} (${analysis.rooms.map((room) => `${room.name} ${room.areaM2.toFixed(2)}`).join(", ")})`);
  }
  for (const room of truth) {
    const label = normalizeName(room.label);
    const found = analysis.rooms.find((candidate) => (label === "" ? true : normalizeName(candidate.name) === label) && Math.abs(candidate.areaM2 - room.areaM2) <= Math.max(0.05, 0.005 * room.areaM2));
    if (!found) problems.push(`${where}: estancia «${room.label}» de ${room.areaM2.toFixed(2)} m² no sale`);
  }
  if (legend) {
    const expected: Record<string, number> = {};
    for (const point of generated.truth.points) expected[KIND_OF[point.kind]] = (expected[KIND_OF[point.kind]] ?? 0) + 1;
    const got: Record<string, number> = {};
    for (const point of analysis.points) got[point.kind] = (got[point.kind] ?? 0) + 1;
    for (const kind of new Set([...Object.keys(expected), ...Object.keys(got)])) {
      if ((expected[kind] ?? 0) !== (got[kind] ?? 0)) problems.push(`${where}: puntos «${kind}» ${got[kind] ?? 0} y son ${expected[kind] ?? 0}`);
    }
  }
  return { problems, scale: page.scale, scaleSource: page.scaleSource };
}

const from = Number(process.env.PDF_DESDE ?? 1);
const until = (short: number) => (process.env.PDF_HASTA ? Number(process.env.PDF_HASTA) : from + short - 1);

if (process.env.PDF_SEED) it("depurar", async () => console.log((await roundTrip(Number(process.env.PDF_SEED), process.env.PDF_HARD === "1")).problems), 60000);

describe("planos en PDF contra su medida exacta", () => {
  it("planos normales, con y sin capas, a 1:50 y 1:100", async () => {
    const problems: string[] = [];
    for (let seed = from; seed <= until(16); seed++) problems.push(...(await roundTrip(seed)).problems);
    expect(problems).toEqual([]);
  }, LONG);

  it("planos difíciles: pilares, huecos pegados a las esquinas y viviendas grandes", async () => {
    const problems: string[] = [];
    for (let seed = from; seed <= until(8); seed++) problems.push(...(await roundTrip(seed, true)).problems);
    expect(problems).toEqual([]);
  }, LONG);
});

// ---------------------------------------------------------------------------
// La vivienda de prueba, con la escala equivocada o con la hoja girada
// ---------------------------------------------------------------------------

const HOME_LEGEND = Object.fromEntries((Object.entries(homeSpec().naming.blocks) as Array<[SpecKind, string]>).map(([kind, name]) => [name, LEGEND[kind]]));
const HOME_PRINT: PrintOptions = { scale: 100, unitM: 0.01, layers: true, tessellateArcs: false, titleBlock: true, writeScale: true, legend: HOME_LEGEND, wallWidthMm: 0.5, thinWidthMm: 0.18 };

/** Las opciones de impresión se cambian caso a caso; `scale` es la que se elige a mano al leerlo. */
async function printedHome(print: Partial<PrintOptions> = {}, scale: number | null = null) {
  const bytes = printDxfToPdf(homeDxf(), { ...HOME_PRINT, ...print });
  return convertPdf(await extractPdf(bytes, lib, FONTS), scale).pages[0];
}

describe("la escala escrita contra lo que miden las puertas", () => {
  it("si las puertas la desmienten se dice, pero no se cambia sola", async () => {
    const page = await printedHome({ writtenScale: 50 });
    expect(page).toMatchObject({ scale: 50, scaleSource: "text", scaleText: "ESCALA 1:50" });
    expect(page.scaleDispute?.scale).toBe(100);
    expect(page.scaleDispute?.doorM).toBeCloseTo(0.4, 2);
  });

  it("no se dice nada si cuadra, si se elige a mano o si no hay puertas claras", async () => {
    expect((await printedHome()).scaleDispute).toBeNull();
    expect((await printedHome({ writtenScale: 50 }, 50)).scaleDispute).toBeNull();
    // Un cuarto de círculo sin hoja (la curva de un lavabo) no es una puerta
    const arc: PdfPath = stroke([{ start: { x: 340, y: 300 }, segments: [{ type: "curve", c1: { x: 340, y: 322.1 }, c2: { x: 322.1, y: 340 }, to: { x: 300, y: 340 } }], closed: false }]);
    const texts: PdfPage["texts"] = [{ text: "ESCALA 1:20", x: 100, y: 100, height: 10, width: 60, angleDeg: 0, layer: null }];
    const leaf: PdfPath = stroke([{ start: { x: 300, y: 300 }, segments: [{ type: "line", to: { x: 340, y: 300 } }], closed: false }]);
    expect(convertPdfPage(pageWith([arc], texts), { scale: null }).scaleDispute).toBeNull();
    expect(convertPdfPage(pageWith([arc, leaf], texts), { scale: null }).scaleDispute).not.toBeNull();
  });
});

describe("hojas guardadas tumbadas, con su giro aparte", () => {
  const measured = (page: Awaited<ReturnType<typeof printedHome>>) => {
    const analysis = analyzePlan(page.dxf);
    const kinds: Record<string, number> = {};
    for (const point of analysis.points) kinds[point.kind] = (kinds[point.kind] ?? 0) + 1;
    return { kinds, size: [analysis.sizeM.width.toFixed(1), analysis.sizeM.height.toFixed(1)], rooms: analysis.rooms.map((room) => room.name).sort(), circuits: analysis.circuits.length };
  };

  it.each([90, 180, 270] as const)("girada %i° se lee igual que derecha", async (rotate) => {
    const straight = await printedHome({ shxText: "SALA" });
    const turned = await printedHome({ rotate, shxText: "SALA" });
    expect(measured(turned)).toEqual(measured(straight));
    expect(measured(straight).kinds).toMatchObject({ panel: 1, socket: 8, light: 6 });
    // También los textos que AutoCAD guarda como comentarios
    const shx = [straight, turned].map((page) => page.drawing.items.find((item) => item.type === "text" && item.text === "SALA"));
    if (shx[0]?.type !== "text" || shx[1]?.type !== "text") throw new Error("Falta el texto SHX");
    expect(shx[1].rotationDeg ?? 0).toBe(shx[0].rotationDeg ?? 0);
    expect(shx[1].position.x).toBeCloseTo(shx[0].position.x, 0);
    expect(shx[1].position.y).toBeCloseTo(shx[0].position.y, 0);
  });
});

// ---------------------------------------------------------------------------
// Piezas sueltas
// ---------------------------------------------------------------------------

/** Página mínima con los trazos que se le pasen. */
function pageWith(paths: PdfPath[], texts: PdfPage["texts"] = []): PdfPage {
  return { number: 1, width: 1190, height: 842, paths, texts, layers: [], images: 0 };
}

const stroke = (subpaths: PdfPath["subpaths"], lineWidth = 1, layer: string | null = null): PdfPath => ({
  subpaths,
  stroke: true,
  fill: false,
  lineWidth,
  strokeColor: [0, 0, 0],
  fillColor: [0, 0, 0],
  layer,
});

describe("piezas del lector de PDF", () => {
  it("lee la escala escrita en el plano", () => {
    expect(scaleFromTexts([{ text: "ESCALA 1:50" }])?.scale).toBe(50);
    expect(scaleFromTexts([{ text: "E. 1/100" }])?.scale).toBe(100);
    expect(scaleFromTexts([{ text: "Planta baja  E 1:75" }, { text: "Detalle 1:20" }])?.scale).toBe(75);
    // Un 1:33 no es una escala de plano, y «11:50» es una hora.
    expect(scaleFromTexts([{ text: "1:33" }])).toBeNull();
    expect(scaleFromTexts([{ text: "11:50" }])).toBeNull();
  });

  it("una circunferencia hecha con cuatro curvas es un círculo, y un cuarto de curva es un arco", () => {
    const k = 0.5523 * 20;
    const c = { x: 300, y: 300 };
    const circle = stroke([
      {
        start: { x: c.x + 20, y: c.y },
        segments: [
          { type: "curve", c1: { x: c.x + 20, y: c.y + k }, c2: { x: c.x + k, y: c.y + 20 }, to: { x: c.x, y: c.y + 20 } },
          { type: "curve", c1: { x: c.x - k, y: c.y + 20 }, c2: { x: c.x - 20, y: c.y + k }, to: { x: c.x - 20, y: c.y } },
          { type: "curve", c1: { x: c.x - 20, y: c.y - k }, c2: { x: c.x - k, y: c.y - 20 }, to: { x: c.x, y: c.y - 20 } },
          { type: "curve", c1: { x: c.x + k, y: c.y - 20 }, c2: { x: c.x + 20, y: c.y - k }, to: { x: c.x + 20, y: c.y } },
        ],
        closed: true,
      },
    ]);
    const quarter = stroke([{ start: { x: 600, y: 300 }, segments: [{ type: "curve", c1: { x: 600, y: 300 + k }, c2: { x: 580 + k, y: 320 }, to: { x: 580, y: 320 } }], closed: false }]);
    const result = convertPdfPage(pageWith([circle, quarter]), { scale: 50 });
    const circles = result.drawing.items.filter((item) => item.type === "circle");
    const arcs = result.drawing.items.filter((item) => item.type === "arc");
    expect(circles).toHaveLength(1);
    expect(arcs).toHaveLength(1);
    // 20 puntos de PDF a 1:50 son 352,8 mm reales.
    expect(circles[0].type === "circle" && circles[0].radius).toBeCloseTo((20 * 25.4 * 50) / 72, 0);
  });

  it("un arco dibujado con muchos tramos rectos vuelve a ser un arco", () => {
    const points = Array.from({ length: 25 }, (_, i) => {
      const angle = (Math.PI / 2) * (i / 24);
      return { x: 400 + 40 * Math.cos(angle), y: 400 + 40 * Math.sin(angle) };
    });
    const path = stroke([{ start: points[0], segments: points.slice(1).map((to) => ({ type: "line" as const, to })), closed: false }]);
    const result = convertPdfPage(pageWith([path]), { scale: 50 });
    expect(result.drawing.items.filter((item) => item.type === "arc")).toHaveLength(1);
    expect(result.drawing.items.filter((item) => item.type === "line")).toHaveLength(0);
  });

  it("sin capas, los trazos gruesos son muros y los finos no", () => {
    const line = (y: number, width: number) => stroke([{ start: { x: 100, y }, segments: [{ type: "line", to: { x: 700, y } }], closed: false }], width);
    const result = convertPdfPage(pageWith([line(100, 1.4), line(200, 1.4), line(300, 0.5), line(400, 0.5), line(500, 0.5)]), { scale: 50 });
    const layers = result.drawing.items.filter((item) => item.type === "line").map((item) => item.layer);
    expect(layers.filter((layer) => layer.startsWith("PDF muros"))).toHaveLength(2);
    expect(result.wallWidthsMm).toEqual([0.5]);
  });

  it("dos rótulos de estancias vecinas a la misma altura no se juntan", () => {
    const texts: PdfPage["texts"] = [
      { text: "DORMITORIO", x: 100, y: 100, height: 10, width: 60, angleDeg: 0, layer: null },
      { text: "1", x: 166, y: 100, height: 10, width: 6, angleDeg: 0, layer: null },
      { text: "SALÓN", x: 178, y: 100, height: 10, width: 30, angleDeg: 0, layer: null },
    ];
    const result = convertPdfPage(pageWith([], texts), { scale: 50 });
    expect(result.drawing.items.filter((item) => item.type === "text").map((item) => item.type === "text" && item.text)).toEqual(["DORMITORIO 1", "SALÓN"]);
  });
});

describe("la librería en el navegador", () => {
  // La versión normal usa funciones que solo tienen los navegadores de los últimos meses.
  it("es la «legacy», y su trabajador también", () => {
    const used = readFileSync("app/planos/leer-pdf.ts", "utf8").match(/"pdfjs-dist[^"]*"/g);
    expect(used).toEqual(['"pdfjs-dist/legacy/build/pdf.mjs"', '"pdfjs-dist/legacy/build/pdf.worker.min.mjs"']);
  });
});

describe("archivos que no son un plano en PDF", () => {
  it("un archivo que no es PDF", async () => {
    await expect(extractPdf(new TextEncoder().encode("0\nSECTION\n"), lib, FONTS)).rejects.toBeInstanceOf(PdfError);
  });

  it("una página solo con texto (una memoria) no es un plano", async () => {
    const content = "BT /F1 12 Tf 72 700 Td (Memoria tecnica) Tj ET";
    const pdf = minimalPdf(content, "/Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >>");
    await expect(extractPdf(pdf, lib, FONTS).then((extracted) => convertPdf(extracted, null))).rejects.toMatchObject({ code: "no-drawing" });
  });

  it("un plano escaneado (solo una imagen) se avisa como tal", async () => {
    const content = "q 500 0 0 500 50 50 cm /Im1 Do Q";
    const pdf = minimalPdf(content, "/XObject << /Im1 6 0 R >>", "<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 4 >>\nstream\n\x00\xff\xff\x00\nendstream");
    await expect(extractPdf(pdf, lib, FONTS).then((extracted) => convertPdf(extracted, null))).rejects.toMatchObject({ code: "scanned" });
  });
});

/** PDF de una página con el contenido y recursos dados (y un sexto objeto opcional). */
function minimalPdf(content: string, resources: string, sixth?: string): Uint8Array {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << ${resources} >> >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< >>",
  ];
  if (sixth) objects.push(sixth);
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(body, (char) => char.charCodeAt(0) & 0xff);
}
