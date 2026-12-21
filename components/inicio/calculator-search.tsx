"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { ArrowRight, ClipboardCheck, FileText, HardHat, LayoutGrid, Receipt, Search, Upload, CalendarDays, Pin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { calculatorPath, calculators, normalizeSearch, searchCalculators } from "@/lib/calculadoras";
import { CalculatorIcon } from "./calculator-icon";

const MAX_RESULTS = 5;
const tools = [
  { href: "/documentos", name: "Memoria y boletín", detail: "Documentos", icon: FileText, keywords: "hacer preparar descargar memoria tecnica diseño mtd boletin cie certificado instalacion papeleo" },
  { href: "/planos", name: "Medir plano", detail: "Planos", icon: Upload, keywords: "subir abrir medir plano dxf dwg pdf medicion metros" },
  { href: "/cuadro", name: "Cuadro eléctrico", detail: "Cuadro", icon: LayoutGrid, keywords: "montar cablear cuadro electrico diferencial magnetotermico pia iga telerruptor minutero automatico escalera rele contactor unifilar esquema simulador" },
  { href: "/presupuesto", name: "Presupuesto", detail: "Presupuestos", icon: Receipt, keywords: "hacer preparar presupuesto presupuestar partidas precios oferta" },
  { href: "/acta-pruebas", name: "Acta de pruebas", detail: "En la obra", icon: ClipboardCheck, keywords: "acta pruebas medir aislamiento continuidad tierra diferencial mediciones" },
  { href: "/partes", name: "Parte de trabajo", detail: "En la obra", icon: HardHat, keywords: "parte partes trabajo horas firma cliente" },
  { href: "/agenda", name: "Agenda", detail: "En la obra", icon: CalendarDays, keywords: "agenda cita calendario inspeccion clientes" },
  { href: "/guardados", name: "Cálculos guardados", detail: "Guardados", icon: Pin, keywords: "calculos guardados historial recientes" },
];

/**
 * Buscador de calculadoras de la portada. Filtra al escribir, sin tildes ni
 * mayúsculas: "caida", "seccion", "dbuv"...
 */
export function CalculatorSearch() {
  const id = useId();
  const [query, setQuery] = useState("");
  const trimmed = query.trim();
  const results = trimmed ? searchCalculators(trimmed) : [];
  const shown = results.slice(0, MAX_RESULTS);
  const terms = normalizeSearch(trimmed).split(/\s+/).filter(Boolean);
  const taskResults = terms.length ? tools.filter(tool => {
    const text = normalizeSearch([tool.name, tool.detail, tool.keywords].join(" "));
    return terms.every(term => text.includes(term));
  }) : [];

  return (
    <div className="relative">
      <form role="search" onSubmit={(event) => event.preventDefault()}>
        <label htmlFor={id} className="sr-only">
          Buscar calculadora o herramienta
        </label>
        <Search aria-hidden className="pointer-events-none absolute top-[1.125rem] left-4 size-5 text-muted-foreground" />
        <input
          id={id}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Busca: sección, boletín, parte…"
          autoComplete="off"
          enterKeyHint="search"
          aria-controls={`${id}-results`}
          className="h-14 w-full rounded-control border-[1.5px] border-input bg-card pr-4 pl-12 text-base text-foreground transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
      </form>

      <div id={`${id}-results`} aria-live="polite">
        {trimmed ? (
          <div className="mt-2 overflow-hidden rounded-card border border-border bg-card">
            {taskResults.length > 0 && (
              <ul aria-label="Herramientas">
                {taskResults.map(({ href, name, detail, icon: Icon }) => (
                  <li key={href} className="border-b border-border">
                    <Link href={href} className="flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-muted">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary-text"><Icon aria-hidden className="size-5" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold text-foreground">{name}</span>
                        <span className="text-sm text-muted-foreground">{detail}</span>
                      </span>
                      <ArrowRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {shown.length === 0 && taskResults.length === 0 ? (
              <p className="px-4 py-4 text-[0.9375rem] text-muted-foreground">
                No hay ninguna herramienta con «{trimmed}». Prueba con otra palabra o mira la{" "}
                <a href="/calculadoras#lista" className="font-medium text-primary-text underline underline-offset-4">
                  lista completa
                </a>
                .
              </p>
            ) : shown.length > 0 ? (
              <ul aria-label="Calculadoras">
                {shown.map((entry) => {
                  const row = (
                    <>
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary-text">
                        <CalculatorIcon name={entry.icon} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.9375rem] font-semibold text-foreground">{entry.name}</span>
                        <span className="label-instrument block truncate text-muted-foreground">
                          {entry.norm}
                        </span>
                      </span>
                      {entry.available ? (
                        <ArrowRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                      ) : (
                        <Badge>Próximamente</Badge>
                      )}
                    </>
                  );
                  return (
                    <li key={entry.slug} className="border-b border-border last:border-b-0">
                      {entry.available ? (
                        <Link href={calculatorPath(entry)} className="flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-muted">
                          {row}
                        </Link>
                      ) : (
                        <div className="flex min-h-16 items-center gap-3 px-4 py-2">{row}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {results.length > MAX_RESULTS ? (
              <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">
                Y {results.length - MAX_RESULTS} más en la{" "}
                <a href="/calculadoras#lista" className="font-medium text-primary-text underline underline-offset-4">
                  lista completa
                </a>{" "}
                ({calculators.length} calculadoras).
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
