// Contenido de la imagen para compartir un resultado (por WhatsApp, por
// ejemplo). Aquí solo se decide QUÉ va en la imagen y con qué textos; el
// dibujo en el lienzo está en components/calculadora/share-image.ts.

import type { ComplianceStatus } from "@/lib/calc/tipos";

export interface ShareCardInput {
  /** Nombre de la calculadora: "Caída de tensión". */
  calculator: string;
  label: string;
  valueText: string;
  unit: string;
  status: ComplianceStatus;
  /** Lo que falta por comprobar, si todo lo demás cumple (`CalcResult.pending`). */
  pending?: string;
  limit?: { valueText: string; unit: string; reference: string; label: string };
  secondary: Array<{ label: string; value: string }>;
  siteName: string;
  /** Dirección de la web sin "https://": "instalacalc.com". */
  siteHost: string;
  /** Fecha ya escrita: "15/12/2026". */
  date: string;
}

export interface ShareCard {
  title: string;
  label: string;
  value: string;
  unit: string;
  /** Sello: "CUMPLE", "NO CUMPLE", "AL LÍMITE", "CUMPLE, FALTA UN DATO" o nada. */
  stamp: string | null;
  stampTone: "ok" | "bad" | "warn" | null;
  limitLine: string | null;
  /** Hasta 4 líneas de otras cifras. */
  rows: Array<{ label: string; value: string }>;
  footer: string;
  fileName: string;
  /** Texto que acompaña a la imagen al compartir. */
  shareText: string;
}

const STAMPS: Record<ComplianceStatus, { text: string; tone: ShareCard["stampTone"] } | null> = {
  cumple: { text: "CUMPLE", tone: "ok" },
  "no-cumple": { text: "NO CUMPLE", tone: "bad" },
  limite: { text: "AL LÍMITE", tone: "warn" },
  informativo: null,
};
const PENDING_STAMP = { text: "CUMPLE, FALTA UN DATO", tone: "warn" } as const;

function slug(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function buildShareCard(input: ShareCardInput): ShareCard {
  const stamp = input.pending ? PENDING_STAMP : STAMPS[input.status];
  const limitLine = input.limit
    ? `${input.limit.label}: ${input.limit.valueText} ${input.limit.unit} (${input.limit.reference})`
    : null;
  const unit = input.unit ? ` ${input.unit}` : "";
  return {
    title: input.calculator,
    label: input.label,
    value: input.valueText,
    unit: input.unit,
    stamp: stamp?.text ?? null,
    stampTone: stamp?.tone ?? null,
    limitLine,
    rows: input.secondary.slice(0, 4),
    footer: `Calculado con ${input.siteName} · ${input.siteHost} · ${input.date}`,
    fileName: `${slug(input.calculator) || "resultado"}-${slug(input.valueText + unit)}.png`,
    shareText: `${input.label}: ${input.valueText}${unit}${stamp ? ` · ${stamp.text}` : ""}. Calculado con ${input.siteName}: https://${input.siteHost}`,
  };
}
