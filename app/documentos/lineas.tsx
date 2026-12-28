"use client";

// Piezas comunes a la derivación individual, la línea general de alimentación
// y los circuitos: los campos de una línea y su resultado en una frase.

import { formatCompact, formatNumber } from "@/lib/formato";
import type { ComplianceStatus } from "@/lib/calc/tipos";
import type { Check, LineResult } from "@/lib/documentos/calculo";
import { LINE_METHOD_IDS, LINE_METHODS } from "@/lib/documentos/metodos";
import type { Line, LineMethod } from "@/lib/documentos/tipos";
import { STANDARD_SECTIONS_MM2, type ConductorMaterial, type Insulation } from "@/lib/normativa/rebt";
import { cn } from "@/lib/utils";
import { NumberInput, SelectInput, StatusDot, TextInput } from "./campos";

/** Designaciones de cable habituales, para no escribirlas enteras. */
export const CABLE_SUGGESTIONS = ["H07V-K", "H07Z1-K (AS)", "ES07Z1-K (AS)", "RV-K 0,6/1 kV", "RZ1-K (AS) 0,6/1 kV"] as const;

export const SYSTEM_SUGGESTIONS = [
  "Tubo empotrado en obra",
  "Tubo en montaje superficial",
  "Tubo enterrado",
  "Canal protectora",
  "Conducto de obra de fábrica",
  "Bandeja",
] as const;

export const SECTION_SUGGESTIONS: ReadonlyArray<number> = STANDARD_SECTIONS_MM2;

export const MATERIAL_OPTIONS: ReadonlyArray<{ value: ConductorMaterial; label: string }> = [
  { value: "copper", label: "Cobre" },
  { value: "aluminium", label: "Aluminio" },
];

export const INSULATION_OPTIONS: ReadonlyArray<{ value: Insulation; label: string }> = [
  { value: "PVC", label: "PVC o Z1 (70 °C)" },
  { value: "XLPE", label: "XLPE o EPR (90 °C)" },
];

export const METHOD_OPTIONS: ReadonlyArray<{ value: LineMethod; label: string }> = LINE_METHOD_IDS.map((method) => ({
  value: method,
  label: `${method} · ${LINE_METHODS[method].short}`,
}));

interface LineAdvancedProps {
  line: Line;
  onChange: (recipe: (line: Line) => void) => void;
}

/** Datos del cable que casi nunca se cambian: material, aislamiento, forma de instalación y factores. */
export function LineAdvancedFields({ line, onChange }: LineAdvancedProps) {
  return (
    <>
      <TextInput
        label="Cable (designación)"
        value={line.cable}
        onChange={(value) => onChange((draft) => void (draft.cable = value))}
        suggestions={CABLE_SUGGESTIONS}
        className="col-span-2"
      />
      <SelectInput label="Material" value={line.material} onChange={(value) => onChange((draft) => void (draft.material = value))} options={MATERIAL_OPTIONS} />
      <SelectInput label="Aislamiento" value={line.insulation} onChange={(value) => onChange((draft) => void (draft.insulation = value))} options={INSULATION_OPTIONS} />
      <SelectInput
        label="Forma de instalación"
        value={line.method}
        onChange={(value) => onChange((draft) => void (draft.method = value))}
        options={METHOD_OPTIONS}
        className="col-span-2"
      />
      <NumberInput
        label="Factor de corrección"
        value={line.correctionFactor}
        onChange={(value) => onChange((draft) => void (draft.correctionFactor = value !== null && value > 0 ? value : 1))}
        hint="Agrupación o temperatura. 1 si no aplica."
      />
      <NumberInput
        label="Iz a mano"
        unit="A"
        value={line.manualAmpacityA}
        onChange={(value) => onChange((draft) => void (draft.manualAmpacityA = value))}
        hint="Solo si no vale la tabla."
      />
    </>
  );
}

function amps(value: number | null): string {
  return value === null ? "—" : `${formatCompact(value, 1)} A`;
}

/** Estado que se enseña de una línea: sin su intensidad admisible o su caída calculadas, todavía no se puede decir «Cumple». */
export function shownLineStatus(result: LineResult): ComplianceStatus {
  const incomplete = result.ampacityA === null || result.dropPercent === null;
  return result.status === "cumple" && incomplete ? "informativo" : result.status;
}

/** Resultado de una línea en una frase, con los avisos que no cumplen debajo. */
export function LineSummary({ result, totalDropPercent, className }: { result: LineResult; totalDropPercent?: number | null; className?: string }) {
  const problems: Check[] = result.checks.filter((check) => check.status === "no-cumple" || check.status === "limite");
  const notes: Check[] = result.checks.filter((check) => check.status === "informativo");
  const hasData = result.designCurrentA !== null || result.dropPercent !== null || result.ampacityA !== null;
  if (!hasData && problems.length === 0) return null;
  return (
    <div className={cn("rounded-control bg-muted px-3 py-2.5", className)}>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[0.8125rem] font-medium text-foreground">
        <StatusDot status={shownLineStatus(result)} />
        <span>Ib {amps(result.designCurrentA)}</span>
        <span>Iz {amps(result.ampacityA)}</span>
        <span>
          ΔU {result.dropPercent !== null ? `${formatNumber(result.dropPercent, 2)} %` : "—"}
          <span className="text-muted-foreground"> (máx. {formatCompact(result.limitPercent)} %)</span>
        </span>
        {totalDropPercent !== null && totalDropPercent !== undefined ? <span className="text-muted-foreground">con la DI {formatNumber(totalDropPercent, 2)} %</span> : null}
      </p>
      {problems.map((check) => (
        <p key={`${check.code}-${check.message}`} className={cn("mt-1.5 text-[0.8125rem] leading-snug", check.status === "no-cumple" ? "text-bad-text" : "text-warn-text")}>
          {check.message} <span className="text-muted-foreground">({check.reference})</span>
        </p>
      ))}
      {notes.map((check) => (
        <p key={`${check.code}-${check.message}`} className="mt-1.5 text-[0.8125rem] leading-snug text-muted-foreground">
          {check.message}
        </p>
      ))}
    </div>
  );
}
