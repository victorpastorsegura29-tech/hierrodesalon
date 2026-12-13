"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { ArrowRight, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { calculatorPath, calculators, searchCalculators } from "@/lib/calculadoras";
import { CalculatorIcon } from "./calculator-icon";

const MAX_RESULTS = 5;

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

  return (
    <div className="relative">
      <form role="search" onSubmit={(event) => event.preventDefault()}>
        <label htmlFor={id} className="sr-only">
          Buscar calculadora
        </label>
        <Search aria-hidden className="pointer-events-none absolute top-[1.125rem] left-4 size-5 text-muted-foreground" />
        <input
          id={id}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Busca: caída de tensión, dBµV…"
          autoComplete="off"
          enterKeyHint="search"
          aria-controls={`${id}-results`}
          className="h-14 w-full rounded-control border-[1.5px] border-input bg-card pr-4 pl-12 text-base text-foreground shadow-card transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground focus:border-primary focus:ring-3 focus:ring-primary/25 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        />
      </form>

      <div id={`${id}-results`} aria-live="polite">
        {trimmed ? (
          <div className="absolute inset-x-0 top-full z-20 mt-2 overflow-hidden rounded-card border border-border bg-card shadow-raised">
            {shown.length === 0 ? (
              <p className="px-4 py-4 text-[0.9375rem] text-muted-foreground">
                No hay ninguna calculadora con «{trimmed}». Prueba con otra palabra o mira la{" "}
                <a href="#calculadoras" className="font-medium text-primary-text underline underline-offset-4">
                  lista completa
                </a>
                .
              </p>
            ) : (
              <ul>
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
            )}
            {results.length > MAX_RESULTS ? (
              <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">
                Y {results.length - MAX_RESULTS} más en la{" "}
                <a href="#calculadoras" className="font-medium text-primary-text underline underline-offset-4">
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
