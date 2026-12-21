"use client";

import { useCallback, useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { Plus, X } from "lucide-react";
import { BREAKER_CHOICES_A, EXTRA_NAMES, MAIN_BREAKER_CHOICES_A, RCD_CHOICES_A, SECTION_CHOICES_MM2, TIMER_CHOICES_S, type ExtraKind } from "@/lib/cuadro/aparatos";
import { KITS, kitKindOf, type KitKind } from "@/lib/cuadro/cablear";
import type { CuadroDesign, SourceKind } from "@/lib/cuadro/diseno";
import type { EditorAction, EditorMessage } from "@/lib/cuadro/editor";
import type { Panel, PanelSetup } from "@/lib/cuadro/modelo";
import { dwellingMinimums, snapshotFromExtract, type Overrides } from "@/lib/cuadro/origen";
import { DWELLING_ROOM_NAMES, roomMeasuresLength, type DwellingRoomKind } from "@/lib/normativa/itc-bt-25";
import type { PlanExtract } from "@/lib/planos/extracto";
import { cn } from "@/lib/utils";

interface ConfigProps {
  design: CuadroDesign;
  setup: PanelSetup;
  panel: Panel;
  /** Último plano medido que hay en el dispositivo. */
  extract: PlanExtract | null;
  dispatch: (action: EditorAction) => void;
}

const control = "h-12 w-full min-w-0 rounded-control border-[1.5px] border-input bg-card px-3 text-base text-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none";
const decimal = (value: number) => String(value).replace(".", ",");
const parseNumber = (text: string): number | null => {
  const value = Number.parseFloat(text.replace(",", "."));
  return Number.isFinite(value) && value >= 0 ? value : null;
};

function Label({ children, htmlFor }: { children: ReactNode; htmlFor: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1 block text-sm font-medium text-foreground">
      {children}
    </label>
  );
}

/** Número con coma decimal; vacío vale `null` (lo que diga la norma). */
function NumberInput({ id, value, onValue, placeholder, label }: { id?: string; value: number | null; onValue: (value: number | null) => void; placeholder?: string; label?: string }) {
  const [text, setText] = useState(value === null ? "" : decimal(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    // Cambió desde fuera (otra estancia, deshacer...)
    setSeen(value);
    setText(value === null ? "" : decimal(value));
  }
  return (
    <input
      id={id}
      inputMode="decimal"
      aria-label={label}
      className={control}
      value={text}
      placeholder={placeholder}
      onChange={(event) => {
        setText(event.target.value);
        const parsed = event.target.value.trim() === "" ? null : parseNumber(event.target.value);
        if (event.target.value.trim() === "" || parsed !== null) {
          setSeen(parsed);
          onValue(parsed);
        }
      }}
    />
  );
}

function Select<T extends string | number>({ id, value, options, onChange, label, disabled }: { id?: string; value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (value: T) => void; label?: string; disabled?: boolean }) {
  return (
    <select
      id={id}
      aria-label={label}
      disabled={disabled}
      className={cn(control, "pr-2 disabled:opacity-60")}
      value={String(value)}
      onChange={(event) => {
        const found = options.find((option) => String(option.value) === event.target.value);
        if (found) onChange(found.value);
      }}
    >
      {options.map((option) => (
        <option key={String(option.value)} value={String(option.value)}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-2.5 text-[0.9375rem] text-foreground">
      <input type="checkbox" className="size-5 flex-none accent-[var(--foreground)]" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-border pt-4">
      <h3 className="mb-3 text-base font-bold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

const SOURCES: ReadonlyArray<{ value: SourceKind; label: string }> = [
  { value: "dwelling", label: "Vivienda" },
  { value: "plan", label: "Plano" },
  { value: "premises", label: "Local" },
];

const ROOM_OPTIONS = (Object.keys(DWELLING_ROOM_NAMES) as DwellingRoomKind[]).map((kind) => ({ value: kind, label: DWELLING_ROOM_NAMES[kind] }));

const formatDate = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};

export function Configuration({ design, setup, panel, extract, dispatch }: ConfigProps) {
  const ids = useId();
  // Solo se llama al tocar un control: la hora es la del clic
  const change = useCallback(
    (update: (design: CuadroDesign) => CuadroDesign, message?: EditorMessage) => dispatch({ type: "design", change: update, now: Date.now(), message }),
    [dispatch],
  );
  const setOverride = (circuitId: string, patch: Overrides[string]) =>
    change((current) => ({
      ...current,
      overrides: { ...current.overrides, [current.source]: { ...current.overrides[current.source], [circuitId]: { ...current.overrides[current.source][circuitId], ...patch } } },
    }));
  const newerPlan = extract !== null && extract.circuits.length > 0 && extract.createdAt !== design.plan?.createdAt;
  const usePlan = () => {
    if (!extract) return;
    change(
      (current) => ({ ...current, source: "plan", plan: snapshotFromExtract(extract), planMainBreakerA: null, planRcdRatingA: null, overrides: { ...current.overrides, plan: {} } }),
      { tone: "ok", text: `Circuitos de «${extract.unitName}» traídos del plano. Pulsa «Cablear todo» o cablea tú borna a borna.` },
    );
  };

  return (
    <div className="grid gap-4">
      <div>
        <h2 className="text-lg font-bold text-foreground">Tu instalación</h2>
        <div role="radiogroup" aria-label="De dónde salen los circuitos" className="mt-2 grid grid-cols-3 rounded-control border-[1.5px] border-input bg-card p-[3px]">
          {SOURCES.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={design.source === option.value}
              className={cn(
                "min-h-11 rounded-[6px] px-2 text-[0.9375rem] font-semibold transition-colors",
                design.source === option.value ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted",
              )}
              onClick={() => change((current) => ({ ...current, source: option.value }))}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {design.source === "dwelling" ? <DwellingForm design={design} setup={setup} change={change} idPrefix={ids} /> : null}

      {design.source === "plan" ? (
        <div className="grid gap-3 text-[0.9375rem] leading-relaxed">
          {design.plan ? (
            <p className="text-foreground">
              <b>{design.plan.unitName}</b> · {decimal(Math.round(design.plan.areaM2 * 10) / 10)} m² · {design.plan.circuits.length} circuitos
              {design.plan.gradeName ? ` · electrificación ${design.plan.gradeName.toLowerCase()}` : ""}. Medido el {formatDate(design.plan.createdAt)}.
            </p>
          ) : (
            <p className="text-muted-foreground">Aún no has traído ningún plano.</p>
          )}
          {newerPlan && extract ? (
            <button type="button" className="min-h-12 rounded-control bg-primary px-4 text-left font-semibold text-primary-foreground hover:bg-primary-hover" onClick={usePlan}>
              {design.plan ? "Usar el último plano medido" : "Usar el plano medido"}: {extract.unitName}
            </button>
          ) : null}
          <p className="text-sm text-muted-foreground">
            Mide un plano en{" "}
            <Link href="/planos" className="font-semibold text-foreground underline underline-offset-4">
              Planos
            </Link>{" "}
            y pulsa «Montar el cuadro»: los circuitos, sus PIA y sus secciones salen de lo medido.
          </p>
        </div>
      ) : null}

      {design.source === "premises" ? <PremisesForm design={design} change={change} idPrefix={ids} /> : null}

      <Section title="Cabecera">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor={`${ids}-iga`}>IGA</Label>
            <Select
              id={`${ids}-iga`}
              value={setup.mainBreakerA}
              options={MAIN_BREAKER_CHOICES_A.map((value) => ({ value, label: `${value} A${setup.mainBreakerMinA === value ? " (mínimo)" : ""}` }))}
              onChange={(value) =>
                change((current) =>
                  current.source === "dwelling"
                    ? { ...current, dwelling: { ...current.dwelling, mainBreakerA: value } }
                    : current.source === "plan"
                      ? { ...current, planMainBreakerA: value }
                      : { ...current, premises: { ...current.premises, mainBreakerA: value } },
                )
              }
            />
          </div>
          <div>
            <Label htmlFor={`${ids}-idn`}>Diferenciales</Label>
            <Select
              id={`${ids}-idn`}
              value={setup.rcdRatingA}
              options={RCD_CHOICES_A.map((value) => ({ value, label: `${value} A, 30 mA` }))}
              onChange={(value) =>
                change((current) =>
                  current.source === "dwelling"
                    ? { ...current, dwelling: { ...current.dwelling, rcdRatingA: value } }
                    : current.source === "plan"
                      ? { ...current, planRcdRatingA: value }
                      : { ...current, premises: { ...current.premises, rcdRatingA: value } },
                )
              }
            />
          </div>
        </div>
      </Section>

      <Section title="Circuitos">
        <div className="grid gap-3">
          {setup.circuits.map((circuit) => {
            const editable = design.source !== "premises";
            return (
              <div key={circuit.id} className="grid gap-1.5 border-b border-border pb-3 last:border-0 last:pb-0">
                <p className="text-[0.9375rem] text-foreground">
                  <b>{circuit.name}</b> {circuit.use}
                </p>
                <div className={cn("grid gap-2", editable ? "grid-cols-3" : "grid-cols-2")}>
                  {editable ? (
                    <>
                      <Select label={`PIA de ${circuit.name}`} value={circuit.breakerA} options={BREAKER_CHOICES_A.map((value) => ({ value, label: `${value} A` }))} onChange={(value) => setOverride(circuit.id, { breakerA: value })} />
                      <Select label={`Sección de ${circuit.name}`} value={circuit.sectionMm2} options={SECTION_CHOICES_MM2.map((value) => ({ value, label: `${decimal(value)} mm²` }))} onChange={(value) => setOverride(circuit.id, { sectionMm2: value })} />
                    </>
                  ) : null}
                  {circuit.ev ? (
                    <Select label={`Diferencial de ${circuit.name}`} value="VE" options={[{ value: "VE", label: "ID VE" }]} onChange={() => undefined} disabled />
                  ) : (
                    <Select
                      label={`Diferencial de ${circuit.name}`}
                      value={typeof circuit.rcd === "number" ? circuit.rcd : 1}
                      options={Array.from({ length: Math.max(setup.rcdCount, panel.rcdCount) + 1 }, (_, index) => ({ value: index + 1, label: index === Math.max(setup.rcdCount, panel.rcdCount) ? `ID${index + 1} (nuevo)` : `ID${index + 1}` }))}
                      onChange={(value) => setOverride(circuit.id, { rcd: value })}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-sm text-muted-foreground">Cambia un PIA, una sección o un diferencial y mira qué dice la comprobación.</p>
      </Section>

      <AddBox design={design} panel={panel} dispatch={dispatch} />
    </div>
  );
}

function DwellingForm({ design, setup, change, idPrefix }: { design: CuadroDesign; setup: PanelSetup; change: (update: (design: CuadroDesign) => CuadroDesign) => void; idPrefix: string }) {
  const input = design.dwelling;
  const min = dwellingMinimums(input.rooms);
  const set = (patch: Partial<CuadroDesign["dwelling"]>) => change((current) => ({ ...current, dwelling: { ...current.dwelling, ...patch } }));
  return (
    <div className="grid gap-4">
      <Section title="Estancias">
        <div className="grid gap-2.5">
          {input.rooms.map((room, index) => (
            <div key={index} className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_3rem] items-end gap-2">
              <div>
                <Label htmlFor={`${idPrefix}-room-${index}`}>Estancia {index + 1}</Label>
                <Select
                  id={`${idPrefix}-room-${index}`}
                  value={room.kind}
                  options={ROOM_OPTIONS}
                  onChange={(kind) => set({ rooms: input.rooms.map((item, position) => (position === index ? { ...item, kind } : item)) })}
                />
              </div>
              <div>
                <Label htmlFor={`${idPrefix}-size-${index}`}>{roomMeasuresLength(room.kind) ? "Largo (m)" : "Superficie (m²)"}</Label>
                <NumberInput
                  id={`${idPrefix}-size-${index}`}
                  value={room.size}
                  onValue={(size) => set({ rooms: input.rooms.map((item, position) => (position === index ? { ...item, size: size ?? 0 } : item)) })}
                />
              </div>
              <button
                type="button"
                aria-label={`Quitar estancia ${index + 1}`}
                className="flex h-12 items-center justify-center rounded-control border-[1.5px] border-input bg-card text-foreground hover:bg-muted"
                onClick={() => set({ rooms: input.rooms.filter((_, position) => position !== index) })}
              >
                <X aria-hidden className="size-5" />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="flex min-h-12 items-center justify-center gap-2 rounded-control border-[1.5px] border-dashed border-input px-4 font-semibold text-foreground hover:bg-muted"
            onClick={() => set({ rooms: [...input.rooms, { kind: "bedroom", size: 10 }] })}
          >
            <Plus aria-hidden className="size-5" />
            Añadir estancia
          </button>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          Mínimo de la tabla 2 de la ITC-BT-25 para tus estancias: {min.light} puntos de luz, {min.general} tomas de uso general y {min.wet} de baño y cocina.
        </p>
      </Section>
      <Section title="Puntos previstos">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["lightPoints", "Puntos de luz", min.light],
              ["generalSockets", "Tomas generales", min.general],
              ["wetSockets", "Tomas baño y cocina", min.wet],
            ] as const
          ).map(([key, label, minimum]) => (
            <div key={key}>
              <Label htmlFor={`${idPrefix}-${key}`}>{label}</Label>
              <NumberInput id={`${idPrefix}-${key}`} value={input[key]} placeholder={String(minimum)} onValue={(value) => set({ [key]: value === null ? null : Math.round(value) })} />
            </div>
          ))}
        </div>
        <p className="mt-2 text-sm text-muted-foreground">Vacío es el mínimo de tus estancias. Si pones más, salen los circuitos adicionales.</p>
        <div className="mt-3">
          <Label htmlFor={`${idPrefix}-area`}>Superficie útil (m²)</Label>
          <NumberInput id={`${idPrefix}-area`} value={input.areaM2} onValue={(value) => set({ areaM2: value ?? 0 })} />
        </div>
      </Section>
      <Section title="Además tendrá">
        <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <Check label="Calefacción eléctrica" checked={input.heating} onChange={(heating) => set({ heating })} />
          <Check label="Aire acondicionado" checked={input.airConditioning} onChange={(airConditioning) => set({ airConditioning })} />
          <Check label="Secadora aparte" checked={input.dryer} onChange={(dryer) => set({ dryer })} />
          <Check label="Domótica o seguridad" checked={input.automation} onChange={(automation) => set({ automation })} />
          <Check label="Recarga de coche" checked={input.ev} onChange={(ev) => set({ ev })} />
          <Check label="Lavadora, lavavajillas y termo por separado" checked={input.splitC4} onChange={(splitC4) => set({ splitC4 })} />
        </div>
        <p className="mt-3 rounded-control bg-muted px-3 py-2.5 text-sm leading-relaxed text-foreground">
          {setup.high ? (
            <>
              <b>Electrificación elevada</b> por {setup.highReasons.join(", ")}. IGA de {setup.mainBreakerMinA} A como mínimo.
            </>
          ) : (
            <>
              <b>Electrificación básica.</b> IGA de {setup.mainBreakerMinA} A como mínimo (5.750 W).
            </>
          )}
        </p>
      </Section>
    </div>
  );
}

function PremisesForm({ design, change, idPrefix }: { design: CuadroDesign; change: (update: (design: CuadroDesign) => CuadroDesign) => void; idPrefix: string }) {
  const circuits = design.premises.circuits;
  const setCircuits = (next: CuadroDesign["premises"]["circuits"]) => change((current) => ({ ...current, premises: { ...current.premises, circuits: next } }));
  const nextId = () => {
    let index = circuits.length + 1;
    while (circuits.some((circuit) => circuit.id === `L${index}`)) index++;
    return `L${index}`;
  };
  return (
    <Section title="Circuitos del local">
      <div className="grid gap-3">
        {circuits.map((circuit, index) => (
          <div key={circuit.id} className="grid gap-2 border-b border-border pb-3">
            <div>
              <Label htmlFor={`${idPrefix}-use-${circuit.id}`}>L{index + 1} · uso</Label>
              <input
                id={`${idPrefix}-use-${circuit.id}`}
                className={control}
                value={circuit.use}
                maxLength={120}
                onChange={(event) => setCircuits(circuits.map((item) => (item.id === circuit.id ? { ...item, use: event.target.value } : item)))}
              />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_3rem] gap-2">
              <Select label={`PIA de L${index + 1}`} value={circuit.breakerA} options={BREAKER_CHOICES_A.map((value) => ({ value, label: `${value} A` }))} onChange={(breakerA) => setCircuits(circuits.map((item) => (item.id === circuit.id ? { ...item, breakerA } : item)))} />
              <Select label={`Sección de L${index + 1}`} value={circuit.sectionMm2} options={SECTION_CHOICES_MM2.map((value) => ({ value, label: `${decimal(value)} mm²` }))} onChange={(sectionMm2) => setCircuits(circuits.map((item) => (item.id === circuit.id ? { ...item, sectionMm2 } : item)))} />
              <button
                type="button"
                aria-label={`Quitar circuito L${index + 1}`}
                className="flex h-12 items-center justify-center rounded-control border-[1.5px] border-input bg-card hover:bg-muted"
                onClick={() => setCircuits(circuits.filter((item) => item.id !== circuit.id))}
              >
                <X aria-hidden className="size-5" />
              </button>
            </div>
          </div>
        ))}
        <button
          type="button"
          className="flex min-h-12 items-center justify-center gap-2 rounded-control border-[1.5px] border-dashed border-input px-4 font-semibold text-foreground hover:bg-muted"
          onClick={() => setCircuits([...circuits, { id: nextId(), use: "Tomas de corriente", breakerA: 16, sectionMm2: 2.5 }])}
        >
          <Plus aria-hidden className="size-5" />
          Añadir circuito
        </button>
        <p className="text-sm text-muted-foreground">Se reparten en diferenciales de cinco en cinco, como en la memoria (criterio: en locales la tabla de viviendas no obliga).</p>
      </div>
    </Section>
  );
}

const ADDABLE: ExtraKind[] = ["tele", "mint", "rele", "cont", "pia", "id", "push", "lamp"];

function AddBox({ design, panel, dispatch }: { design: CuadroDesign; panel: Panel; dispatch: (action: EditorAction) => void }) {
  const items = [...panel.devices.filter((device) => device.extra), ...panel.field];
  const order = design.extras.map((item) => item.id);
  items.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  let lastKit: string | null = null;
  return (
    <Section title="Añadir al cuadro">
      <div className="flex flex-wrap gap-2">
        {ADDABLE.map((kind) => (
          <button key={kind} type="button" className="min-h-11 rounded-control border-[1.5px] border-input bg-card px-3 text-[0.9375rem] font-medium text-foreground hover:bg-muted" onClick={() => dispatch({ type: "addExtra", kind, now: Date.now() })}>
            {EXTRA_NAMES[kind]}
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm text-muted-foreground">O un ejemplo ya cableado, con sus pulsadores y luces:</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {(Object.keys(KITS) as KitKind[]).map((kind) => (
          <button key={kind} type="button" className="min-h-11 rounded-control bg-primary px-3 text-[0.9375rem] font-semibold text-primary-foreground hover:bg-primary-hover" onClick={() => dispatch({ type: "addKit", kind, now: Date.now() })}>
            {KITS[kind].name}
          </button>
        ))}
      </div>
      <div className="mt-3">
        {items.length === 0 ? <p className="text-sm text-muted-foreground">Aún no has añadido nada.</p> : null}
        {items.map((item) => {
          const extra = design.extras.find((entry) => entry.id === item.id);
          const kit = extra?.kit ?? null;
          const heading = kit && kit !== lastKit ? <p className="mt-3 mb-1 text-sm font-semibold text-foreground">{KITS[kitKindOf(kit) ?? "esc"].name}</p> : null;
          lastKit = kit;
          const kind = extra?.kind ?? "pia";
          return (
            <div key={item.id}>
              {heading}
              <div className="grid grid-cols-[minmax(0,1fr)_6rem_3rem] items-center gap-2 border-t border-border py-1.5 text-[0.9375rem]">
                <span className="min-w-0 truncate">
                  <b>{item.name}</b> {EXTRA_NAMES[kind]}
                </span>
                {kind === "pia" ? (
                  <Select label={`Calibre de ${item.name}`} value={extra?.ratingA ?? 10} options={BREAKER_CHOICES_A.map((value) => ({ value, label: `${value} A` }))} onChange={(ratingA) => dispatch({ type: "changeExtra", id: item.id, ratingA, now: Date.now() })} />
                ) : kind === "mint" ? (
                  <Select label={`Tiempo de ${item.name}`} value={extra?.seconds ?? 20} options={TIMER_CHOICES_S.map((value) => ({ value, label: `${value} s` }))} onChange={(seconds) => dispatch({ type: "changeExtra", id: item.id, seconds, now: Date.now() })} />
                ) : (
                  <span />
                )}
                <button type="button" aria-label={`Quitar ${item.name}`} className="flex h-11 items-center justify-center rounded-control hover:bg-muted" onClick={() => dispatch({ type: "removeExtra", id: item.id, now: Date.now() })}>
                  <X aria-hidden className="size-5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </Section>
  );
}
