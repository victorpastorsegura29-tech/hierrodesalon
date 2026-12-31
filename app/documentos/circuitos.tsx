"use client";

// Apartado de circuitos del formulario: generar los de una vivienda según la
// ITC-BT-25 y editar cada circuito del cuadro con su resultado al lado.

import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Copy, Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCompact } from "@/lib/formato";
import { circuitLoad, dwellingCircuitPower, isDwelling, type CircuitResult } from "@/lib/documentos/calculo";
import { dwellingCircuit, dwellingStarter, makeId, newCircuit } from "@/lib/documentos/expediente";
import type { Circuit, CircuitLoad, Dossier, Line } from "@/lib/documentos/tipos";
import { DWELLING_CIRCUITS, STANDARD_BREAKER_RATINGS_A, type DwellingCircuitCode } from "@/lib/normativa/rebt";
import { cn } from "@/lib/utils";
import { CheckInput, FieldGrid, NumberInput, SelectInput, StatusDot, TextInput } from "./campos";
import { LineAdvancedFields, LineSummary, SECTION_SUGGESTIONS, shownLineStatus } from "./lineas";
import type { UpdateDossier } from "./tipos";

const DWELLING_CODES = Object.keys(DWELLING_CIRCUITS) as DwellingCircuitCode[];

/** Equipos que piden circuito propio en una vivienda (electrificación elevada). */
const EXTRA_CIRCUITS: ReadonlyArray<{ code: DwellingCircuitCode; label: string }> = [
  { code: "C8", label: "Calefacción eléctrica (C8)" },
  { code: "C9", label: "Aire acondicionado (C9)" },
  { code: "C10", label: "Secadora (C10)" },
  { code: "C11", label: "Domótica y seguridad (C11)" },
];

const BREAKER_SUGGESTIONS: ReadonlyArray<number> = STANDARD_BREAKER_RATINGS_A;

const LOAD_OPTIONS: ReadonlyArray<{ value: CircuitLoad; label: string }> = [
  { value: "other", label: "Varios equipos u otra cosa" },
  { value: "motor", label: "Un solo motor (cable al 125 %)" },
  { value: "ev", label: "Recarga de un vehículo eléctrico (máx. 5 %)" },
];

function rcdOptions(dossier: Dossier): Array<{ value: string; label: string }> {
  const options = dossier.board.rcds.map((rcd, index) => ({
    value: rcd.id,
    label: `ID${index + 1} · ${rcd.ratedA !== null ? `${formatCompact(rcd.ratedA)} A` : "—"} / ${rcd.sensitivityMa !== null ? `${formatCompact(rcd.sensitivityMa)} mA` : "—"}`,
  }));
  return [{ value: "", label: "Sin asignar" }, ...options];
}

/** Resumen de un circuito con el apartado plegado. */
function circuitSummary(circuit: Circuit): string {
  const parts = [
    circuit.protectionA !== null ? `${formatCompact(circuit.protectionA)} A` : "",
    circuit.sectionMm2 !== null ? `${formatCompact(circuit.sectionMm2)} mm²` : "",
    circuit.lengthM !== null ? `${formatCompact(circuit.lengthM)} m` : "",
    circuit.powerW !== null ? `${formatCompact(circuit.powerW)} W` : "",
  ].filter(Boolean);
  return parts.join(" · ");
}

interface CircuitCardProps {
  dossier: Dossier;
  circuit: Circuit;
  index: number;
  result: CircuitResult | undefined;
  open: boolean;
  onToggle: () => void;
  update: UpdateDossier;
}

