"use client";

// Lo que la página enseña de los planos que llegan en PDF: con qué escala y
// cómo se han leído, el selector de escala, la descarga del DXF convertido y
// la guía para pasar un DWG a DXF o pedir un PDF que se lea bien.

import Link from "next/link";
import { Download } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { NumberField } from "@/components/calculadora/number-field";
import { SelectField } from "@/components/calculadora/select-field";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/formato";
import { convertPdf, type ExtractedPdf } from "@/lib/planos/pdf";
import { PLAN_SCALES, type PdfSymbol, type SymbolRegistry } from "@/lib/planos/pdf-geometria";
import { downloadText } from "./descargar";
import type { PlanFile } from "./use-analisis";

/** Escala elegida: automática, una de la lista o «otra» escrita a mano. */
export type PdfScaleChoice = "auto" | "other" | `${number}`;

export const PDF_SCALE_OPTIONS: ReadonlyArray<{ value: PdfScaleChoice; label: string }> = [
  { value: "auto", label: "Automática" },
  ...PLAN_SCALES.map((scale) => ({ value: `${scale}` as PdfScaleChoice, label: `1:${scale}` })),
  { value: "other", label: "Otra…" },
];

/** Denominador de la escala elegida, o `null` para deducirla. */
export function pdfScaleOf(choice: PdfScaleChoice, other: string): number | null {
  if (choice === "auto") return null;
  if (choice === "other") {
    const value = Number(other.replace(",", "."));
    return Number.isFinite(value) && value >= 1 && value <= 5000 ? value : null;
  }
  return Number(choice);
}

/** Convierte cada página con plano de un PDF en un archivo para el análisis. */
export function pdfToPlanFiles(
  extracted: ExtractedPdf,
  source: number,
  fileName: string,
  scale: number | null,
  size: number,
  nextId: () => number,
  registry: SymbolRegistry,
): PlanFile[] {
  const plan = convertPdf(extracted, scale, registry);
  const base = fileName.replace(/\.pdf$/i, "");
  return plan.pages.map((page) => ({
    id: nextId(),
    name: plan.pages.length > 1 ? `${base} · pág. ${page.page}` : fileName,
    text: page.dxf,
    size,
    pdf: {
      source,
      fileName,
      page: page.page,
      pageCount: plan.pageCount,
      scale: page.scale,
      scaleSource: page.scaleSource,
      scaleText: page.scaleText,
      scaleDispute: page.scaleDispute,
      hasLayers: page.hasLayers,
      wallWidthsMm: page.wallWidthsMm,
      symbols: page.symbols,
    },
  }));
}

const SCALE_SOURCE: Record<NonNullable<PlanFile["pdf"]>["scaleSource"], (text: string | null) => string> = {
  manual: () => "elegida a mano",
  text: (text) => (text ? `leída en el plano («${text}»)` : "leída en el plano"),
  doors: () => "deducida por el tamaño de las puertas: compruébala",
  default: () => "supuesta, porque el PDF no la dice: compruébala",
};

/** Escala con coma decimal si no es entera. */
const scaleLabel = (scale: number) => `1:${formatNumber(scale, Number.isInteger(scale) ? 0 : 1)}`;

interface PdfSummaryProps {
  files: PlanFile[];
  choice: PdfScaleChoice;
  other: string;
  onChoice: (choice: PdfScaleChoice) => void;
  onOther: (value: string) => void;
  /** Tamaño del plano medido, para que se vea si la escala cuadra. */
  sizeM: { width: number; height: number } | null;
}

