"use client";

// «Buscar en el Catastro», en el emplazamiento de la memoria: por la
// dirección o por la referencia. Pregunta el navegador, solo cuando se pulsa,
// y enseña lo encontrado antes de rellenar nada.

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ChevronRight, Search, X } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { Button } from "@/components/ui/button";
import { formatCompact } from "@/lib/formato";
import { CADASTRE_SITE, findByNumber, findByReference, findStreets, PROBLEM_TEXT, type AddressSearch, type Outcome } from "@/lib/catastro/consultar";
import { FORAL_PROVINCES, plain, readAddress, readableName, sameName, streetTypeName } from "@/lib/catastro/direccion";
import { unitAddress, wholeBuilding, type CadastralStreet, type CadastralUnit, type TypedNames } from "@/lib/catastro/leer";
import { checkReference, referenceProblem } from "@/lib/catastro/referencia";
import { applyPatch, FIELD_NAMES, joinNames, ownSurface, patchNames, planFill, surfaceText, undoPatch, unitValues, readableUse, type AppliedPatch, type SiteField } from "@/lib/catastro/rellenar";
import { isDwelling } from "@/lib/documentos/calculo";
import { allProvinces, provinceFromName, provinceFromPostalCode } from "@/lib/documentos/codigo-postal";
import type { Dossier, InstallationKind, Site } from "@/lib/documentos/tipos";
import { CheckInput, ChoiceInput, FieldGrid, SelectInput, TextInput } from "./campos";
import type { UpdateDossier } from "./tipos";

type Mode = "address" | "reference";

type Step =
  | { name: "form"; message: string | null }
  | { name: "streets"; streets: CadastralStreet[]; search: AddressSearch }
  | { name: "towns"; towns: string[] }
  | { name: "units"; units: CadastralUnit[] }
  | { name: "unit"; unit: CadastralUnit; units: CadastralUnit[] };

const MODES: ReadonlyArray<{ value: Mode; label: string }> = [
  { value: "address", label: "Por la dirección" },
  { value: "reference", label: "Por la referencia" },
];

const PROVINCE_OPTIONS = [{ value: "", label: "Elige la provincia" }, ...allProvinces().map((province) => ({ value: province.code, label: province.name }))];

/** A partir de cuántos inmuebles conviene poder filtrarlos. */
const FILTER_FROM = 12;

interface Query {
  street: string;
  number: string;
  town: string;
  provinceCode: string;
  reference: string;
}

/** Lo que ya está escrito en el emplazamiento, para no volver a teclearlo. */
function queryFrom(site: Site): Query {
  const address = readAddress(site.address);
  return {
    street: [address.typeName, address.name].filter(Boolean).join(" "),
    number: address.number,
    town: site.town,
    provinceCode: (provinceFromName(site.province) ?? provinceFromPostalCode(site.postalCode))?.code ?? "",
    reference: site.cadastralRef,
  };
}

/** Clase de instalación que no cuadra con el uso que figura en el Catastro. */
function kindWarning(kind: InstallationKind, unit: CadastralUnit): string | null {
  if (unit.use === "") return null;
  const home = plain(unit.use) === "RESIDENCIAL";
  // En una casa de campo el uso es agrario aunque haya vivienda
  if (isDwelling(kind) && !home && !unit.parts.some((part) => part.name === "vivienda")) return `En el Catastro figura como «${readableUse(unit.use)}» y la memoria es de una vivienda. Comprueba que es este inmueble.`;
  if ((kind === "premises" || kind === "publicPremises" || kind === "industry") && home) return "En el Catastro figura como vivienda y la memoria es de un local o una industria. Comprueba que es este inmueble.";
  return null;
}

function unitDetail(unit: CadastralUnit): string {
  return [readableUse(unit.use), unit.builtM2 !== null ? `${formatCompact(unit.builtM2)} m²` : "", unit.year !== null ? String(unit.year) : ""].filter(Boolean).join(" · ");
}

interface PickListProps {
  children: ReactNode;
}

function PickList({ children }: PickListProps) {
  return <ul className="mt-2 max-h-80 divide-y divide-border overflow-y-auto rounded-control border-[1.5px] border-input bg-card">{children}</ul>;
}

