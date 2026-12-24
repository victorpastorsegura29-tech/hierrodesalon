"use client";

// Buscador del catálogo dentro del presupuesto: se escribe lo que se busca
// («diferencial 30», «2,5», una referencia) y se añade con su precio. Busca a
// la vez en los artículos propios, en la lista básica y en las tarifas
// importadas en este dispositivo.

import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, Plus, Search, X } from "lucide-react";
import { useImportedTariffs } from "@/components/presupuesto/use-imported-tariffs";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/formato";
import { CATALOG_FAMILIES, searchArticles, type CatalogData, type CatalogFamily, type Prices } from "@/lib/presupuesto/catalogo";
import { importedEntries, ownEntries, type CatalogEntry } from "@/lib/presupuesto/entradas";
import { unitLabel, type BudgetUnit } from "@/lib/presupuesto/presupuesto";
import { cn } from "@/lib/utils";

const SHOWN = 30;

const UNIT_WORDS: Record<BudgetUnit, string> = { ud: "la unidad", m: "el metro", h: "la hora", m2: "el metro cuadrado", kg: "el kilo" };

export const priceText = (entry: Pick<CatalogEntry, "price" | "unit">) => `${formatNumber(entry.price, 2)} €/${unitLabel(entry.unit)}`;

interface CatalogPickerProps {
  prices: Prices;
  catalog: CatalogData;
  title: string;
  /** Texto con el que empieza la búsqueda. */
  initialQuery?: string;
  /** Se elige uno solo (material de una partida del plano): el botón dice «Elegir». */
  single?: boolean;
  /** Familia por la que empieza filtrado (se puede quitar). */
  family?: CatalogFamily;
  onPick(entry: CatalogEntry): void;
  onClose(): void;
}

export function CatalogPicker({ prices, catalog, title, initialQuery = "", single = false, family, onPick, onClose }: CatalogPickerProps) {
  const [query, setQuery] = useState(initialQuery);
  const [onlyFamily, setOnlyFamily] = useState(family !== undefined);
  const deferred = useDeferredValue(query);
  const [scope, setScope] = useState<string>("all");
  const [added, setAdded] = useState<string | null>(null);
  const { tariffs, error } = useImportedTariffs();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  useEffect(() => {
    if (added === null) return;
    const timer = window.setTimeout(() => setAdded(null), 1800);
    return () => window.clearTimeout(timer);
  }, [added]);

  const own = useMemo(() => ownEntries(prices, catalog), [prices, catalog]);
  const imported = useMemo(() => importedEntries(tariffs ?? [], catalog.marginPercent), [tariffs, catalog.marginPercent]);
  const pool = useMemo(() => {
    const all = scope === "mine" ? own : scope !== "all" ? imported.filter((entry) => entry.imported?.tariff.id === scope) : [...own, ...imported];
    return onlyFamily && family ? all.filter((entry) => entry.family === family) : all;
  }, [scope, own, imported, onlyFamily, family]);
  const found = useMemo(() => searchArticles(pool, deferred, SHOWN + 1), [pool, deferred]);
  const more = found.length > SHOWN;
  const shown = found.slice(0, SHOWN);

  const pick = (entry: CatalogEntry) => {
    onPick(entry);
    if (!single) setAdded(entry.key);
  };

  const scopes = [
    { id: "all", label: "Todo" },
    { id: "mine", label: "Tu catálogo" },
    ...(tariffs ?? []).map((tariff) => ({ id: tariff.id, label: tariff.name })),
  ];

  return (
    <section aria-label={title} className="rounded-card border-[1.5px] border-foreground bg-card p-4 shadow-sm sm:p-5" data-catalog-picker>
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-lg leading-tight font-bold text-foreground">{title}</h3>
        <button type="button" onClick={onClose} aria-label="Cerrar el catálogo" className="-m-1.5 rounded-control p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="size-5" aria-hidden />
        </button>
      </div>

      <div className="relative mt-3">
        <label htmlFor={inputId} className="sr-only">
          Buscar en el catálogo
        </label>
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-[1.125rem] -translate-y-1/2 text-muted-foreground" />
        <input
          ref={input}
          id={inputId}
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          value={query}
          placeholder="Busca: diferencial 30 mA, cable 2,5, una referencia…"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && shown.length > 0) {
              event.preventDefault();
              pick(shown[0]);
            } else if (event.key === "Escape") onClose();
          }}
          className="h-11 w-full rounded-control border-[1.5px] border-input bg-card pr-3 pl-10 text-[0.9375rem] text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
        />
      </div>

      {scopes.length > 2 || family ? (
        <div className="-mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label="Dónde buscar">
          {family ? (
            <button
              type="button"
              aria-pressed={onlyFamily}
              onClick={() => setOnlyFamily((value) => !value)}
              className={cn(
                "shrink-0 rounded-tag border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap",
                onlyFamily ? "border-foreground bg-foreground text-background" : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              Solo {CATALOG_FAMILIES[family].name.toLowerCase()}
            </button>
          ) : null}
          {(scopes.length > 2 ? scopes : []).map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={scope === item.id}
              onClick={() => setScope(item.id)}
              className={cn(
                "shrink-0 rounded-tag border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap",
                scope === item.id ? "border-foreground bg-foreground text-background" : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {error ? <p className="mt-3 text-sm text-warn-text">{error}</p> : null}

      <ul className="mt-3 divide-y divide-border border-y border-border" aria-label="Resultados">
        {shown.map((entry) => (
          <li key={entry.key} className="flex items-center gap-3 py-2.5" data-entry={entry.key}>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-foreground">{entry.description}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {[entry.code, entry.source || CATALOG_FAMILIES[entry.family].name, entry.origin === "default" ? "precio orientativo" : entry.origin === "none" ? "sin precio" : ""]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <span className="shrink-0 text-right font-mono text-sm whitespace-nowrap">{entry.origin === "none" ? "—" : priceText(entry)}</span>
            <Button
              variant={added === entry.key ? "primary" : "outline"}
              size="compact"
              className="min-h-10 shrink-0 px-3"
              aria-label={`${single ? "Elegir" : "Añadir"} ${entry.description}${entry.origin === "none" ? ", sin precio" : `, ${formatNumber(entry.price, 2)} € ${UNIT_WORDS[entry.unit]}`}`}
              onClick={() => pick(entry)}
            >
              {added === entry.key ? <Check aria-hidden /> : <Plus aria-hidden />}
              <span className="hidden sm:inline">{added === entry.key ? "Añadido" : single ? "Elegir" : "Añadir"}</span>
            </Button>
          </li>
        ))}
      </ul>

      {shown.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {tariffs === null ? "Buscando también en tus tarifas…" : "No hay nada con esas palabras. Prueba con menos o escribe la referencia."}
        </p>
      ) : more ? (
        <p className="mt-3 text-xs text-muted-foreground">Hay más resultados: escribe otra palabra para afinar.</p>
      ) : null}

      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        Precios sin IVA.
        {catalog.marginPercent > 0
          ? ` A lo que te cuesta se le suma tu margen del ${formatNumber(catalog.marginPercent, Number.isInteger(catalog.marginPercent) ? 0 : 1)} %.`
          : " Los de las tarifas, con tu descuento y sin margen: ponlo en tu catálogo."}{" "}
        <Link href="/presupuesto/catalogo" className="font-semibold text-primary-text underline underline-offset-2">
          Tu catálogo y tarifas
        </Link>
      </p>
    </section>
  );
}