/** Cómo se han leído los PDF y el selector de escala. */
export function PdfSummary({ files, choice, other, onChoice, onOther, sizeM }: PdfSummaryProps) {
  const pages = files.filter((file) => file.pdf);
  if (pages.length === 0) return null;
  const guessed = pages.some((file) => file.pdf?.scaleSource === "default");
  const noLayers = pages.some((file) => file.pdf && !file.pdf.hasLayers);
  return (
    <div className="mt-5 grid gap-4 border-t border-border pt-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Escala del PDF"
          options={PDF_SCALE_OPTIONS}
          value={choice}
          onChange={onChoice}
          hint={sizeM ? `Con esta escala el plano mide ${formatNumber(sizeM.width, 1)} × ${formatNumber(sizeM.height, 1)} m. Si no cuadra con la realidad, cámbiala.` : "La del plano impreso: 1:50, 1:100…"}
        />
        {choice === "other" ? (
          <NumberField label="Escala 1:" unit="" value={other} onChange={onOther} help="Escribe el número de detrás de «1:». Por ejemplo, 75 para 1:75." placeholder="75" />
        ) : null}
      </div>
      <ul className="grid gap-2 text-sm leading-relaxed text-muted-foreground">
        {pages.map((file) => {
          const pdf = file.pdf!;
          const named = pdf.symbols.filter((symbol) => symbol.legend).length;
          return (
            <li key={file.id} className="flex flex-col gap-2 rounded-control border border-border p-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="font-medium text-foreground">
                  {file.name}
                  {pdf.pageCount > 1 ? ` (página ${pdf.page} de ${pdf.pageCount})` : ""}
                </p>
                <p>
                  Escala {scaleLabel(pdf.scale)}, {SCALE_SOURCE[pdf.scaleSource](pdf.scaleText)}.{" "}
                  {pdf.hasLayers
                    ? "El PDF trae las capas del dibujo."
                    : pdf.wallWidthsMm.length > 0
                      ? `El PDF no trae capas: se han tomado como muros los trazos de ${pdf.wallWidthsMm.map((width) => formatNumber(width, 2)).join(" y ")} mm.`
                      : "El PDF no trae capas y todo va con el mismo grosor: se ha tomado todo como muro."}{" "}
                  {pdf.symbols.length > 0
                    ? `${pdf.symbols.length} ${pdf.symbols.length === 1 ? "símbolo distinto" : "símbolos distintos"}${named > 0 ? `, ${named} con nombre por la leyenda` : ""}.`
                    : "No se han encontrado símbolos repetidos."}
                </p>
              </div>
              <Button variant="ghost" size="compact" className="shrink-0" onClick={() => downloadText(`${file.name.replace(/\.pdf$/i, "").replace(/[^\p{L}\p{N} ._-]+/gu, "")}.dxf`, file.text, "application/dxf")}>
                <Download aria-hidden />
                Descargar en DXF
              </Button>
            </li>
          );
        })}
      </ul>
      {pages.map(({ id, name, pdf }) =>
        pdf?.scaleDispute ? (
          <Notice key={id} tone="warn" title="La escala escrita no cuadra con las puertas">
            {pages.length > 1 ? `«${name}» dice` : "El plano dice"} que está a {scaleLabel(pdf.scale)}, pero así sus puertas medirían {formatNumber(pdf.scaleDispute.doorM, 2)} m de ancho. A {scaleLabel(pdf.scaleDispute.scale)} medirían lo normal. Pasa cuando el plano se ha impreso en otro tamaño de papel: si es el caso, elige {scaleLabel(pdf.scaleDispute.scale)} arriba.
          </Notice>
        ) : null,
      )}
      {guessed ? (
        <Notice tone="warn" title="Comprueba la escala">
          El PDF no dice a qué escala está dibujado y no hay puertas para deducirla, así que se ha supuesto 1:100. Mira el tamaño del plano y las superficies de las estancias: si no cuadran, elige la escala buena arriba.
        </Notice>
      ) : null}
      {noLayers ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          Sin capas, el lector separa muros, muebles y símbolos por el grosor del trazo y por los dibujos que se repiten. Revisa abajo «Capas del plano» y «Bloques sin reconocer». Si puedes, pide el PDF con capas (ver la guía de arriba) o el DXF.
        </p>
      ) : null}
    </div>
  );
}

/** Dibujo de un símbolo sacado de un PDF, para saber cuál es al asignarlo. */
export function SymbolPreview({ symbol }: { symbol: PdfSymbol }) {
  return (
    <svg viewBox={symbol.preview.viewBox} className="size-10 shrink-0 rounded-control border border-border bg-card text-foreground" role="img" aria-label={`Dibujo de ${symbol.name}`}>
      <path d={symbol.preview.path} fill="none" stroke="currentColor" strokeWidth={0.18} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
    </svg>
  );
}

/** Guía corta: de DWG a DXF y qué PDF pedir. */
export function PlanFormatsGuide() {
  return (
    <details className="mt-4 rounded-control border border-border p-3">
      <summary className="cursor-pointer py-2.5 text-[0.9375rem] font-medium text-foreground">¿Tienes el plano en DWG o en PDF?</summary>
      <div className="mt-3 grid gap-4 text-sm leading-relaxed text-muted-foreground">
        <div>
          <p className="font-medium text-foreground">De DWG a DXF</p>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            <li>
              Con un programa de CAD (AutoCAD, BricsCAD, ZWCAD, GstarCAD…): abre el DWG y usa <strong>Guardar como</strong> → tipo <strong>DXF</strong>. Vale cualquier versión de 2000 en adelante.
            </li>
            <li>
              Sin programa de CAD: instala <strong>ODA File Converter</strong>, gratuito, para Windows, Mac y Linux (se descarga de opendesign.com). Elige la carpeta del DWG, una carpeta de salida, en el formato de salida pon <strong>DXF</strong> y una versión como 2013, y pulsa <strong>Start</strong>.
            </li>
            <li>Evita las webs que convierten DWG «en línea» si el plano es de un cliente: el archivo se sube a un servidor ajeno. Aquí el plano se lee en tu dispositivo.</li>
          </ol>
        </div>
        <div>
          <p className="font-medium text-foreground">Si te lo mandan en PDF</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            <li>Sirve el PDF que sale del programa de CAD («Exportar a PDF» o «Imprimir» a PDF). Un plano escaneado o una foto es una imagen sin líneas que medir: ese se calca en <Link href="/planos/dibujar" className="font-medium text-foreground underline underline-offset-4">Dibuja tu plano</Link>.</li>
            <li>
              Pide que lo exporten <strong>a escala</strong> (1:50 o 1:100) y con la casilla <strong>«Incluir información de capas»</strong> marcada (en AutoCAD está en las opciones de PDF, apartado «Datos»). Con capas, el lector distingue muros, muebles y mecanismos como en un DXF.
            </li>
            <li>Si el plano tiene leyenda de símbolos, los mecanismos se reconocen solos. Si no, salen como «Símbolo PDF 1, 2…» y abajo dices cuál es cada uno (se ve su dibujo).</li>
            <li>Si el PDF trae varias páginas, cada una con plano se lee como una planta; las de texto (memoria, portada) se saltan.</li>
            <li>Cuando el resultado esté bien, puedes descargar el plano convertido en DXF.</li>
          </ul>
        </div>
      </div>
    </details>
  );
}