function PickRow({ title, detail, disabled, onPick }: { title: string; detail?: string; disabled: boolean; onPick: () => void }) {
  return (
    <li>
      <button type="button" disabled={disabled} onClick={onPick} className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left transition-colors duration-150 hover:bg-muted disabled:opacity-55">
        <span className="min-w-0 flex-1">
          <span className="block text-[0.9375rem] leading-snug font-medium break-words text-foreground">{title}</span>
          {detail ? <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{detail}</span> : null}
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
}

interface PanelProps {
  site: Site;
  kind: InstallationKind;
  onApply: (patch: Partial<Site>) => void;
  onClose: () => void;
}

function CadastrePanel({ site, kind, onApply, onClose }: PanelProps) {
  const [query, setQuery] = useState(() => queryFrom(site));
  const [mode, setMode] = useState<Mode>(() => (site.address.trim() === "" && site.cadastralRef.trim() !== "" ? "reference" : "address"));
  const [step, setStep] = useState<Step>({ name: "form", message: null });
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");
  const [withSurface, setWithSurface] = useState(false);
  const [overwrite, setOverwrite] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => pending.current?.abort(), []);
  // Al abrir y al cambiar de paso, el foco va al título y el título queda a la vista
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "nearest" });
  }, [step.name]);

  const foral = mode === "address" ? FORAL_PROVINCES[query.provinceCode] : undefined;
  const typedStreet = readAddress(query.street);
  const typed: TypedNames = mode === "address" ? { street: typedStreet.name, streetType: typedStreet.typeName, town: query.town } : {};
  const change = (patch: Partial<Query>) => {
    setQuery((current) => ({ ...current, ...patch }));
    if (step.name === "form" && step.message) setStep({ name: "form", message: null });
  };

  const go = (next: Step) => {
    setStep(next);
    setFilter("");
    setWithSurface(false);
    setOverwrite(false);
  };
  const fail = (message: string) => setStep({ name: "form", message });

  /** Una consulta cada vez: la nueva deja sin efecto la anterior. */
  const run = async (work: (signal: AbortSignal) => Promise<void>) => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    await work(controller.signal);
    if (!controller.signal.aborted) setBusy(false);
  };

  const showUnits = (found: Outcome<CadastralUnit[]>) => {
    if (!found.ok) return fail(PROBLEM_TEXT[found.problem]);
    go(found.value.length === 1 ? { name: "unit", unit: found.value[0], units: [] } : { name: "units", units: found.value });
  };

  const searchAddress = (town: string) =>
    run(async (signal) => {
      const number = query.number.trim() || typedStreet.number;
      const search: AddressSearch = { provinceCode: query.provinceCode, town, street: typedStreet.name, streetType: typedStreet.type };
      const found = await findStreets(search, { signal });
      if (signal.aborted) return;
      if (!found.ok) return fail(PROBLEM_TEXT[found.problem]);
      if (found.kind === "no-town") return fail("El Catastro no tiene ese municipio en la provincia elegida. Repasa la localidad y la provincia.");
      if (found.kind === "no-street") return fail("El Catastro no encuentra esa vía. Prueba con una sola palabra de su nombre: «Alcalá» en vez de «Calle de Alcalá».");
      if (found.kind === "towns") return go({ name: "towns", towns: found.towns });
      if (!found.exact) {
        // Las que se llaman igual, delante
        const [same, similar] = [found.streets.filter((street) => sameName(street.name, search.street)), found.streets.filter((street) => !sameName(street.name, search.street))];
        return go({ name: "streets", streets: [...same, ...similar], search });
      }
      const units = await findByNumber(search, found.exact, number, { signal });
      if (!signal.aborted) showUnits(units);
    });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (mode === "reference") {
      const check = checkReference(query.reference);
      if (!check.ok) return fail(referenceProblem(query.reference) ?? "Escribe la referencia catastral: está en el recibo del IBI y en la escritura.");
      return void run(async (signal) => {
        const units = await findByReference(check.reference, { signal });
        if (!signal.aborted) showUnits(units);
      });
    }
    if (foral) return;
    const noNumber = query.number.trim() === "" && typedStreet.number === "";
    const missing = [typedStreet.name === "" && "la calle", noNumber && "el número", query.town.trim() === "" && "el municipio", query.provinceCode === "" && "la provincia"].filter((name) => name !== false);
    if (missing.length > 0) return fail(`${missing.length > 1 ? "Faltan" : "Falta"} ${joinNames(missing)}.${noNumber ? " Si la finca no tiene número, búscala por la referencia." : ""}`);
    void searchAddress(query.town);
  };

  /** En la lista no vienen las zonas comunes aparte: se piden solo las del elegido, y si fallan vale lo de la lista. */
  const pickUnit = (unit: CadastralUnit, units: CadastralUnit[]) => {
    if (unit.reference.length !== 20) return go({ name: "unit", unit, units });
    void run(async (signal) => {
      const found = await findByReference(unit.reference, { signal });
      if (!signal.aborted) go({ name: "unit", unit: found.ok && found.value.length === 1 ? found.value[0] : unit, units });
    });
  };

  const words = plain(filter).split(" ").filter(Boolean);
  const matches = (unit: CadastralUnit) => {
    const label = plain(`${unit.interior} ${readableUse(unit.use)}`);
    return words.every((word) => label.includes(word));
  };

  return (
    <section aria-label="Buscar en el Catastro" className="mb-4 rounded-card border-[1.5px] border-input bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <h4 ref={heading} tabIndex={-1} className="scroll-mt-24 pt-1.5 text-[0.9375rem] font-semibold text-foreground outline-none">
          {step.name === "streets" ? "¿Qué vía es?" : step.name === "towns" ? "¿Qué municipio es?" : step.name === "units" ? "¿Cuál es el inmueble?" : step.name === "unit" ? "¿Es este?" : "Buscar en el Catastro"}
        </h4>
        <button type="button" aria-label="Cerrar la búsqueda en el Catastro" onClick={onClose} className="-mt-1 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted-foreground hover:bg-muted hover:text-foreground">
          <X aria-hidden className="size-5" />
        </button>
      </div>

      {step.name === "form" ? (
        <form onSubmit={submit} noValidate className="mt-2">
          <ChoiceInput label="Cómo quieres buscar" value={mode} onChange={(value) => { setMode(value); setStep({ name: "form", message: null }); }} options={MODES} />
          {mode === "address" ? (
            <FieldGrid className="mt-3">
              <TextInput label="Calle o plaza" value={query.street} onChange={(street) => change({ street })} placeholder="Calle Mayor" className="col-span-2 sm:col-span-3" />
              <TextInput label="Número" value={query.number} onChange={(number) => change({ number: number.replace(/\D/g, "").slice(0, 4) })} inputMode="numeric" />
              <TextInput label="Municipio" value={query.town} onChange={(town) => change({ town })} className="sm:col-span-2" />
              <SelectInput label="En qué provincia" value={query.provinceCode} onChange={(provinceCode) => change({ provinceCode })} options={PROVINCE_OPTIONS} className="col-span-2" />
            </FieldGrid>
          ) : (
            <TextInput label="Referencia (20 caracteres, o 14 para la finca entera)" value={query.reference} onChange={(reference) => change({ reference })} placeholder="9872023VH5797S0001WX" className="mt-3" />
          )}
          {foral ? (
            <Notice className="mt-3">
              {foral} tiene su propio catastro, y esta búsqueda no llega allí. Copia los datos del recibo de la contribución o de su catastro.
            </Notice>
          ) : null}
          <div role="alert">{step.message ? <Notice tone="warn" className="mt-3">{step.message}</Notice> : null}</div>
          <Button type="submit" className="mt-3 w-full sm:w-auto" loading={busy} disabled={Boolean(foral)}>
            <Search aria-hidden />
            {busy ? "Buscando…" : "Buscar"}
          </Button>
        </form>
      ) : null}

      {step.name === "towns" ? (
        <>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">El Catastro no conoce «{query.town.trim()}» con ese nombre. Estos se le parecen:</p>
          <PickList>
            {step.towns.map((town) => (
              <PickRow key={town} title={readableName(town, query.town)} disabled={busy} onPick={() => { change({ town: readableName(town, query.town) }); void searchAddress(town); }} />
            ))}
          </PickList>
        </>
      ) : null}

      {step.name === "streets" ? (
        <>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Hay {step.streets.length === 1 ? "una vía que se parece" : `${step.streets.length} vías que se parecen`} a «{query.street.trim()}»:</p>
          <PickList>
            {step.streets.map((street) => (
              <PickRow
                key={`${street.type} ${street.name}`}
                title={`${streetTypeName(street.type, typedStreet.typeName)} ${readableName(street.name, typedStreet.name)}`}
                disabled={busy}
                onPick={() =>
                  void run(async (signal) => {
                    const units = await findByNumber(step.search, street, query.number.trim() || typedStreet.number, { signal });
                    if (!signal.aborted) showUnits(units);
                  })
                }
              />
            ))}
          </PickList>
        </>
      ) : null}

      {step.name === "units" ? (
        <UnitList units={step.units} matches={matches} filter={filter} onFilter={setFilter} busy={busy} typed={typed} onPick={(unit) => pickUnit(unit, step.units)} />
      ) : null}

      {step.name === "unit" ? (
        <UnitCard
          unit={step.unit}
          site={site}
          kind={kind}
          typed={typed}
          withSurface={withSurface}
          onSurface={setWithSurface}
          overwrite={overwrite}
          onOverwrite={setOverwrite}
          onApply={onApply}
        />
      ) : null}

      {step.name !== "form" ? (
        <Button variant="ghost" size="compact" className="mt-2 -ml-2" disabled={busy} onClick={() => go(step.name === "unit" && step.units.length > 0 ? { name: "units", units: step.units } : { name: "form", message: null })}>
          {step.name === "unit" && step.units.length > 0 ? "Elegir otro del mismo número" : "Cambiar la búsqueda"}
        </Button>
      ) : null}
      <p aria-live="polite" className="sr-only">
        {busy ? "Preguntando al Catastro" : ""}
      </p>
      <p className="mt-3 border-t border-border pt-3 text-xs leading-snug text-muted-foreground">
        Fuente:{" "}
        <a href={CADASTRE_SITE} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
          Sede Electrónica del Catastro
        </a>{" "}
        (Dirección General del Catastro). Tu dispositivo le pregunta directamente al pulsar, y solo le envía la dirección o la referencia que buscas. No da el nombre del titular.
      </p>
    </section>
  );
}

