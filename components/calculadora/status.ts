import type { ComplianceStatus } from "@/lib/calc/tipos";

/** Textos y colores de cada estado del semáforo. */
export const statusMeta: Record<
  ComplianceStatus,
  { label: string; lamp: 0 | 1 | 2 | null; textClass: string; softClass: string; barClass: string }
> = {
  cumple: {
    label: "Cumple",
    lamp: 0,
    textClass: "text-ok-text",
    softClass: "bg-ok-soft",
    barClass: "bg-ok",
  },
  limite: {
    label: "Al límite",
    lamp: 1,
    textClass: "text-warn-text",
    softClass: "bg-warn-soft",
    barClass: "bg-warn",
  },
  "no-cumple": {
    label: "No cumple",
    lamp: 2,
    textClass: "text-bad-text",
    softClass: "bg-bad-soft",
    barClass: "bg-bad",
  },
  informativo: {
    label: "Resultado",
    lamp: null,
    textClass: "text-muted-foreground",
    softClass: "bg-muted",
    barClass: "bg-primary",
  },
};
