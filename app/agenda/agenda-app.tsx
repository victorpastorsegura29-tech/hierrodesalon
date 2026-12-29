"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, CalendarPlus, Download, ListTodo, Upload, Users } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { SelectField } from "@/components/calculadora/select-field";
import { ToastProvider, useToast } from "@/components/calculadora/toast";
import { CalendarView } from "@/components/agenda/calendario";
import { ClientDetail, ClientsView } from "@/components/agenda/clientes";
import { AppointmentForm, ClientForm, InspectionForm, InstallationForm, type AppointmentDraft } from "@/components/agenda/formularios";
import { AgendaStorageNote, EmailNoticesField } from "@/components/agenda/guardado";
import { AlertCard, type AlertActions } from "@/components/agenda/tarjeta-aviso";
import { useAgendaSync } from "@/components/agenda/use-agenda-sync";
import { Button } from "@/components/ui/button";
import * as actions from "@/lib/agenda/acciones";
import { buildAlerts, datesWithItems, type AlertItem } from "@/lib/agenda/avisos";
import { loadAgenda, parseAgenda, saveAgenda, serializeAgenda, STORAGE_KEY } from "@/lib/agenda/almacen";
import { persistQuietly } from "@/lib/dispositivo/persistir";
import { exampleAgenda } from "@/lib/agenda/ejemplo";
import { todayIso, yearMonth } from "@/lib/agenda/fechas";
import { buildIcs } from "@/lib/agenda/ics";
import { AGENDA_SYNC_EVENT, forgetAgendaBase } from "@/lib/agenda/nube";
import { emptyAgenda, type AgendaData } from "@/lib/agenda/tipos";
import { countUse } from "@/lib/medida/cliente";
import { browserStorage } from "@/lib/obras/agenda-obras";
import { cn } from "@/lib/utils";

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const contents = (data: AgendaData) => `${plural(data.clients.length, "cliente", "clientes")} y ${plural(data.appointments.length, "cita", "citas")}`;

type Tab = "proximo" | "calendario" | "clientes";

/** Ventana abierta encima de la agenda (formularios y ficha). */
type Overlay =
  | { kind: "client-detail"; clientId: string }
  | { kind: "client-form"; clientId: string | null }
  | { kind: "installation-form"; clientId: string; installationId: string | null }
  | { kind: "inspection-form"; installationId: string }
  | { kind: "appointment-form"; appointmentId: string | null; draft?: AppointmentDraft };

function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  countUse("descargar");
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Estado de la agenda guardado en el navegador. `onChange` se llama con cada
 * cambio hecho aquí (para mandarlo a la cuenta).
 */
function useAgendaStore(onChange: () => void) {
  const [data, setData] = useState<AgendaData>(emptyAgenda);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  // "Hoy" se lee en el navegador, no al generar la página en el servidor.
  const [today, setToday] = useState("2000-01-01");
  // Lo último guardado, sin esperar a que se pinte: cada cambio parte siempre de aquí
  const latest = useRef<AgendaData | null>(null);
  const notify = useRef(onChange);
  useEffect(() => {
    notify.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const read = () => {
      const result = loadAgenda(browserStorage());
      // Si no se ha podido leer, lo que se apunte ahora se sumará a lo de la cuenta en vez de borrarlo
      if (result.error) forgetAgendaBase();
      latest.current = result.data;
      setData(result.data);
      setLoadError(result.error);
    };
    // Se lee después de montar para que el HTML del servidor coincida.
    read();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToday(todayIso());
    setReady(true);
    // Ha llegado algo de la cuenta, o se ha cambiado en otra pestaña: se vuelve a leer
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) read();
    };
    window.addEventListener(AGENDA_SYNC_EVENT, read);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(AGENDA_SYNC_EVENT, read);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  /** Devuelve `false` si el cambio no se ha podido guardar en el dispositivo. */
  const update = useCallback((change: (current: AgendaData) => AgendaData): boolean => {
    const next = change(latest.current ?? emptyAgenda());
    latest.current = next;
    setData(next);
    // Se guarda en el momento, antes de pintar: la sincronización lee siempre lo último
    const saved = saveAgenda(browserStorage(), next);
    setSaveFailed(!saved);
    // Con trabajo guardado, se pide al navegador que no lo borre por su cuenta
    if (saved) persistQuietly();
    notify.current();
    return saved;
  }, []);

  return { data, ready, today, loadError, saveFailed, update };
}