interface UnitListProps {
  units: CadastralUnit[];
  matches: (unit: CadastralUnit) => boolean;
  filter: string;
  onFilter: (value: string) => void;
  busy: boolean;
  typed: TypedNames;
  onPick: (unit: CadastralUnit) => void;
}

function UnitList({ units, matches, filter, onFilter, busy, typed, onPick }: UnitListProps) {
  const whole = wholeBuilding(units);
  const shown = units.filter(matches);
  return (
    <>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
        {whole ? `${unitAddress(whole, typed)}: ` : ""}
        {units.length} inmuebles.
      </p>
      {units.length > FILTER_FROM ? <TextInput label="Filtrar por planta, puerta o uso" value={filter} onChange={onFilter} placeholder="planta 3" className="mt-2" /> : null}
      <PickList>
        {whole && filter.trim() === "" ? <PickRow title="El edificio entero" detail="Para el enlace, las zonas comunes o un garaje: la referencia de la finca, de 14 caracteres" disabled={busy} onPick={() => onPick(whole)} /> : null}
        {shown.map((unit) => (
          <PickRow key={unit.reference} title={unit.interior ? unit.interior.charAt(0).toLocaleUpperCase("es") + unit.interior.slice(1) : unitAddress(unit, typed)} detail={unitDetail(unit)} disabled={busy} onPick={() => onPick(unit)} />
        ))}
        {shown.length === 0 ? <li className="px-3 py-3 text-sm text-muted-foreground">Ninguno con «{filter.trim()}».</li> : null}
      </PickList>
    </>
  );
}