function CircuitCard({ dossier, circuit, index, result, open, onToggle, update }: CircuitCardProps) {
  const [advanced, setAdvanced] = useState(false);
  const dwelling = isDwelling(dossier.kind);
  const threePhase = dossier.supply.lineType === "threePhase";
  const change = (recipe: (draft: Circuit) => void) =>
    update((draft) => {
      const target = draft.circuits.find((candidate) => candidate.id === circuit.id);
      if (target) recipe(target);
    });
  const title = [circuit.code.trim(), circuit.name.trim()].filter(Boolean).join(" · ") || `Circuito ${index + 1}`;
  const last = index === dossier.circuits.length - 1;
  // Si nadie lo ha dicho, el nombre basta para la recarga; lo demás queda «Sin indicar»
  const load: CircuitLoad | "" = circuit.load ?? (circuitLoad(circuit, dwelling) === "ev" ? "ev" : "");

  /** Al elegir el tipo de la ITC-BT-25 se ponen los mínimos de la tabla 1. */
  const applyDwellingCode = (code: DwellingCircuitCode | "") =>
    change((draft) => {
      if (code === "") {
        draft.dwellingCode = null;
        return;
      }
      const base = dwellingCircuit(code, { id: draft.id, rcdId: draft.rcdId, lengthM: draft.lengthM });
      Object.assign(draft, base, { code: draft.code.trim() || code });
    });

  const setPoints = (points: number | null) =>
    change((draft) => {
      draft.points = points;
      if (draft.dwellingCode && points !== null) {
        const power = dwellingCircuitPower(draft.dwellingCode, points);
        if (power !== null) draft.powerW = power;
      }
    });

  return (
    <li id={`circuito-${circuit.id}`} className="scroll-mt-24 rounded-control border border-border bg-background">
      <div className="flex items-center gap-1 pr-1">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 rounded-control px-3 py-2 text-left">
          {result ? <StatusDot status={shownLineStatus(result.line)} /> : null}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[0.9375rem] font-semibold text-foreground">{title}</span>
            {!open ? <span className="block truncate font-mono text-xs text-muted-foreground">{circuitSummary(circuit)}</span> : null}
          </span>
          <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")} />
        </button>
      </div>
      {open ? (
        <div className="border-t border-border px-3 pt-3 pb-3.5">
          <FieldGrid>
            <TextInput label="Código" value={circuit.code} onChange={(value) => change((draft) => void (draft.code = value))} placeholder="C1" />
            <TextInput label="Denominación" value={circuit.name} onChange={(value) => change((draft) => void (draft.name = value))} className="col-span-1 sm:col-span-3" />
            {dwelling ? (
              <SelectInput
                label="Tipo (ITC-BT-25)"
                value={circuit.dwellingCode ?? ""}
                onChange={applyDwellingCode}
                options={[{ value: "", label: "Otro" }, ...DWELLING_CODES.map((code) => ({ value: code, label: `${code} · ${DWELLING_CIRCUITS[code].name}` }))]}
                className="col-span-2"
              />
            ) : (
              <SelectInput
                label="Uso"
                value={circuit.use}
                onChange={(value) => change((draft) => void (draft.use = value))}
                options={[
                  { value: "lighting", label: "Alumbrado (máx. 3 %)" },
                  { value: "power", label: "Otros usos (máx. 5 %)" },
                ]}
                className="col-span-2"
              />
            )}
            {!dwelling || circuit.dwellingCode === null || circuit.load === "motor" ? (
              <SelectInput<CircuitLoad | "">
                label="Qué alimenta"
                value={load}
                onChange={(value) => change((draft) => void (draft.load = value === "" ? undefined : value))}
                options={load === "" ? [{ value: "", label: "Sin indicar" }, ...LOAD_OPTIONS] : LOAD_OPTIONS}
                className="col-span-2"
              />
            ) : null}
            <NumberInput label="Puntos o tomas" value={circuit.points} onChange={setPoints} />
            <NumberInput label="Potencia" unit="W" value={circuit.powerW} onChange={(value) => change((draft) => void (draft.powerW = value))} />
            <NumberInput label="Automático" unit="A" value={circuit.protectionA} onChange={(value) => change((draft) => void (draft.protectionA = value))} suggestions={BREAKER_SUGGESTIONS} />
            <NumberInput label="Sección" unit="mm²" value={circuit.sectionMm2} onChange={(value) => change((draft) => void (draft.sectionMm2 = value))} suggestions={SECTION_SUGGESTIONS} />
            <NumberInput label="Longitud" unit="m" value={circuit.lengthM} onChange={(value) => change((draft) => void (draft.lengthM = value))} />
            <NumberInput label="Tubo" unit="mm" value={circuit.conduitMm} onChange={(value) => change((draft) => void (draft.conduitMm = value))} />
            <SelectInput label="Diferencial" value={circuit.rcdId} onChange={(value) => change((draft) => void (draft.rcdId = value))} options={rcdOptions(dossier)} className="col-span-2" />
            {threePhase ? (
              <SelectInput
                label="Alimentación"
                value={circuit.lineType}
                onChange={(value) => change((draft) => void (draft.lineType = value))}
                options={[
                  { value: "singlePhase", label: "Monofásico (230 V)" },
                  { value: "threePhase", label: "Trifásico (400 V)" },
                ]}
                className="col-span-2"
              />
            ) : null}
          </FieldGrid>

          {result ? <LineSummary result={result.line} totalDropPercent={result.totalDropPercent} className="mt-3" /> : null}

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-expanded={advanced}
              onClick={() => setAdvanced((value) => !value)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-control px-2.5 text-sm font-semibold text-primary-text hover:bg-primary-soft"
            >
              <ChevronDown aria-hidden className={cn("size-4 transition-transform duration-200", advanced && "rotate-180")} />
              Cable y forma de instalación
            </button>
            <span className="flex-1" />
            <IconButton
              label={`Subir ${title}`}
              disabled={index === 0}
              onClick={() =>
                update((draft) => {
                  const [moved] = draft.circuits.splice(index, 1);
                  draft.circuits.splice(index - 1, 0, moved);
                })
              }
            >
              <ArrowUp aria-hidden className="size-4" />
            </IconButton>
            <IconButton
              label={`Bajar ${title}`}
              disabled={last}
              onClick={() =>
                update((draft) => {
                  const [moved] = draft.circuits.splice(index, 1);
                  draft.circuits.splice(index + 1, 0, moved);
                })
              }
            >
              <ArrowDown aria-hidden className="size-4" />
            </IconButton>
            <IconButton label={`Duplicar ${title}`} onClick={() => update((draft) => void draft.circuits.splice(index + 1, 0, { ...circuit, id: makeId("c") }))}>
              <Copy aria-hidden className="size-4" />
            </IconButton>
            <IconButton label={`Quitar ${title}`} onClick={() => update((draft) => void (draft.circuits = draft.circuits.filter((candidate) => candidate.id !== circuit.id)))}>
              <Trash2 aria-hidden className="size-4" />
            </IconButton>
          </div>

          {advanced ? (
            <FieldGrid className="mt-2">
              <LineAdvancedFields line={circuit} onChange={(recipe) => change((draft) => recipe(draft as Line))} />
              {!dwelling ? (
                <NumberInput
                  label="cos φ"
                  value={circuit.powerFactor}
                  onChange={(value) => change((draft) => void (draft.powerFactor = value !== null && value > 0 && value <= 1 ? value : 1))}
                  hint="1 si no se conoce."
                />
              ) : null}
            </FieldGrid>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function IconButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex size-11 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
    >
      {children}
    </button>
  );
}

interface CircuitsSectionProps {
  dossier: Dossier;
  results: ReadonlyArray<CircuitResult>;
  update: UpdateDossier;
  /** Circuitos que se ven abiertos (lo lleva la página, para poder abrir uno desde una comprobación). */
  openIds: ReadonlySet<string>;
  onOpenChange: (id: string, open: boolean) => void;
}

export function CircuitsSection({ dossier, results, update, openIds, onOpenChange }: CircuitsSectionProps) {
  const dwelling = isDwelling(dossier.kind);
  const [extras, setExtras] = useState<DwellingCircuitCode[]>([]);
  const [confirmReplace, setConfirmReplace] = useState(false);

  const generate = () => {
    if (dossier.circuits.length > 0 && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }
    setConfirmReplace(false);
    update((draft) => {
      const starter = dwellingStarter(extras, draft.board.mainBreakerA);
      draft.circuits = starter.circuits;
      draft.board.rcds = starter.rcds;
    });
  };

  const addCircuit = () => {
    const circuit = newCircuit("singlePhase");
    circuit.rcdId = dossier.board.rcds[0]?.id ?? "";
    circuit.code = dwelling ? "" : `L${dossier.circuits.length + 1}`;
    update((draft) => void draft.circuits.push(circuit));
    onOpenChange(circuit.id, true);
  };

  return (
    <div>
      {dwelling ? (
        <div className="mb-4 rounded-control border border-primary/25 bg-primary-soft px-3.5 py-3">
          <p className="text-[0.9375rem] font-semibold text-foreground">Circuitos de la ITC-BT-25</p>
          <p className="mt-0.5 text-sm leading-snug text-muted-foreground">
            Crea de una vez los cinco circuitos de la electrificación básica (C1 a C5), con su automático, su sección y su tubo de la tabla 1, más los de los equipos que marques. Luego
            ajustas puntos y longitudes.
          </p>
          <div className="mt-2 grid gap-x-3 sm:grid-cols-2">
            {EXTRA_CIRCUITS.map((extra) => (
              <CheckInput
                key={extra.code}
                label={extra.label}
                checked={extras.includes(extra.code)}
                onChange={(checked) => {
                  setConfirmReplace(false);
                  setExtras((current) => (checked ? [...current, extra.code] : current.filter((code) => code !== extra.code)));
                }}
              />
            ))}
          </div>
          <Button variant={confirmReplace ? "accent" : "primary"} size="compact" className="mt-2" onClick={generate}>
            <Sparkles aria-hidden />
            {confirmReplace ? `Sí, sustituir los ${dossier.circuits.length} circuitos actuales` : "Generar circuitos"}
          </Button>
          {confirmReplace ? (
            <button type="button" onClick={() => setConfirmReplace(false)} className="ml-2 min-h-11 rounded-control px-3 text-sm font-semibold text-muted-foreground hover:text-foreground">
              Cancelar
            </button>
          ) : null}
        </div>
      ) : null}

      {dossier.circuits.length === 0 ? (
        <p className="rounded-control border border-dashed border-input px-4 py-6 text-center text-sm text-muted-foreground">
          Todavía no hay circuitos. {dwelling ? "Genéralos con el botón de arriba o añádelos uno a uno." : "Añade los circuitos del cuadro uno a uno."}
        </p>
      ) : (
        <ul className="space-y-2">
          {dossier.circuits.map((circuit, index) => (
            <CircuitCard
              key={circuit.id}
              dossier={dossier}
              circuit={circuit}
              index={index}
              result={results.find((entry) => entry.circuit.id === circuit.id)}
              open={openIds.has(circuit.id)}
              onToggle={() => onOpenChange(circuit.id, !openIds.has(circuit.id))}
              update={update}
            />
          ))}
        </ul>
      )}

      <Button variant="outline" size="compact" className="mt-3" onClick={addCircuit}>
        <Plus aria-hidden />
        Añadir circuito
      </Button>
    </div>
  );
}
