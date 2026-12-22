"use client";

// Memorias y la agenda: elegir el titular (y su instalación) de la agenda, y
// apuntar en la agenda la obra de la memoria. Después de descargar el boletín,
// apuntarla con la fecha del certificado hace que la agenda avise de la
// inspección periódica (ITC-BT-05).

import { useState } from "react";
import { BookUser, CalendarCheck, FolderOpen, Unlink } from "lucide-react";
import { useAccount } from "@/components/cuentas/use-account";
import { AgendaPicker } from "@/components/obras/agenda-picker";
import { forgetObraDossier, loadObraDossiers } from "@/components/obras/memorias-obra";
import { currentAgenda, pushAgendaToAccount, useAgenda, writeAgenda } from "@/components/obras/use-agenda";
import { Button } from "@/components/ui/button";
import { newId } from "@/lib/agenda/almacen";
import { todayIso } from "@/lib/agenda/fechas";
import { periodicInspection } from "@/lib/agenda/inspecciones";
import type { AgendaLink, Dossier } from "@/lib/documentos/tipos";
import { agendaWithDossier, dossierWithAgenda, linkedChoice, type AgendaChoice, type AgendaFromDossier } from "@/lib/obras/obra";
import type { UpdateDossier } from "./tipos";

interface ApuntarOptions {
  dossier: Dossier;
  /** Potencia instalada en W (la del certificado). */
  installedPowerW: number;
  inspectionRequired: boolean;
  /** Fecha del certificado, si ya se ha descargado el boletín. */
  certificateDate: string | null;
}

function plan(data: Parameters<typeof agendaWithDossier>[0], options: ApuntarOptions): AgendaFromDossier {
  return agendaWithDossier(data, options.dossier, {
    powerKw: options.installedPowerW > 0 ? options.installedPowerW / 1000 : null,
    certificateDate: options.certificateDate,
    inspectionRequired: options.inspectionRequired,
    today: todayIso(),
    newId,
  });
}

/** Cómo ha quedado la agenda, en una frase. */
function doneText(result: Extract<AgendaFromDossier, { ok: true }>): string {
  const client = { nuevo: "cliente nuevo", actualizado: "cliente puesto al día", igual: "el cliente ya estaba" }[result.client];
  const installation = {
    nueva: "instalación nueva",
    actualizada: "instalación puesta al día",
    igual: "la instalación ya estaba",
    "sin-direccion": "sin instalación (falta la dirección del emplazamiento)",
  }[result.installation];
  return `Apuntado en la agenda: ${client}, ${installation}.`;
}

/**
 * Apunta la obra en la agenda y une la memoria a ella. Devuelve el texto que
 * se enseña, o un error.
 */
function useApuntar(options: ApuntarOptions, onLinked: (link: AgendaLink) => void) {
  const agenda = useAgenda();
  const { account } = useAccount();
  const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string; installationId: string | null } | null>(null);
  /** La obra encontrada ya tiene otra memoria guardada: se pregunta antes de sustituirla. */
  const [ask, setAsk] = useState<SavedElsewhere | null>(null);
  const preview = agenda && agenda.error === null ? plan(agenda.data, options) : null;
  const pending = preview?.ok === true && (preview.client !== "igual" || (preview.installation !== "igual" && preview.installation !== "sin-direccion"));

  const apply = (confirmed = false) => {
    const now = currentAgenda();
    if (now.error) {
      setMessage({ tone: "bad", text: "La agenda guardada en este dispositivo está dañada: ábrela en Agenda para recuperarla antes de apuntar nada.", installationId: null });
      return;
    }
    const result = plan(now.data, options);
    if (!result.ok) {
      setMessage({ tone: "bad", text: "Pon antes el nombre del titular.", installationId: null });
      return;
    }
    const elsewhere = confirmed ? null : savedElsewhere(options.dossier, result.installationId, result.data);
    if (elsewhere) {
      setAsk(elsewhere);
      return;
    }
    setAsk(null);
    if (!writeAgenda(result.data)) {
      setMessage({ tone: "bad", text: "Este navegador no deja guardar (¿modo privado?), así que no se ha podido apuntar.", installationId: null });
      return;
    }
    const before = options.dossier.agenda?.installationId;
    if (before && before !== result.installationId) forgetObraDossier(before);
    onLinked({ clientId: result.clientId, installationId: result.installationId });
    let text = doneText(result);
    if (result.keptCertificateDate) text += ` La fecha del certificado que ya tenía (${result.keptCertificateDate.split("-").reverse().join("/")}) se deja como estaba.`;
    setMessage({ tone: "ok", text, installationId: result.installationId });
    void pushAgendaToAccount(account);
  };
  return { agenda, preview, pending, apply, message, ask, cancelAsk: () => setAsk(null) };
}

