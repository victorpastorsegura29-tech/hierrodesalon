"use client";

import { CalendarPlus, Check, ClipboardCheck, MessageCircle, Phone, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import type { AlertItem } from "@/lib/agenda/avisos";
import { dayLabel, longDate, relativeLabel } from "@/lib/agenda/fechas";
import { inspectionOfferText, telLink, whatsappLink } from "@/lib/agenda/mensajes";
import { APPOINTMENT_KIND_LABELS } from "@/lib/agenda/tipos";
import { INSTALLATION_KINDS } from "@/lib/normativa/itc-bt-05";
import { cn } from "@/lib/utils";

export interface AlertActions {
  openClient: (clientId: string) => void;
  openAppointment: (appointmentId: string) => void;
  toggleDone: (appointmentId: string, done: boolean) => void;
  scheduleFor: (alert: AlertItem) => void;
  addInspection: (installationId: string) => void;
  editInstallation: (installationId: string) => void;
}

const MISSING_TEXT = {
  potencia: "Falta la potencia para saber si necesita inspección.",
  plazas: "Faltan las plazas del garaje para saber si necesita inspección.",
  fecha: "Falta la fecha del certificado para calcular la próxima inspección.",
} as const;

const urgencyStyles = {
  vencido: "border-l-bad",
  pronto: "border-l-warn",
  despues: "border-l-border",
} as const;

/** Una línea de la agenda: cita, inspección que vence, plazo o dato que falta. */
export function AlertCard({ alert, today, actions }: { alert: AlertItem; today: string; actions: AlertActions }) {
  const client = alert.client;
  const linkClass = cn(buttonVariants({ variant: "outline", size: "compact" }), "min-h-11");

  let badge: React.ReactNode = null;
  let title: string;
  let detail: string | null = null;
  let buttons: React.ReactNode = null;

  if (alert.type === "cita") {
    const { appointment } = alert;
    badge = <Badge variant="primary">{APPOINTMENT_KIND_LABELS[appointment.kind]}</Badge>;
    title = appointment.title;
    detail = [appointment.time || "Todo el día", alert.installation?.address].filter(Boolean).join(" · ");
    buttons = (
      <>
        <Button size="compact" variant="outline" className="min-h-11" onClick={() => actions.toggleDone(appointment.id, true)}>
          <Check aria-hidden />
          Hecha
        </Button>
        <Button size="compact" variant="ghost" className="min-h-11" onClick={() => actions.openAppointment(appointment.id)}>
          Abrir
        </Button>
      </>
    );
  } else if (alert.type === "inspeccion") {
    const overdue = alert.urgency === "vencido";
    badge = <Badge variant={overdue ? "bad" : alert.urgency === "pronto" ? "warn" : "neutral"}>Inspección OCA</Badge>;
    title = overdue ? "Inspección periódica vencida" : "Vence la inspección periódica";
    detail = `${alert.installation.address} · ${INSTALLATION_KINDS[alert.installation.kind].label}, cada ${alert.everyYears} años`;
    const wa = client?.phone ? whatsappLink(client.phone, inspectionOfferText(client, alert.installation, alert.date, overdue)) : null;
    buttons = (
      <>
        {wa ? (
          <a href={wa} target="_blank" rel="noopener noreferrer" className={linkClass}>
            <MessageCircle aria-hidden />
            Ofrecer por WhatsApp
          </a>
        ) : null}
        <Button size="compact" variant="outline" className="min-h-11" onClick={() => actions.scheduleFor(alert)}>
          <CalendarPlus aria-hidden />
          Dar cita
        </Button>
        <Button size="compact" variant="ghost" className="min-h-11" onClick={() => actions.addInspection(alert.installation.id)}>
          <ClipboardCheck aria-hidden />
          Ya se hizo
        </Button>
      </>
    );
  } else if (alert.type === "subsanar") {
    badge = <Badge variant={alert.urgency === "vencido" ? "bad" : "warn"}>Defectos</Badge>;
    title = "Fin del plazo para corregir defectos";
    detail = `${alert.installation.address} · inspección condicionada, 6 meses como máximo`;
    buttons = (
      <>
        <Button size="compact" variant="outline" className="min-h-11" onClick={() => actions.scheduleFor(alert)}>
          <CalendarPlus aria-hidden />
          Dar cita
        </Button>
        <Button size="compact" variant="ghost" className="min-h-11" onClick={() => actions.addInspection(alert.installation.id)}>
          <ClipboardCheck aria-hidden />
          Anotar nueva inspección
        </Button>
      </>
    );
  } else {
    badge = <Badge variant="warn">Falta un dato</Badge>;
    title = alert.installation.address;
    detail = MISSING_TEXT[alert.missing];
    buttons = (
      <Button size="compact" variant="outline" className="min-h-11" onClick={() => actions.editInstallation(alert.installation.id)}>
        Completar
      </Button>
    );
  }

  return (
    <li className={cn("rounded-card border border-l-4 border-border bg-card p-3.5 shadow-card sm:p-4", urgencyStyles[alert.urgency])}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {badge}
        {alert.date ? (
          <span className="text-sm font-medium text-muted-foreground">
            <time dateTime={alert.date} title={longDate(alert.date)}>
              {dayLabel(alert.date)}
            </time>{" "}
            · {relativeLabel(alert.date, today)}
            {alert.date.slice(0, 4) !== today.slice(0, 4) ? ` · ${alert.date.slice(0, 4)}` : ""}
          </span>
        ) : null}
      </div>
      <p className="mt-1.5 text-base leading-snug font-semibold text-foreground">{title}</p>
      {client ? (
        <button
          type="button"
          onClick={() => actions.openClient(client.id)}
          className="mt-0.5 text-left text-[0.9375rem] font-medium text-primary-text underline-offset-2 hover:underline"
        >
          {client.name}
        </button>
      ) : null}
      {detail ? <p className="mt-0.5 text-[0.9375rem] leading-snug text-muted-foreground">{detail}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {buttons}
        {client?.phone ? (
          <a href={telLink(client.phone)} className={cn(buttonVariants({ variant: "ghost", size: "compact" }), "min-h-11")} aria-label={`Llamar a ${client.name}`}>
            <Phone aria-hidden />
            Llamar
          </a>
        ) : null}
      </div>
    </li>
  );
}

/** Cita ya hecha (en la ficha del cliente). */
export function DoneAppointmentRow({ title, date, onUndo }: { title: string; date: string; onUndo: () => void }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2 text-[0.9375rem]">
      <span className="min-w-0 text-muted-foreground">
        <span className="line-through">{title}</span> · {longDate(date)}
      </span>
      <Button size="compact" variant="ghost" className="min-h-11 shrink-0" onClick={onUndo} aria-label={`Marcar «${title}» como pendiente`}>
        <RotateCcw aria-hidden />
      </Button>
    </li>
  );
}
