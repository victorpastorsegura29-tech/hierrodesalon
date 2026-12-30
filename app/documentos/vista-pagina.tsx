"use client";

// Dibuja una página de un documento en SVG, a partir del mismo modelo de
// página con el que se genera el PDF: lo que se ve aquí es lo que se descarga.
// Los textos se ajustan al ancho que tendrán en el PDF (`textLength`), de modo
// que caben en las mismas casillas aunque el navegador use otro tipo de letra.

import { memo, useEffect, useState } from "react";
import type { DocPage, PageItem, Rgb, TextItem } from "@/lib/documentos/pagina";
import { sanitizeText, textRuns } from "@/lib/documentos/texto";

function css(color: Rgb | undefined, fallback = "#000"): string {
  if (!color) return fallback;
  const [r, g, b] = color;
  return `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
}

const FONT_FAMILY = "Helvetica, Arial, 'Liberation Sans', 'Nimbus Sans', sans-serif";

function TextShape({ item }: { item: TextItem }) {
  const style = item.font ?? "regular";
  const runs = textRuns(sanitizeText(item.text), item.size, style);
  const total = runs.reduce((sum, run) => sum + run.width, 0);
  const shift = item.align === "center" ? total / 2 : item.align === "right" ? total : 0;
  const bold = style === "bold" || style === "boldItalic";
  const italic = style === "italic" || style === "boldItalic";
  // Dónde empieza cada trozo, uno detrás de otro
  const starts = runs.reduce<number[]>((list, run, index) => [...list, index === 0 ? -shift : list[index - 1] + runs[index - 1].width], []);
  const parts = runs.map((run, index) =>
    // Un trozo que es solo espacios no se dibuja: solo ocupa su ancho
    run.text.trim() === "" ? null : (
      <text key={index} x={starts[index]} y={0} xmlSpace="preserve" textLength={run.text.length > 1 ? run.width : undefined} lengthAdjust="spacingAndGlyphs">
        {run.text}
      </text>
    ),
  );
  return (
    <g
      transform={item.vertical ? `translate(${item.x} ${item.y}) rotate(-90)` : `translate(${item.x} ${item.y})`}
      fontSize={item.size}
      fontWeight={bold ? 700 : 400}
      fontStyle={italic ? "italic" : "normal"}
      fill={css(item.color)}
    >
      {parts}
    </g>
  );
}

function Shape({ item }: { item: PageItem }) {
  switch (item.kind) {
    case "text":
      return <TextShape item={item} />;
    case "line":
      return (
        <line
          x1={item.x1}
          y1={item.y1}
          x2={item.x2}
          y2={item.y2}
          stroke={css(item.color)}
          strokeWidth={item.width ?? 0.7}
          strokeDasharray={item.dash ? item.dash.join(" ") : undefined}
        />
      );
    case "rect":
      return (
        <rect
          x={item.x}
          y={item.y}
          width={item.w}
          height={item.h}
          fill={item.fill ? css(item.fill) : "none"}
          stroke={item.stroke ? css(item.stroke) : "none"}
          strokeWidth={item.stroke ? (item.width ?? 0.7) : 0}
        />
      );
    case "circle":
      return (
        <circle
          cx={item.cx}
          cy={item.cy}
          r={item.r}
          fill={item.fill ? css(item.fill) : "none"}
          stroke={item.stroke ? css(item.stroke) : "none"}
          strokeWidth={item.stroke ? (item.width ?? 0.7) : 0}
        />
      );
    case "image":
      return <image href={item.src} x={item.x} y={item.y} width={item.w} height={item.h} preserveAspectRatio="xMidYMid meet" />;
    case "polyline": {
      const points: string[] = [];
      for (let index = 0; index + 1 < item.points.length; index += 2) points.push(`${item.points[index]},${item.points[index + 1]}`);
      const shared = {
        points: points.join(" "),
        fill: item.fill ? css(item.fill) : "none",
        stroke: item.stroke ? css(item.stroke) : "none",
        strokeWidth: item.stroke ? (item.width ?? 0.7) : 0,
      };
      return item.closed ? <polygon {...shared} /> : <polyline {...shared} />;
    }
  }
}

interface PagePreviewProps {
  page: DocPage;
  /** Carpeta de la que cuelgan los impresos (vacía en la web; relativa en la página de prueba). */
  assetBase: string;
  /** Sin la marca «Hecho con InstalaCalc», como saldrá el PDF en los planes de pago. */
  unbranded?: boolean;
  className?: string;
}

/** Una página del documento, a escala, sobre papel blanco. */
export const PagePreview = memo(function PagePreview({ page, assetBase, unbranded = false, className }: PagePreviewProps) {
  const template = page.template ? `${assetBase}${page.template.image}` : null;
  // Sin cobertura y sin el impreso guardado, la hoja se veía en blanco sin decir por qué
  const [missing, setMissing] = useState<string | null>(null);
  useEffect(() => {
    if (!missing) return;
    const retry = () => setMissing(null);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [missing]);
  const failed = template !== null && missing === template;
  const drawing = (
    <svg
      viewBox={`0 0 ${page.width} ${page.height}`}
      role="img"
      aria-label={page.label}
      className={className}
      style={{ fontFamily: FONT_FAMILY, whiteSpace: "pre", background: "#fff", display: "block", width: "100%", height: "auto" }}
    >
      <rect x={0} y={0} width={page.width} height={page.height} fill="#fff" />
      {template && !failed ? <image href={template} x={0} y={0} width={page.width} height={page.height} preserveAspectRatio="none" onError={() => setMissing(template)} /> : null}
      {page.items.map((item, index) => (
        <Shape key={index} item={unbranded && item.kind === "text" && item.unbranded !== undefined ? { ...item, text: item.unbranded } : item} />
      ))}
    </svg>
  );
  if (!failed) return drawing;
  return (
    <>
      <p role="status" className="bg-warn-soft px-3 py-2.5 text-sm leading-snug text-warn-text">
        El impreso oficial no está guardado en este dispositivo y ahora no se puede descargar: solo ves tus datos. Ábrelo una vez con cobertura y quedará guardado.
      </p>
      {drawing}
    </>
  );
});