/** Otra memoria guardada con esa obra (no la que está abierta). */
interface SavedElsewhere {
  installationId: string;
  address: string;
  at: string;
}

function savedElsewhere(dossier: Dossier, installationId: string | null, data: Parameters<typeof agendaWithDossier>[0]): SavedElsewhere | null {
  if (!installationId || dossier.agenda?.installationId === installationId) return null;
  const saved = loadObraDossiers().find((entry) => entry.installationId === installationId);
  if (!saved) return null;
  const address = data.installations.find((item) => item.id === installationId)?.address ?? "";
  return { installationId, address, at: saved.at };
}

/** Pregunta antes de que esta memoria sustituya a la que ya tenía guardada la obra. */
function ReplaceQuestion({ ask, onReplace, onCancel }: { ask: SavedElsewhere; onReplace: () => void; onCancel: () => void }) {
  const day = new Date(ask.at);
  const when = Number.isNaN(day.getTime()) ? "" : ` (cambiada el ${new Intl.DateTimeFormat("es-ES", { dateStyle: "medium" }).format(day)})`;
  return (
    <div role="alert" className="mt-2 rounded-control bg-warn-soft p-3 text-sm leading-snug text-warn-text">
      <p>
        La obra {ask.address ? `«${ask.address}» ` : ""}ya tiene otra memoria guardada{when}. Si sigues, esta pasa a ser la suya y la otra se pierde.
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <a href={`/documentos?obra=${encodeURIComponent(ask.installationId)}`} className="inline-flex min-h-9 items-center rounded-control border border-current px-3 font-semibold">
          Abrir la que tenía
        </a>
        <Button variant="outline" size="compact" onClick={onReplace}>
          Usar esta
        </Button>
        <Button variant="ghost" size="compact" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

function Message({ message }: { message: { tone: "ok" | "bad"; text: string; installationId: string | null } }) {
  return (
    <p role="status" className={message.tone === "ok" ? "mt-2 rounded-control bg-ok-soft px-3 py-2 text-sm leading-snug text-ok-text" : "mt-2 rounded-control bg-bad-soft px-3 py-2 text-sm leading-snug text-bad-text"}>
      {message.text}{" "}
      {message.installationId ? (
        <a href={`/obras?id=${encodeURIComponent(message.installationId)}`} className="font-semibold underline underline-offset-2">
          Ver la obra
        </a>
      ) : null}
    </p>
  );
}

/** Arriba de «Titular»: de qué obra de la agenda es la memoria, elegir otra o apuntarla. */
export function AgendaHolderBar({ dossier, update, installedPowerW, inspectionRequired }: { dossier: Dossier; update: UpdateDossier; installedPowerW: number; inspectionRequired: boolean }) {
  const [picking, setPicking] = useState(false);
  const { agenda, preview, pending, apply, message, ask, cancelAsk } = useApuntar({ dossier, installedPowerW, inspectionRequired, certificateDate: null }, (link) =>
    update((draft) => void (draft.agenda = link)),
  );
  const [pickAsk, setPickAsk] = useState<{ choice: AgendaChoice; elsewhere: SavedElsewhere } | null>(null);
  if (!agenda) return null;
  const linked = linkedChoice(agenda.data, dossier.agenda);

  const pick = (choice: AgendaChoice, confirmed = false) => {
    const elsewhere = confirmed ? null : savedElsewhere(dossier, choice.installation?.id ?? null, agenda.data);
    setPicking(false);
    if (elsewhere) {
      setPickAsk({ choice, elsewhere });
      return;
    }
    setPickAsk(null);
    // La obra que tenía deja de tener esta memoria: ahora es de otra
    const before = dossier.agenda?.installationId;
    if (before && before !== choice.installation?.id) forgetObraDossier(before);
    update((draft) => {
      const next = dossierWithAgenda(draft, choice);
      draft.holder = next.holder;
      draft.site = next.site;
      draft.agenda = next.agenda;
    });
  };

  return (
    <div className="mb-3">
      {linked ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control border border-border bg-muted/50 px-3 py-2">
          <p className="min-w-0 flex-1 basis-56 text-sm leading-snug text-foreground">
            <BookUser aria-hidden className="mr-1.5 inline size-4 align-[-3px] text-muted-foreground" />
            De tu agenda: <strong>{linked.client.name}</strong>
            {linked.installation ? ` · ${linked.installation.address}` : ""}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {linked.installation ? (
              <a href={`/obras?id=${encodeURIComponent(linked.installation.id)}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-control px-2.5 text-sm font-semibold text-primary-text hover:bg-muted">
                <FolderOpen aria-hidden className="size-4" />
                Ver la obra
              </a>
            ) : null}
            <Button variant="ghost" size="compact" onClick={() => setPicking((open) => !open)}>
              Cambiar
            </Button>
            <Button
              variant="ghost"
              size="compact"
              onClick={() => {
                // La obra deja de tener esta memoria guardada: no era la suya
                if (dossier.agenda?.installationId) forgetObraDossier(dossier.agenda.installationId);
                update((draft) => void (draft.agenda = null));
              }}
              aria-label="Separar esta memoria de la agenda"
            >
              <Unlink aria-hidden />
              Separar
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="compact" onClick={() => setPicking((open) => !open)} aria-expanded={picking}>
            <BookUser aria-hidden />
            Elegir de la agenda
          </Button>
          {dossier.holder.name.trim() !== "" ? (
            <Button variant="outline" size="compact" onClick={() => apply()}>
              <CalendarCheck aria-hidden />
              Apuntar en la agenda
            </Button>
          ) : null}
        </div>
      )}
      {linked && pending && preview?.ok ? (
        <p className="mt-2 text-sm leading-snug text-muted-foreground">
          Lo que has cambiado aquí no está en la agenda.{" "}
          <button type="button" onClick={() => apply()} className="font-semibold text-primary-text underline underline-offset-2">
            Pasarlo a la agenda
          </button>
        </p>
      ) : null}
      {picking ? <AgendaPicker className="mt-2" data={agenda.data} onPick={(choice) => pick(choice)} onClose={() => setPicking(false)} /> : null}
      {pickAsk ? <ReplaceQuestion ask={pickAsk.elsewhere} onReplace={() => pick(pickAsk.choice, true)} onCancel={() => setPickAsk(null)} /> : null}
      {ask ? <ReplaceQuestion ask={ask} onReplace={() => apply(true)} onCancel={cancelAsk} /> : null}
      {message ? <Message message={message} /> : null}
    </div>
  );
}

/**
 * Después de descargar la memoria o el boletín: apuntar la obra en la agenda
 * con la fecha del certificado, para que avise de la inspección periódica.
 */
export function AgendaAfterDownload({
  dossier,
  installedPowerW,
  inspectionRequired,
  onLinked,
}: {
  dossier: Dossier;
  installedPowerW: number;
  inspectionRequired: boolean;
  onLinked: (link: AgendaLink) => void;
}) {
  const certificateDate = /^\d{4}-\d{2}-\d{2}$/.test(dossier.signature.date) ? dossier.signature.date : todayIso();
  const { agenda, preview, pending, apply, message, ask, cancelAsk } = useApuntar({ dossier, installedPowerW, inspectionRequired, certificateDate }, onLinked);
  if (!agenda || dossier.holder.name.trim() === "") return message ? <Message message={message} /> : null;
  if (message) return <Message message={message} />;
  if (!preview?.ok) return null;
  const installation = preview.installationId ? preview.data.installations.find((item) => item.id === preview.installationId) : undefined;
  if (!pending) {
    return installation ? (
      <p className="text-sm leading-snug text-muted-foreground">
        Esta obra ya está en tu agenda.{" "}
        <a href={`/obras?id=${encodeURIComponent(installation.id)}`} className="font-semibold text-primary-text underline underline-offset-2">
          Ver la obra
        </a>
      </p>
    ) : null;
  }
  const every = installation ? periodicInspection(installation).everyYears : null;
  return (
    <div className="rounded-control border border-border bg-card p-3">
      <p className="text-sm leading-snug text-foreground">
        <strong>¿La apuntas en la agenda?</strong>{" "}
        {every
          ? `Con la fecha del boletín, la agenda te avisará antes de la inspección periódica (cada ${every} años, ITC-BT-05).`
          : "Tendrás a mano el cliente, la dirección y la fecha del boletín para la próxima vez."}
      </p>
      <Button variant="outline" size="compact" className="mt-2" onClick={() => apply()}>
        <CalendarCheck aria-hidden />
        Apuntar en la agenda
      </Button>
      {ask ? <ReplaceQuestion ask={ask} onReplace={() => apply(true)} onCancel={cancelAsk} /> : null}
    </div>
  );
}