function AgendaInner() {
  const sync = useAgendaSync();
  const { data, ready, today, loadError, saveFailed, update } = useAgendaStore(sync.changed);
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("proximo");
  const [overlays, setOverlays] = useState<Overlay[]>([]);
  const [chosenMonth, setMonth] = useState<{ year: number; month: number } | null>(null);
  const [chosenDay, setSelectedDay] = useState<string | null>(null);
  const month = chosenMonth ?? yearMonth(today);
  const selectedDay = chosenDay ?? today;
  const [showLater, setShowLater] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  /** Copia elegida que espera a que se confirme cambiar lo que hay por ella. */
  const [pendingBackup, setPendingBackup] = useState<AgendaData | null>(null);

  const alerts = useMemo(() => buildAlerts(data, today), [data, today]);
  const exampleAllowed = sync.state === "guest" || (sync.planKnown && !sync.included);
  const byDate = useMemo(() => datesWithItems(alerts), [alerts]);
  const groups = useMemo(
    () => ({
      vencido: alerts.filter((alert) => alert.urgency === "vencido"),
      pronto: alerts.filter((alert) => alert.urgency === "pronto"),
      despues: alerts.filter((alert) => alert.urgency === "despues" && alert.date !== null),
      faltan: alerts.filter((alert) => alert.date === null),
    }),
    [alerts],
  );

  const open = (overlay: Overlay) => setOverlays((stack) => [...stack, overlay]);
  const close = useCallback(() => setOverlays((stack) => stack.slice(0, -1)), []);

  // Desde la ficha de una obra («?instalacion=»): se abre su cliente y, con «&cita=nueva», una cita para ella
  const askedByUrl = useRef(false);
  useEffect(() => {
    if (!ready || askedByUrl.current) return;
    askedByUrl.current = true;
    const url = new URL(window.location.href);
    const installationId = url.searchParams.get("instalacion");
    if (!installationId) return;
    const wantsAppointment = url.searchParams.get("cita") === "nueva";
    url.searchParams.delete("instalacion");
    url.searchParams.delete("cita");
    window.history.replaceState(window.history.state, "", url);
    const installation = data.installations.find((item) => item.id === installationId);
    if (!installation) return;
    const stack: Overlay[] = [{ kind: "client-detail", clientId: installation.clientId }];
    if (wantsAppointment) stack.push({ kind: "appointment-form", appointmentId: null, draft: { clientId: installation.clientId, installationId, kind: "obra" } });
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTab("clientes");
    setOverlays(stack);
  }, [ready, data.installations]);
  const top = overlays.at(-1) ?? null;

  // Al cerrar la última ventana, si el botón que la abrió ya no está («Añadir el primer cliente»), el foco va a la vista de la agenda
  const hadOverlay = useRef(false);
  useEffect(() => {
    if (hadOverlay.current && !top && document.activeElement === document.body) document.getElementById(`pestana-${tab}`)?.focus();
    hadOverlay.current = top !== null;
  }, [top, tab]);

  const installationById = (id: string) => data.installations.find((installation) => installation.id === id) ?? null;

  /** Cambia la agenda y dice si ha quedado guardada. */
  const save = (change: (current: AgendaData) => AgendaData, message: string) => {
    if (update(change)) toast.show(message);
    else toast.show("No se ha podido guardar en este dispositivo.", "info");
  };

  const alertActions: AlertActions = {
    openClient: (clientId) => open({ kind: "client-detail", clientId }),
    openAppointment: (appointmentId) => open({ kind: "appointment-form", appointmentId }),
    toggleDone: (appointmentId, done) => {
      save((current) => actions.setAppointmentDone(current, appointmentId, done), done ? "Cita marcada como hecha" : "Cita pendiente otra vez");
    },
    scheduleFor: (alert: AlertItem) => {
      if (alert.type !== "inspeccion" && alert.type !== "subsanar" && alert.type !== "negativa") return;
      open({
        kind: "appointment-form",
        appointmentId: null,
        draft: {
          kind: "revision",
          title: alert.type === "inspeccion" ? "Revisión antes de la inspección OCA" : "Corregir defectos de la inspección",
          clientId: alert.installation.clientId,
          installationId: alert.installation.id,
          date: alert.date && alert.date > today ? undefined : today,
        },
      });
    },
    addInspection: (installationId) => open({ kind: "inspection-form", installationId }),
    editInstallation: (installationId) => {
      const installation = installationById(installationId);
      if (installation) open({ kind: "installation-form", clientId: installation.clientId, installationId });
    },
  };

  const importBackup = async (file: File) => {
    const result = parseAgenda(await file.text());
    if (!result.ok) return toast.show(result.error, "info");
    // Con algo apuntado aquí se pregunta antes: la copia lo sustituye
    if (data.clients.length + data.appointments.length > 0) setPendingBackup(result.data);
    else loadBackup(result.data);
  };
  const loadBackup = (backup: AgendaData) => {
    setPendingBackup(null);
    save(() => backup, `Copia cargada: ${plural(backup.clients.length, "cliente", "clientes")}`);
  };

  const counts = { proximo: groups.vencido.length + groups.pronto.length, calendario: 0, clientes: data.clients.length };
  const tabs: { id: Tab; label: string; icon: typeof ListTodo }[] = [
    { id: "proximo", label: "Próximo", icon: ListTodo },
    { id: "calendario", label: "Calendario", icon: CalendarDays },
    { id: "clientes", label: "Clientes", icon: Users },
  ];
  const isEmpty = ready && data.clients.length === 0 && data.appointments.length === 0;

  const renderList = (items: AlertItem[]) => (
    <ul className="mt-3 grid gap-3">
      {items.map((alert) => (
        <AlertCard key={alert.id} alert={alert} today={today} actions={alertActions} />
      ))}
    </ul>
  );

  return (
    <div className="mt-8">
      {loadError ? (
        <Notice tone="warn" className="mb-4">
          {loadError}
        </Notice>
      ) : null}
      {saveFailed ? (
        <Notice tone="warn" className="mb-4" title="No se ha podido guardar">
          Este navegador no deja guardar datos. Descarga una copia antes de cerrar la página.
        </Notice>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" aria-label="Vistas de la agenda" className="grid grid-cols-3 rounded-control border-[1.5px] border-input bg-card p-[3px] sm:inline-grid">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`pestana-${id}`}
              aria-selected={tab === id}
              aria-controls={`panel-${id}`}
              onClick={() => setTab(id)}
              className={cn(
                "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-thumb border-2 px-2 text-[0.9375rem] font-medium sm:px-3 transition-colors",
                tab === id ? "border-primary bg-primary-soft font-bold text-foreground" : "border-transparent text-foreground hover:bg-muted",
              )}
            >
              <Icon aria-hidden className="size-[1.125rem]" />
              {label}
              {counts[id] ? <span className="text-sm font-medium text-muted-foreground tabular-nums">{counts[id]}</span> : null}
            </button>
          ))}
        </div>
        <Button onClick={() => open({ kind: "appointment-form", appointmentId: null, draft: tab === "calendario" ? { date: selectedDay } : undefined })}>
          <CalendarPlus aria-hidden />
          Nueva cita
        </Button>
      </div>

      <div className="mt-5 min-h-[18rem]" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`pestana-${tab}`}>
        {!ready ? (
          <div className="grid gap-3" aria-hidden>
            {[0, 1, 2].map((index) => (
              <div key={index} className="h-28 animate-pulse rounded-card bg-muted" />
            ))}
          </div>
        ) : isEmpty && tab !== "clientes" ? (
          <div className="rounded-card border border-dashed border-border bg-card px-5 py-8 text-center">
            <p className="text-lg font-semibold text-foreground">Tu agenda está vacía</p>
            <p className="mx-auto mt-1 max-w-md text-[0.9375rem] text-muted-foreground">
              Apunta tus clientes y sus instalaciones con la fecha del certificado. La agenda calcula cuándo les toca la inspección y te avisa con
              tiempo para ofrecerles la revisión.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button onClick={() => open({ kind: "client-form", clientId: null })}>Añadir el primer cliente</Button>
              {/* Con la agenda en la cuenta (Pro), el ejemplo se subiría a ella y
                  llegaría a todos los dispositivos, con avisos por correo de
                  clientes inventados: solo se ofrece si la agenda se queda aquí. */}
              {exampleAllowed ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    save(() => exampleAgenda(today), "Ejemplo cargado");
                  }}
                >
                  Ver un ejemplo
                </Button>
              ) : null}
            </div>
          </div>
        ) : tab === "proximo" ? (
          <div className="grid gap-7">
            {groups.vencido.length ? (
              <section aria-labelledby="g-vencido">
                <h2 id="g-vencido" className="panel-title">
                  {groups.vencido.some((alert) => alert.type === "negativa") ? "Vencido y pendiente" : "Vencido"} ({groups.vencido.length})
                </h2>
                {renderList(groups.vencido)}
              </section>
            ) : null}
            <section aria-labelledby="g-pronto">
              <h2 id="g-pronto" className="panel-title">
                Próximamente
              </h2>
              <p className="text-sm text-muted-foreground">
                Citas de esta semana e inspecciones de los próximos {data.settings.noticeMonths} meses.
              </p>
              {groups.pronto.length ? (
                renderList(groups.pronto)
              ) : (
                <p className="mt-3 rounded-card border border-dashed border-border px-4 py-5 text-center text-[0.9375rem] text-muted-foreground">Nada urgente.</p>
              )}
            </section>
            {groups.despues.length ? (
              <section aria-labelledby="g-despues">
                <h2 id="g-despues" className="panel-title">
                  Más adelante ({groups.despues.length})
                </h2>
                {renderList(showLater ? groups.despues : groups.despues.slice(0, 5))}
                {groups.despues.length > 5 ? (
                  <Button variant="ghost" className="mt-2" onClick={() => setShowLater((value) => !value)}>
                    {showLater ? "Ver menos" : `Ver las ${groups.despues.length}`}
                  </Button>
                ) : null}
              </section>
            ) : null}
            {groups.faltan.length ? (
              <section aria-labelledby="g-faltan">
                <h2 id="g-faltan" className="panel-title">
                  Fichas incompletas ({groups.faltan.length})
                </h2>
                {renderList(groups.faltan)}
              </section>
            ) : null}
          </div>
        ) : tab === "calendario" ? (
          <CalendarView
            today={today}
            month={month}
            onMonthChange={setMonth}
            selected={selectedDay}
            onSelect={setSelectedDay}
            byDate={byDate}
            actions={alertActions}
            onNewAppointment={(date) => open({ kind: "appointment-form", appointmentId: null, draft: { date } })}
          />
        ) : (
          <ClientsView data={data} today={today} onOpen={(clientId) => open({ kind: "client-detail", clientId })} onNew={() => open({ kind: "client-form", clientId: null })} />
        )}
      </div>

      {ready ? (
        <section aria-labelledby="ajustes-agenda" className="mt-12 rounded-card border border-border bg-card p-4 shadow-card sm:p-5">
          <h2 id="ajustes-agenda" className="panel-title">
            Ajustes y copia de seguridad
          </h2>
          <AgendaStorageNote sync={sync} />
          <div className="mt-4 grid items-start gap-4 sm:grid-cols-2">
            <SelectField
              label="Avisar de las inspecciones con"
              value={String(data.settings.noticeMonths)}
              onChange={(value) => update((current) => ({ ...current, settings: { ...current.settings, noticeMonths: Number(value) } }))}
              options={["1", "2", "3", "6", "12"].map((value) => ({ value, label: value === "1" ? "1 mes de antelación" : `${value} meses de antelación` }))}
            />
            <EmailNoticesField
              sync={sync}
              checked={data.settings.emailNotices}
              noticeMonths={data.settings.noticeMonths}
              onChange={(checked) => {
                save((current) => ({ ...current, settings: { ...current.settings, emailNotices: checked } }), checked ? "Avisos por correo activados" : "Avisos por correo desactivados");
              }}
            />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              variant="outline"
              onClick={() => {
                download(`agenda-instalacalc-${today}.ics`, buildIcs(alerts), "text/calendar;charset=utf-8");
                toast.show("Calendario descargado");
              }}
              disabled={!alerts.some((alert) => alert.date)}
            >
              <CalendarDays aria-hidden />
              Pasar al calendario del móvil
            </Button>
            <Button variant="outline" onClick={() => download(`agenda-instalacalc-copia-${today}.json`, serializeAgenda(data), "application/json")}>
              <Download aria-hidden />
              Descargar copia
            </Button>
            <Button variant="outline" onClick={() => fileInput.current?.click()}>
              <Upload aria-hidden />
              Cargar copia
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importBackup(file);
                event.target.value = "";
              }}
            />
          </div>
          {pendingBackup ? (
            <div role="alertdialog" aria-label="Cargar la copia de la agenda" className="mt-3 rounded-control border border-border bg-warn-soft p-3.5">
              <p className="text-[0.9375rem] leading-snug font-medium text-warn-text">
                Ahora tienes {contents(data)}. Si cargas la copia, se borran y se queda solo lo de la copia: {contents(pendingBackup)}.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="compact" autoFocus variant="outline" onClick={() => setPendingBackup(null)}>
                  Dejar lo que tengo
                </Button>
                <Button size="compact" variant="ghost" onClick={() => loadBackup(pendingBackup)}>
                  Cambiarlo por la copia
                </Button>
              </div>
            </div>
          ) : null}
          <p className="mt-2 text-sm text-muted-foreground">
            «Pasar al calendario» descarga un archivo .ics con las citas pendientes y las fechas de inspección; ábrelo en el móvil para añadirlas a
            Google Calendar o al calendario del iPhone. Cargar una copia sustituye lo que hay ahora
            {sync.included && ["synced", "syncing", "offline", "error"].includes(sync.state) ? " (también en tu cuenta y en tus otros dispositivos)" : ""}.
          </p>
        </section>
      ) : null}

      {top?.kind === "client-detail" ? (
        (() => {
          const client = data.clients.find((item) => item.id === top.clientId);
          if (!client) return null;
          return (
            <ClientDetail
              client={client}
              data={data}
              today={today}
              onClose={close}
              onEdit={() => open({ kind: "client-form", clientId: client.id })}
              onNewInstallation={() => open({ kind: "installation-form", clientId: client.id, installationId: null })}
              onEditInstallation={(installationId) => open({ kind: "installation-form", clientId: client.id, installationId })}
              onAddInspection={(installationId) => open({ kind: "inspection-form", installationId })}
              onDeleteInspection={(installationId, inspectionId) => update((current) => actions.deleteInspection(current, installationId, inspectionId))}
              onSchedule={(installationId) =>
                open({ kind: "appointment-form", appointmentId: null, draft: { clientId: client.id, installationId, kind: installationId ? "revision" : "visita" } })
              }
              onOpenAppointment={(appointmentId) => open({ kind: "appointment-form", appointmentId })}
              onToggleDone={alertActions.toggleDone}
            />
          );
        })()
      ) : null}

      {top?.kind === "client-form" ? (
        <ClientForm
          client={data.clients.find((client) => client.id === top.clientId) ?? null}
          onClose={close}
          onSave={(client) => {
            save((current) => actions.saveClient(current, client), "Cliente guardado");
            // Al crear un cliente se abre su ficha para añadir la instalación.
            setOverlays((stack) => (top.clientId ? stack.slice(0, -1) : [...stack.slice(0, -1), { kind: "client-detail", clientId: client.id }]));
          }}
          onDelete={
            top.clientId
              ? () => {
                  save((current) => actions.deleteClient(current, top.clientId!), "Cliente borrado");
                  setOverlays((stack) => stack.filter((overlay) => !("clientId" in overlay) || overlay.clientId !== top.clientId));
                }
              : undefined
          }
        />
      ) : null}

      {top?.kind === "installation-form" ? (
        <InstallationForm
          installation={top.installationId ? installationById(top.installationId) : null}
          clientId={top.clientId}
          onClose={close}
          onSave={(installation) => {
            save((current) => actions.saveInstallation(current, installation), "Instalación guardada");
            close();
          }}
          onDelete={
            top.installationId
              ? () => {
                  save((current) => actions.deleteInstallation(current, top.installationId!), "Instalación borrada");
                  close();
                }
              : undefined
          }
        />
      ) : null}

      {top?.kind === "inspection-form" ? (
        <InspectionForm
          onClose={close}
          onSave={(inspection) => {
            save((current) => actions.addInspection(current, top.installationId, inspection), "Inspección anotada");
            close();
          }}
        />
      ) : null}

      {top?.kind === "appointment-form" ? (
        <AppointmentForm
          appointment={top.appointmentId ? (data.appointments.find((appointment) => appointment.id === top.appointmentId) ?? null) : null}
          draft={top.draft}
          clients={data.clients}
          installations={data.installations}
          onClose={close}
          onSave={(appointment) => {
            save((current) => actions.saveAppointment(current, appointment), "Cita guardada");
            close();
          }}
          onDelete={
            top.appointmentId
              ? () => {
                  save((current) => actions.deleteAppointment(current, top.appointmentId!), "Cita borrada");
                  close();
                }
              : undefined
          }
        />
      ) : null}
    </div>
  );
}

export function AgendaApp() {
  return (
    <ToastProvider>
      <AgendaInner />
    </ToastProvider>
  );
}