interface UnitCardProps {
  unit: CadastralUnit;
  site: Site;
  kind: InstallationKind;
  typed: TypedNames;
  withSurface: boolean;
  onSurface: (value: boolean) => void;
  overwrite: boolean;
  onOverwrite: (value: boolean) => void;
  onApply: (patch: Partial<Site>) => void;
}

function UnitCard({ unit, site, kind, typed, withSurface, onSurface, overwrite, onOverwrite, onApply }: UnitCardProps) {
  const surface = ownSurface(unit, isDwelling(kind));
  const { fill, differ } = planFill(site, unitValues(unit, typed));
  const patch: Partial<Site> = { ...fill, ...(overwrite ? differ : {}), ...(withSurface && surface !== null ? { surfaceM2: surface } : {}) };
  const place = [unit.postalCode, readableName(unit.town, typed.town)].filter(Boolean).join(" ");
  const warning = kindWarning(kind, unit);
  const nothing = Object.keys(patch).length === 0;
  return (
    <div className="mt-1">
      <p className="text-base leading-snug font-semibold break-words text-foreground">{unitAddress(unit, typed) || "Sin dirección en el Catastro"}</p>
      <p className="mt-0.5 text-sm text-foreground">
        {place}
        {unit.province && unit.province !== readableName(unit.town, typed.town) ? ` (${unit.province})` : ""}
      </p>
      <p className="mt-1 font-mono text-sm break-all text-foreground">{unit.reference}</p>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
        {[unit.reference.length === 14 ? "Finca entera" : readableUse(unit.use), surfaceText(unit), unit.year !== null ? `año ${unit.year}` : ""].filter(Boolean).join(" · ")}
      </p>
      {warning ? <Notice tone="warn" className="mt-3">{warning}</Notice> : null}
      {surface !== null && site.surfaceM2 !== surface ? (
        <CheckInput
          label={`${site.surfaceM2 === null ? "Poner" : `Cambiar ${formatCompact(site.surfaceM2)} por`} ${formatCompact(surface)} m² en Superficie`}
          detail="Es superficie construida. Varios impresos piden la útil, que es menor: en ese caso, mejor mídela."
          checked={withSurface}
          onChange={onSurface}
          className="mt-2"
        />
      ) : null}
      {Object.keys(differ).length > 0 ? (
        <div className="mt-1">
          <CheckInput label="Cambiar también lo que ya tienes escrito" checked={overwrite} onChange={onOverwrite} />
          <ul className="ml-9 space-y-1 text-xs leading-snug break-words text-muted-foreground">
            {(Object.keys(differ) as SiteField[]).map((field) => (
              <li key={field}>
                <span className="first-letter:uppercase inline-block">{FIELD_NAMES[field]}</span>: «{String(site[field]).trim()}» por «{String(differ[field])}»
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {nothing ? (
        <p className="mt-3 text-sm leading-relaxed text-foreground">{Object.keys(differ).length > 0 ? "Lo demás ya está escrito." : "Ya tienes escrito todo lo que dice el Catastro."}</p>
      ) : (
        <Button className="mt-3 w-full whitespace-normal sm:w-auto" onClick={() => onApply(patch)}>
          Rellenar con estos datos
        </Button>
      )}
    </div>
  );
}

interface CadastreSearchProps {
  dossier: Dossier;
  update: UpdateDossier;
  /** Otros botones de la misma fila. */
  children?: ReactNode;
}

/** Botón que abre el buscador y, al terminar, dice qué se ha rellenado. */
export function CadastreSearch({ dossier, update, children }: CadastreSearchProps) {
  const { site, kind } = dossier;
  const [open, setOpen] = useState(false);
  const [applied, setApplied] = useState<AppliedPatch | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (applied) done.current?.focus();
  }, [applied]);

  // Con otra memoria abierta ya no hay nada que deshacer
  const stillThere = applied !== null && (Object.keys(applied.after) as SiteField[]).some((field) => site[field] === applied.after[field]);
  const official = applied?.after.address !== undefined || applied?.after.town !== undefined;

  return (
    <>
      <div ref={row} className="mb-3 flex flex-wrap gap-2 empty:hidden">
        {open ? null : (
          <Button variant="outline" size="compact" onClick={() => { setOpen(true); setApplied(null); }}>
            <Search aria-hidden />
            Buscar en el Catastro
          </Button>
        )}
        {children}
      </div>
      {open ? (
        <CadastrePanel
          site={site}
          kind={kind}
          onClose={() => {
            setOpen(false);
            // El foco vuelve al botón que lo abrió, que se pinta en el siguiente fotograma
            requestAnimationFrame(() => row.current?.querySelector("button")?.focus());
          }}
          onApply={(patch) => {
            setApplied(applyPatch({ ...site }, patch));
            update((draft) => void applyPatch(draft.site, patch));
            setOpen(false);
          }}
        />
      ) : null}
      {applied && stillThere && !open ? (
        <div ref={done} tabIndex={-1} className="mb-4 outline-none">
          <Notice>
            <p>
              Rellenado con los datos del Catastro: {patchNames(applied.after)}.{official ? " El Catastro escribe sin tildes: repasa los nombres." : ""}
            </p>
            <Button
              variant="outline"
              size="compact"
              className="mt-2"
              onClick={() => {
                update((draft) => undoPatch(draft.site, applied));
                setApplied(null);
              }}
            >
              Deshacer
            </Button>
          </Notice>
        </div>
      ) : null}
    </>
  );
}
