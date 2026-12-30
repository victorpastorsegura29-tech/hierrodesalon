"use client";

// Cliente del presupuesto: elegirlo de la agenda (con su NIF, domicilio y la
// dirección de la obra) en vez de teclearlo, y ver de qué obra es.

import { useRef, useState } from "react";
import { BookUser, FolderOpen, IdCard, Unlink } from "lucide-react";
import { AgendaPicker } from "@/components/obras/agenda-picker";
import { useAgenda } from "@/components/obras/use-agenda";
import { Button } from "@/components/ui/button";
import { TextInput } from "@/app/documentos/campos";
import { agendaChoiceFor, budgetClientFromAgenda, type AgendaChoice } from "@/lib/obras/obra";
import type { SavedBudget } from "@/lib/presupuesto/guardados";

export function BudgetClientTools({ budget, change }: { budget: SavedBudget; change: (recipe: (draft: SavedBudget) => void) => void }) {
  const agenda = useAgenda();
  const [picking, setPicking] = useState(false);
  const { settings } = budget;
  const hasDetails = [settings.clientIdNumber, settings.clientAddress, settings.clientPhone, settings.clientEmail].some((value) => value.trim() !== "");
  const [showDetails, setShowDetails] = useState(hasDetails);
  const opened = useRef(false);
  if (!agenda) return null;
  const linked = budget.installationId ? agendaChoiceFor(agenda.data, budget.installationId) : null;

  const pick = (choice: AgendaChoice) => {
    const fromAgenda = budgetClientFromAgenda(choice);
    change((draft) => {
      draft.settings.client = fromAgenda.client;
      draft.settings.clientIdNumber = fromAgenda.clientIdNumber;
      draft.settings.clientAddress = fromAgenda.clientAddress;
      draft.settings.clientPhone = fromAgenda.clientPhone;
      draft.settings.clientEmail = fromAgenda.clientEmail;
      if (fromAgenda.site !== null) draft.settings.site = fromAgenda.site;
      draft.installationId = choice.installation?.id ?? null;
    });
    setShowDetails(true);
    setPicking(false);
  };

  const field = (key: "clientIdNumber" | "clientAddress" | "clientPhone" | "clientEmail") => (value: string) => change((draft) => void (draft.settings[key] = value));

  return (
    <div className="mt-4 border-t border-border pt-3.5">
      <div className="flex flex-wrap items-center gap-2">
        {linked?.installation ? (
          <p className="mr-auto min-w-0 flex-1 basis-56 text-sm leading-snug text-foreground">
            <BookUser aria-hidden className="mr-1.5 inline size-4 align-[-3px] text-muted-foreground" />
            Obra de tu agenda: <strong>{linked.installation.address}</strong>
          </p>
        ) : null}
        {linked?.installation ? (
          <>
            <a
              href={`/obras?id=${encodeURIComponent(linked.installation.id)}`}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-control px-2.5 text-sm font-semibold text-primary-text hover:bg-muted"
            >
              <FolderOpen aria-hidden className="size-4" />
              Ver la obra
            </a>
            <Button variant="ghost" size="compact" onClick={() => change((draft) => void (draft.installationId = null))} aria-label="Separar este presupuesto de la obra">
              <Unlink aria-hidden />
              Separar
            </Button>
          </>
        ) : null}
        <Button variant="outline" size="compact" onClick={() => setPicking((open) => !open)} aria-expanded={picking}>
          <BookUser aria-hidden />
          {linked ? "Elegir otro cliente" : "Elegir de la agenda"}
        </Button>
        {!showDetails ? (
          <Button
            variant="outline"
            size="compact"
            onClick={() => {
              opened.current = true;
              setShowDetails(true);
            }}
          >
            <IdCard aria-hidden />
            NIF, domicilio y contacto del cliente
          </Button>
        ) : null}
      </div>
      {picking ? <AgendaPicker className="mt-3" data={agenda.data} onPick={pick} onClose={() => setPicking(false)} title="Cliente de la agenda" /> : null}
      {showDetails ? (
        <div
          // El botón que los abre desaparece: el foco pasa al primer campo
          ref={(node) => {
            if (!node || !opened.current) return;
            opened.current = false;
            node.querySelector("input")?.focus();
          }}
          className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <TextInput label="NIF del cliente" value={settings.clientIdNumber} onChange={field("clientIdNumber")} />
          <TextInput label="Domicilio del cliente" value={settings.clientAddress} onChange={field("clientAddress")} className="lg:col-span-3" />
          <TextInput label="Teléfono" type="tel" inputMode="tel" value={settings.clientPhone} onChange={field("clientPhone")} />
          <TextInput label="Correo" type="email" inputMode="email" value={settings.clientEmail} onChange={field("clientEmail")} className="lg:col-span-2" />
          <p className="self-end text-xs leading-snug text-muted-foreground sm:col-span-2 lg:col-span-1">Salen en el PDF, debajo del nombre del cliente.</p>
        </div>
      ) : null}
    </div>
  );
}
