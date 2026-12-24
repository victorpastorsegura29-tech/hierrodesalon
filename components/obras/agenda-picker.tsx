"use client";

// Elegir un cliente (y, si tiene, una de sus instalaciones) de la agenda del
// dispositivo, para no volver a teclear sus datos en Memorias o en el
// presupuesto.

import Link from "next/link";
import { useMemo, useState } from "react";
import { MapPin, Search, User, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AgendaData } from "@/lib/agenda/tipos";
import { INSTALLATION_KINDS } from "@/lib/normativa/itc-bt-05";
import { normalizeText, type AgendaChoice } from "@/lib/obras/obra";
import { cn } from "@/lib/utils";

/** Cuántas filas se enseñan antes de pedir que se busque. */
const SHOWN = 40;

interface Row {
  key: string;
  choice: AgendaChoice;
  title: string;
  detail: string;
}

function rowsFor(data: AgendaData): Array<Row & { haystack: string }> {
  const rows: Array<Row & { haystack: string }> = [];
  const clients = [...data.clients].sort((a, b) => a.name.localeCompare(b.name, "es"));
  for (const client of clients) {
    const installations = data.installations.filter((installation) => installation.clientId === client.id);
    const base = [client.name, client.idNumber, client.phone, client.town].join(" ");
    for (const installation of installations) {
      rows.push({
        key: installation.id,
        choice: { client, installation },
        title: client.name,
        detail: `${installation.address} · ${INSTALLATION_KINDS[installation.kind].label}`,
        haystack: normalizeText(`${base} ${installation.address}`),
      });
    }
    rows.push({
      key: `${client.id}-solo`,
      choice: { client, installation: null },
      title: client.name,
      detail: installations.length > 0 ? "Solo los datos del cliente (otra dirección)" : [client.idNumber && `NIF ${client.idNumber}`, client.phone].filter(Boolean).join(" · ") || "Cliente sin instalaciones",
      haystack: normalizeText(base),
    });
  }
  return rows;
}

export function AgendaPicker({
  data,
  onPick,
  onClose,
  title = "Elegir de la agenda",
  className,
}: {
  data: AgendaData;
  onPick: (choice: AgendaChoice) => void;
  onClose: () => void;
  title?: string;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const all = useMemo(() => rowsFor(data), [data]);
  const words = normalizeText(query).split(" ").filter(Boolean);
  const rows = words.length === 0 ? all : all.filter((row) => words.every((word) => row.haystack.includes(word)));

  return (
    <section aria-label={title} className={cn("rounded-card border border-border bg-card p-3 shadow-card sm:p-4", className)}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-lg leading-tight font-bold text-foreground">{title}</h3>
        <Button variant="ghost" size="compact" onClick={onClose} aria-label="Cerrar sin elegir">
          <X aria-hidden />
        </Button>
      </div>
      {data.clients.length === 0 ? (
        <p className="mt-2 text-sm leading-snug text-muted-foreground">
          Tu agenda de este dispositivo está vacía. Apunta a tus clientes en la{" "}
          <Link href="/agenda" className="font-semibold text-primary-text underline underline-offset-2">
            Agenda
          </Link>{" "}
          o, cuando rellenes los datos del titular, pulsa «Apuntar en la agenda».
        </p>
      ) : (
        <>
          <label className="relative mt-2 block">
            <span className="sr-only">Buscar en la agenda</span>
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Nombre, NIF, teléfono o dirección"
              autoFocus
              className="h-11 w-full rounded-control border-[1.5px] border-input bg-card pr-3 pl-10 text-[0.9375rem] text-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
            />
          </label>
          {rows.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">Nada coincide con «{query.trim()}».</p>
          ) : (
            <ul className="mt-2 max-h-80 divide-y divide-border overflow-y-auto rounded-control border border-border">
              {rows.slice(0, SHOWN).map((row) => (
                <li key={row.key}>
                  <button type="button" onClick={() => onPick(row.choice)} className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                    {row.choice.installation ? (
                      <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <User aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="min-w-0">
                      <span className="block font-semibold break-words text-foreground">{row.title}</span>
                      <span className="block text-sm break-words text-muted-foreground">{row.detail}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {rows.length > SHOWN ? <p className="mt-2 text-xs text-muted-foreground">Hay {rows.length - SHOWN} más: escribe para encontrarlos.</p> : null}
        </>
      )}
    </section>
  );
}
