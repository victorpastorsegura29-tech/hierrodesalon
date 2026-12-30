"use client";

import { useMemo, useState } from "react";
import { CalendarPlus, ChevronRight, ClipboardCheck, FolderOpen, Mail, MessageCircle, Pencil, Phone, Plus, Search, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { longDate, relativeLabel } from "@/lib/agenda/fechas";
import { periodicInspection } from "@/lib/agenda/inspecciones";
import { mailLink, telLink, whatsappLink } from "@/lib/agenda/mensajes";
import { APPOINTMENT_KIND_LABELS, type AgendaData, type Client, type Installation } from "@/lib/agenda/tipos";
import { INSTALLATION_KINDS } from "@/lib/normativa/itc-bt-05";
import { clientAddressLine } from "@/lib/obras/obra";
import { cn } from "@/lib/utils";
import { Sheet } from "./hoja";
import { DoneAppointmentRow } from "./tarjeta-aviso";

/** Lista de clientes con buscador (por nombre, teléfono o dirección). */
export function ClientsView({
  data,
  today,
  onOpen,
  onNew,
}: {
  data: AgendaData;
  today: string;
  onOpen: (clientId: string) => void;
  onNew: () => void;
}) {
  const [query, setQuery] = useState("");

  const rows = useMemo(() => {
    const normalize = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const q = normalize(query.trim());
    return data.clients
      .map((client) => {
        const installations = data.installations.filter((installation) => installation.clientId === client.id);
        const plans = installations.map(periodicInspection);
        const failed = plans.some((plan) => plan.failedOn !== null);
        const next = plans
          .map((plan) => plan.nextDue)
          .filter((date): date is string => Boolean(date))
          .sort()[0];
        const haystack = normalize([client.name, client.phone, client.email, client.idNumber, client.town, ...installations.map((i) => i.address)].join(" "));
        return { client, installations, next, failed, match: !q || haystack.includes(q) };
      })
      .filter((row) => row.match)
      .sort((a, b) => a.client.name.localeCompare(b.client.name, "es"));
  }, [data, query]);

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <label className="relative flex-1">
          <span className="sr-only">Buscar cliente</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Nombre, teléfono o dirección"
            className="h-[3.25rem] w-full rounded-control border-[1.5px] border-input bg-card pr-3.5 pl-11 text-base text-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
          />
        </label>
        <Button onClick={onNew}>
          <Plus aria-hidden />
          Nuevo cliente
        </Button>
      </div>

      {rows.length ? (
        <ul className="mt-4 divide-y divide-border overflow-hidden rounded-card border border-border bg-card shadow-card">
          {rows.map(({ client, installations, next, failed }) => (
            <li key={client.id}>
              <button type="button" onClick={() => onOpen(client.id)} className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-muted">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-semibold text-foreground">{client.name}</span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {installations.length === 1 ? "1 instalación" : `${installations.length} instalaciones`}
                    {client.phone ? ` · ${client.phone}` : ""}
                  </span>
                </span>
                {failed ? (
                  <Badge variant="bad">Inspección negativa</Badge>
                ) : next ? (
                  <Badge variant={next < today ? "bad" : "neutral"} className="hidden sm:inline-flex">
                    Inspección {relativeLabel(next, today)}
                  </Badge>
                ) : null}
                <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 rounded-card border border-dashed border-border px-4 py-6 text-center text-[0.9375rem] text-muted-foreground">
          {data.clients.length ? "Ningún cliente coincide con la búsqueda." : "Aún no hay clientes."}
        </p>
      )}
    </div>
  );
}

function InstallationCard({
  installation,
  today,
  onEdit,
  onAddInspection,
  onDeleteInspection,
  onSchedule,
}: {
  installation: Installation;
  today: string;
  onEdit: () => void;
  onAddInspection: () => void;
  onDeleteInspection: (inspectionId: string) => void;
  onSchedule: () => void;
}) {
  const plan = periodicInspection(installation);
  const inspections = [...installation.inspections].reverse().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const resultVariant = { favorable: "ok", condicionada: "warn", negativa: "bad" } as const;

  return (
    <li className="rounded-card border border-border bg-card p-3.5 shadow-card">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base leading-snug font-semibold text-foreground">{installation.address}</p>
          <p className="text-sm text-muted-foreground">
            {INSTALLATION_KINDS[installation.kind].label}
            {installation.powerKw !== null ? ` · ${String(installation.powerKw).replace(".", ",")} kW` : ""}
            {installation.parkingSpaces !== null ? ` · ${installation.parkingSpaces} plazas` : ""}
            {installation.certificateDate ? ` · certificado ${longDate(installation.certificateDate)}` : ""}
          </p>
        </div>
        <Button variant="ghost" size="compact" className="size-11 shrink-0 px-0" onClick={onEdit} aria-label={`Editar ${installation.address}`}>
          <Pencil aria-hidden />
        </Button>
      </div>

      <div className="mt-2.5 rounded-control bg-muted px-3 py-2.5 text-[0.9375rem]">
        {plan.failedOn ? (
          <p className="font-semibold text-bad-text">
            Inspección negativa del {longDate(plan.failedOn)}, sin corregir. Cuando pase la nueva inspección, anótala aquí.
          </p>
        ) : null}
        {plan.nextDue ? (
          <p className={cn("font-semibold", plan.nextDue < today ? "text-bad-text" : "text-foreground")}>
            Próxima inspección: {longDate(plan.nextDue)} ({relativeLabel(plan.nextDue, today)})
          </p>
        ) : null}
        <p className="text-muted-foreground">{plan.reason}</p>
        {plan.nextDue && plan.baseLabel ? <p className="text-muted-foreground">Contado desde {plan.baseLabel}.</p> : null}
        {plan.fixDeadline ? (
          <p className="mt-1 font-medium text-warn-text">Corregir defectos antes del {longDate(plan.fixDeadline)} (ITC-BT-05, 5.2.2.b).</p>
        ) : null}
      </div>

      {inspections.length ? (
        <ul className="mt-2.5 grid gap-1">
          {inspections.map((inspection) => (
            <li key={inspection.id} className="flex items-center justify-between gap-2 text-[0.9375rem]">
              <span className="min-w-0">
                <Badge variant={resultVariant[inspection.result]} className="mr-2 capitalize">
                  {inspection.result}
                </Badge>
                {longDate(inspection.date)}
                {inspection.body ? ` · ${inspection.body}` : ""}
              </span>
              <Button
                variant="ghost"
                size="compact"
                className="size-11 shrink-0 px-0 text-muted-foreground"
                onClick={() => onDeleteInspection(inspection.id)}
                aria-label={`Quitar la inspección del ${longDate(inspection.date)}`}
              >
                <Trash2 aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      {installation.notes ? <p className="mt-2 text-[0.9375rem] whitespace-pre-line text-muted-foreground">{installation.notes}</p> : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" size="compact" className="min-h-11" onClick={onAddInspection}>
          <ClipboardCheck aria-hidden />
          Anotar inspección
        </Button>
        <Button variant="ghost" size="compact" className="min-h-11" onClick={onSchedule}>
          <CalendarPlus aria-hidden />
          Dar cita
        </Button>
        <a href={`/obras?id=${encodeURIComponent(installation.id)}`} className={cn(buttonVariants({ variant: "ghost", size: "compact" }), "min-h-11")}>
          <FolderOpen aria-hidden />
          Ver la obra
        </a>
      </div>
    </li>
  );
}

/** Ficha del cliente: contacto, instalaciones con su próxima inspección y citas. */
export function ClientDetail({
  client,
  data,
  today,
  onClose,
  onEdit,
  onNewInstallation,
  onEditInstallation,
  onAddInspection,
  onDeleteInspection,
  onSchedule,
  onOpenAppointment,
  onToggleDone,
}: {
  client: Client;
  data: AgendaData;
  today: string;
  onClose: () => void;
  onEdit: () => void;
  onNewInstallation: () => void;
  onEditInstallation: (installationId: string) => void;
  onAddInspection: (installationId: string) => void;
  onDeleteInspection: (installationId: string, inspectionId: string) => void;
  onSchedule: (installationId: string | null) => void;
  onOpenAppointment: (appointmentId: string) => void;
  onToggleDone: (appointmentId: string, done: boolean) => void;
}) {
  const installations = data.installations.filter((installation) => installation.clientId === client.id);
  const appointments = data.appointments.filter((appointment) => appointment.clientId === client.id).sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
  const pending = appointments.filter((appointment) => !appointment.done);
  const done = appointments.filter((appointment) => appointment.done).reverse();
  const contactClass = cn(buttonVariants({ variant: "outline", size: "compact" }), "min-h-11");
  const wa = client.phone ? whatsappLink(client.phone, `Hola, ${client.name.split(" ")[0]}.`) : null;

  return (
    <Sheet title={client.name} onClose={onClose}>
      <div className="flex flex-wrap gap-2">
        {client.phone ? (
          <a href={telLink(client.phone)} className={contactClass}>
            <Phone aria-hidden />
            {client.phone}
          </a>
        ) : null}
        {wa ? (
          <a href={wa} target="_blank" rel="noopener noreferrer" className={contactClass}>
            <MessageCircle aria-hidden />
            WhatsApp
          </a>
        ) : null}
        {client.email ? (
          <a href={mailLink(client.email, "", "")} className={contactClass}>
            <Mail aria-hidden />
            Email
          </a>
        ) : null}
        <Button variant="ghost" size="compact" className="min-h-11" onClick={onEdit}>
          <Pencil aria-hidden />
          Editar
        </Button>
      </div>
      {client.idNumber || clientAddressLine(client) ? (
        <p className="mt-3 text-[0.9375rem] leading-snug text-muted-foreground">
          {[client.idNumber ? `NIF ${client.idNumber}` : "", clientAddressLine(client)].filter(Boolean).join(" · ")}
        </p>
      ) : null}
      {client.notes ? <p className="mt-3 text-[0.9375rem] whitespace-pre-line text-muted-foreground">{client.notes}</p> : null}

      <section aria-labelledby="ficha-instalaciones" className="mt-6">
        <div className="flex items-center justify-between gap-2">
          <h3 id="ficha-instalaciones" className="text-xl leading-tight font-bold text-foreground">
            Instalaciones
          </h3>
          <Button variant="outline" size="compact" onClick={onNewInstallation}>
            <Plus aria-hidden />
            Añadir
          </Button>
        </div>
        {installations.length ? (
          <ul className="mt-3 grid gap-3">
            {installations.map((installation) => (
              <InstallationCard
                key={installation.id}
                installation={installation}
                today={today}
                onEdit={() => onEditInstallation(installation.id)}
                onAddInspection={() => onAddInspection(installation.id)}
                onDeleteInspection={(inspectionId) => onDeleteInspection(installation.id, inspectionId)}
                onSchedule={() => onSchedule(installation.id)}
              />
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-[0.9375rem] text-muted-foreground">Añade la instalación con su tipo, potencia y fecha del certificado, y la agenda te dirá cuándo le toca la inspección.</p>
        )}
      </section>

      <section aria-labelledby="ficha-citas" className="mt-6">
        <div className="flex items-center justify-between gap-2">
          <h3 id="ficha-citas" className="text-xl leading-tight font-bold text-foreground">
            Citas
          </h3>
          <Button variant="outline" size="compact" onClick={() => onSchedule(null)}>
            <CalendarPlus aria-hidden />
            Nueva
          </Button>
        </div>
        {pending.length ? (
          <ul className="mt-2 divide-y divide-border">
            {pending.map((appointment) => (
              <li key={appointment.id}>
                <button type="button" onClick={() => onOpenAppointment(appointment.id)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left">
                  <span className="min-w-0">
                    <span className="block font-medium text-foreground">{appointment.title}</span>
                    <span className="block text-sm text-muted-foreground">
                      {APPOINTMENT_KIND_LABELS[appointment.kind]} · {longDate(appointment.date)}
                      {appointment.time ? ` a las ${appointment.time}` : ""}
                    </span>
                  </span>
                  <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[0.9375rem] text-muted-foreground">Sin citas pendientes.</p>
        )}
        {done.length ? (
          <details className="mt-2">
            <summary className="cursor-pointer py-2 text-[0.9375rem] font-medium text-primary-text">Hechas ({done.length})</summary>
            <ul className="divide-y divide-border">
              {done.map((appointment) => (
                <DoneAppointmentRow key={appointment.id} title={appointment.title} date={appointment.date} onUndo={() => onToggleDone(appointment.id, false)} />
              ))}
            </ul>
          </details>
        ) : null}
      </section>
    </Sheet>
  );
}
