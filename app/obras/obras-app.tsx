"use client";

// Obras: cada instalación de la agenda con lo que cuelga de ella
// (presupuestos, memoria y boletín, actas, partes, citas e inspección) y lo
// que falta para cerrarla. Todo sale de este dispositivo, así que sirve sin
// cuenta; con cuenta, las listas se ponen al día con ella al entrar.

import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, useSyncExternalStore } from "react";
import { ArrowLeft, CalendarClock, CheckCircle2, ClipboardCheck, FileText, MessageCircle, Pencil, Phone, Plus, Receipt, Search, ShieldCheck, Wrench } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { useAccount } from "@/components/cuentas/use-account";
import { useDeviceList } from "@/components/nube/use-device-list";
import { useListSync } from "@/components/nube/use-list-sync";
import { ObraZip, type PaidChecks } from "@/components/obras/entrega-zip";
import { loadObraDossiers } from "@/components/obras/memorias-obra";
import { pushAgendaToAccount, useAgenda, writeAgenda } from "@/components/obras/use-agenda";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { reportsAdapter } from "@/lib/acta/nube";
import { newId } from "@/lib/agenda/almacen";
import { longDate, todayIso } from "@/lib/agenda/fechas";
import { telLink, whatsappLink } from "@/lib/agenda/mensajes";
import { APPOINTMENT_KIND_LABELS, type AgendaData, type Client, type Installation } from "@/lib/agenda/tipos";
import { DOSSIER_DRAFT_KEY, parseDossier } from "@/lib/documentos/expediente";
import { formatNumber } from "@/lib/formato";
import { INSTALLATION_KINDS, type InstallationKind } from "@/lib/normativa/itc-bt-05";
import { buildFicha, memoriaMissing, obraTodo, type MemoriaState, type ObraFicha } from "@/lib/obras/ficha";
import { normalizeText } from "@/lib/obras/obra";
import { workOrdersAdapter } from "@/lib/partes/nube";
import { statusNote } from "@/lib/presupuesto/aceptacion";
import { budgetTitle } from "@/lib/presupuesto/guardados";
import { savedBudgetsAdapter } from "@/lib/presupuesto/nube";
import { cn } from "@/lib/utils";

const noSubscription = () => () => {};
const shortDay = (iso: string) => iso.split("-").reverse().join("/");
const chip = "inline-flex min-h-9 max-w-full items-center rounded-full border border-border px-3 text-sm font-medium text-foreground hover:bg-muted";
const linkButton = cn(buttonVariants({ variant: "outline", size: "compact" }));

export function ObrasApp() {
  const inBrowser = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  if (!inBrowser) return <Skeleton className="h-96 rounded-card" />;
  return <Obras />;
}

/** Memoria de cada obra: la guardada con ella, y si es la que está abierta ahora en Memorias. */
function useMemorias(): Map<string, MemoriaState> {
  const [memorias] = useState(() => {
    let openId: string | null = null;
    try {
      openId = parseDossier(window.localStorage.getItem(DOSSIER_DRAFT_KEY) ?? "")?.agenda?.installationId ?? null;
    } catch {
      openId = null;
    }
    const map = new Map<string, MemoriaState>();
    for (const entry of loadObraDossiers()) {
      map.set(entry.installationId, { dossier: entry.dossier, open: entry.installationId === openId, missing: memoriaMissing(entry.dossier) });
    }
    return map;
  });
  return memorias;
}

function Obras() {
  const params = useSearchParams();
  const id = params.get("id");
  const agenda = useAgenda();
  // Con cuenta, lo que cuelga de las obras se trae de ella al entrar
  const { inPaidProject: paidBudget } = useListSync(savedBudgetsAdapter);
  const { inPaidProject: paidReport } = useListSync(reportsAdapter);
  const { inPaidProject: paidOrder } = useListSync(workOrdersAdapter);
  const budgets = useDeviceList(savedBudgetsAdapter);
  const reports = useDeviceList(reportsAdapter);
  const orders = useDeviceList(workOrdersAdapter);
  const memorias = useMemorias();
  const today = todayIso();

  if (!agenda) return <Skeleton className="h-96 rounded-card" />;
  if (agenda.error) {
    return (
      <Notice tone="warn" title="La agenda de este dispositivo está dañada">
        <p>
          Las obras salen de la agenda. Ábrela en{" "}
          <a href="/agenda" className="font-semibold underline underline-offset-2">
            Agenda
          </a>{" "}
          para recuperarla con una copia.
        </p>
      </Notice>
    );
  }

  const input = { agenda: agenda.data, budgets, reports, orders, today };
  if (id) {
    const ficha = buildFicha({ ...input, installationId: id, memoria: memorias.get(id) ?? null });
    if (!ficha) {
      return (
        <div>
          <BackLink />
          <Notice tone="warn" title="Esta obra ya no está en tu agenda" className="mt-4">
            Puede que se borrara aquí o en otro dispositivo. Sus presupuestos, actas y partes siguen en sus herramientas.
          </Notice>
        </div>
      );
    }
    return <FichaView ficha={ficha} today={today} noticeMonths={agenda.data.settings.noticeMonths} paid={{ budget: paidBudget, report: paidReport, order: paidOrder }} />;
  }
  const fichas = agenda.data.installations
    .map((installation) => buildFicha({ ...input, installationId: installation.id, memoria: memorias.get(installation.id) ?? null }))
    .filter((ficha): ficha is ObraFicha => ficha !== null);
  return <ObraList fichas={fichas} agenda={agenda.data} today={today} />;
}

function BackLink() {
  return (
    <a href="/obras" className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-primary-text hover:underline">
      <ArrowLeft aria-hidden className="size-4" />
      Todas las obras
    </a>
  );
}

// ---------------------------------------------------------------------------
// Lista
// ---------------------------------------------------------------------------

/** «Presupuesto aceptado», «1 presupuesto»... en la tarjeta de la obra. */
function budgetsText(budgets: ObraFicha["budgets"]): string {
  if (budgets.length === 0) return "Sin presupuesto";
  if (budgets.some((budget) => budget.status === "aceptado")) return "Presupuesto aceptado";
  if (budgets.length > 1) return `${budgets.length} presupuestos`;
  const note = statusNote(budgets[0]);
  return note ? `Presupuesto ${note}` : "1 presupuesto";
}

/** Fecha del último movimiento de la obra, para poner arriba las que se están moviendo. */
function lastActivity(ficha: ObraFicha): string {
  const dates = [
    ficha.installation.createdAt,
    ...ficha.budgets.map((item) => item.updatedAt.slice(0, 10)),
    ...ficha.reports.map((item) => item.report.date),
    ...ficha.orders.map((item) => item.date),
    ...ficha.appointments.pending.map((item) => item.date),
  ];
  return dates.filter((date) => date && date <= todayIso()).sort().at(-1) ?? "";
}

function ObraList({ fichas, agenda, today }: { fichas: ObraFicha[]; agenda: AgendaData; today: string }) {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const words = normalizeText(query).split(" ").filter(Boolean);
  const sorted = useMemo(() => [...fichas].sort((a, b) => (lastActivity(a) < lastActivity(b) ? 1 : -1)), [fichas]);
  const shown = words.length === 0 ? sorted : sorted.filter((ficha) => words.every((word) => normalizeText(`${ficha.client.name} ${ficha.installation.address} ${ficha.client.idNumber}`).includes(word)));

  return (
    <div>
      <header className="max-w-3xl">
        <p className="label-instrument text-primary-text">Obras</p>
        <h1 className="mt-2 text-[2rem] leading-tight font-extrabold tracking-tight text-balance text-foreground sm:text-4xl">Cada obra, con todo lo suyo</h1>
        <p className="mt-3 text-lg leading-relaxed text-pretty text-muted-foreground">
          El presupuesto, la memoria y el boletín, las actas, los partes y las citas de cada obra, y lo que falta para cerrarla. Se guarda en este dispositivo; no hace falta cuenta.
        </p>
      </header>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        {fichas.length > 0 ? (
          <label className="relative flex-1">
            <span className="sr-only">Buscar obra</span>
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Cliente, dirección o NIF"
              className="h-12 w-full rounded-control border-[1.5px] border-input bg-card pr-3.5 pl-11 text-base text-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
            />
          </label>
        ) : null}
        <Button onClick={() => setCreating((open) => !open)} aria-expanded={creating}>
          <Plus aria-hidden />
          Nueva obra
        </Button>
      </div>

      {creating ? <NewObraForm agenda={agenda} onCancel={() => setCreating(false)} /> : null}

      {fichas.length === 0 ? (
        <div className="mt-6 rounded-card border border-dashed border-border bg-card p-6">
          <p className="text-[0.9375rem] font-semibold text-foreground">Aún no tienes obras</p>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            Una obra es una instalación de un cliente de tu agenda. Créala con «Nueva obra», o apúntala desde Memorias con «Apuntar en la agenda» cuando rellenes el titular.
          </p>
        </div>
      ) : shown.length === 0 ? (
        <p className="mt-6 text-[0.9375rem] text-muted-foreground">Ninguna obra coincide con «{query.trim()}».</p>
      ) : (
        <ul className="mt-6 grid gap-3">
          {shown.map((ficha) => {
            const todo = obraTodo(ficha, today, agenda.settings.noticeMonths);
            return (
              <li key={ficha.installation.id}>
                <a href={`/obras?id=${encodeURIComponent(ficha.installation.id)}`} className="block rounded-card border border-border bg-card p-4 hover:border-foreground/40 sm:p-5">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="min-w-0 text-[1.0625rem] leading-snug font-bold break-words text-foreground">{ficha.installation.address}</span>
                    <span className={cn("text-sm font-semibold", todo.length === 0 ? "text-ok-text" : "text-warn-text")}>
                      {todo.length === 0 ? "Todo al día" : todo.length === 1 ? "Falta 1 cosa" : `Faltan ${todo.length} cosas`}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-sm break-words text-muted-foreground">
                    {ficha.client.name} · {INSTALLATION_KINDS[ficha.installation.kind].label}
                  </span>
                  <span className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>{budgetsText(ficha.budgets)}</span>
                    <span>{ficha.memoria ? (ficha.memoria.missing === 0 ? "Memoria completa" : "Memoria a medias") : "Sin memoria"}</span>
                    <span>{ficha.reports.length === 0 ? "Sin acta" : ficha.reports.length === 1 ? "1 acta" : `${ficha.reports.length} actas`}</span>
                    <span>{ficha.orders.length === 0 ? "Sin partes" : ficha.orders.length === 1 ? "1 parte" : `${ficha.orders.length} partes`}</span>
                    {ficha.appointments.next ? <span className="font-semibold text-foreground">Cita el {shortDay(ficha.appointments.next.date)}</span> : null}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const KIND_OPTIONS = (Object.keys(INSTALLATION_KINDS) as InstallationKind[]).map((kind) => ({ value: kind, label: INSTALLATION_KINDS[kind].label }));
const inputClass =
  "h-12 w-full rounded-control border-[1.5px] border-input bg-card px-3.5 text-base text-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none";

/** Obra nueva: un cliente (de la agenda o nuevo) y la dirección de la instalación. */
function NewObraForm({ agenda, onCancel }: { agenda: AgendaData; onCancel: () => void }) {
  const router = useRouter();
  const { account } = useAccount();
  const clients = useMemo(() => [...agenda.clients].sort((a, b) => a.name.localeCompare(b.name, "es")), [agenda.clients]);
  const [clientId, setClientId] = useState<string>("nuevo");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [kind, setKind] = useState<InstallationKind>("vivienda");
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    setError(null);
    if (clientId === "nuevo" && !name.trim()) return setError("Pon el nombre del cliente.");
    if (!address.trim()) return setError("Pon la dirección de la obra.");
    const today = todayIso();
    let data = agenda;
    let client: Client | undefined = agenda.clients.find((item) => item.id === clientId);
    if (!client) {
      client = { id: newId("c"), name: name.trim().slice(0, 200), phone: phone.trim(), email: "", idNumber: "", address: "", postalCode: "", town: "", province: "", notes: "", createdAt: today };
      data = { ...data, clients: [...data.clients, client] };
    }
    const installation: Installation = {
      id: newId("i"),
      clientId: client.id,
      address: address.trim().slice(0, 300),
      kind,
      powerKw: null,
      parkingSpaces: null,
      initialOverride: "auto",
      certificateDate: null,
      inspections: [],
      notes: "",
      createdAt: today,
    };
    data = { ...data, installations: [...data.installations, installation] };
    if (!writeAgenda(data)) return setError("Este navegador no deja guardar (¿modo privado?).");
    void pushAgendaToAccount(account);
    router.push(`/obras?id=${encodeURIComponent(installation.id)}`);
  };

  return (
    <Card className="mt-4 p-4 sm:p-5">
      <h2 className="text-base font-bold text-foreground">Nueva obra</h2>
      <form
        className="mt-3 grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <label className="grid gap-1.5 sm:col-span-2">
          <span className="text-[0.9375rem] font-medium text-foreground">Cliente</span>
          <select value={clientId} onChange={(event) => setClientId(event.target.value)} className={inputClass}>
            <option value="nuevo">Cliente nuevo</option>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                {client.name}
              </option>
            ))}
          </select>
        </label>
        {clientId === "nuevo" ? (
          <>
            <label className="grid gap-1.5">
              <span className="text-[0.9375rem] font-medium text-foreground">Nombre o empresa</span>
              <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" className={inputClass} />
            </label>
            <label className="grid gap-1.5">
              <span className="text-[0.9375rem] font-medium text-foreground">Teléfono</span>
              <input type="tel" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="off" className={inputClass} />
            </label>
          </>
        ) : null}
        <label className="grid gap-1.5 sm:col-span-2">
          <span className="text-[0.9375rem] font-medium text-foreground">Dirección de la obra</span>
          <input value={address} onChange={(event) => setAddress(event.target.value)} placeholder="C/ Mayor 3, 46001 València" autoComplete="off" className={inputClass} />
        </label>
        <label className="grid gap-1.5 sm:col-span-2">
          <span className="text-[0.9375rem] font-medium text-foreground">Tipo de instalación</span>
          <select value={kind} onChange={(event) => setKind(event.target.value as InstallationKind)} className={inputClass}>
            {KIND_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        {error ? (
          <p role="alert" className="text-sm font-medium text-bad-text sm:col-span-2">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit">Crear la obra</Button>
          <Button variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
        </div>
        <p className="text-sm text-muted-foreground sm:col-span-2">Queda apuntada en tu agenda. La potencia, el NIF y la fecha del boletín se completan solos con la memoria.</p>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Ficha
// ---------------------------------------------------------------------------

function Section({ icon: Icon, title, action, children }: { icon: typeof FileText; title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold text-foreground">
          <Icon aria-hidden className="size-4.5 text-muted-foreground" />
          {title}
        </h2>
        {action}
      </div>
      <div className="mt-3">{children}</div>
    </Card>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-[0.9375rem] text-muted-foreground">{children}</p>;
}

function FichaView({ ficha, today, noticeMonths, paid }: { ficha: ObraFicha; today: string; noticeMonths: number; paid: PaidChecks }) {
  const { client, installation, memoria, inspection } = ficha;
  const id = encodeURIComponent(installation.id);
  const todo = obraTodo(ficha, today, noticeMonths);
  const wa = client.phone ? whatsappLink(client.phone, `Hola, ${client.name.split(" ")[0]}.`) : null;
  const contact = cn(buttonVariants({ variant: "outline", size: "compact" }), "min-h-11");

  return (
    <div>
      <BackLink />
      <header className="mt-3 max-w-3xl">
        <p className="label-instrument text-primary-text">Obra</p>
        <h1 className="mt-2 text-[1.75rem] leading-tight font-extrabold tracking-tight text-balance break-words text-foreground sm:text-4xl">{installation.address}</h1>
        <p className="mt-2 text-[1.0625rem] leading-relaxed text-muted-foreground">
          {client.name} · {INSTALLATION_KINDS[installation.kind].label}
          {installation.powerKw !== null ? ` · ${formatNumber(installation.powerKw, 2)} kW` : ""}
        </p>
      </header>
      <div className="mt-4 flex flex-wrap gap-2">
        {client.phone ? (
          <a href={telLink(client.phone)} className={contact}>
            <Phone aria-hidden />
            {client.phone}
          </a>
        ) : null}
        {wa ? (
          <a href={wa} target="_blank" rel="noopener noreferrer" className={contact}>
            <MessageCircle aria-hidden />
            WhatsApp
          </a>
        ) : null}
        <a href={`/agenda?instalacion=${id}`} className={cn(buttonVariants({ variant: "ghost", size: "compact" }), "min-h-11")}>
          <Pencil aria-hidden />
          Editar en la agenda
        </a>
      </div>
      <ObraZip ficha={ficha} paid={paid} className="mt-3" />

      <section aria-labelledby="lo-que-falta" className="mt-6">
        {todo.length === 0 ? (
          <p className="flex items-center gap-2 rounded-control bg-ok-soft px-4 py-3 text-[0.9375rem] font-semibold text-ok-text">
            <CheckCircle2 aria-hidden className="size-5" />
            Todo al día en esta obra.
          </p>
        ) : (
          <Card className="border-[1.5px] border-foreground p-4 sm:p-5">
            <h2 id="lo-que-falta" className="text-base font-bold text-foreground">
              {todo.length === 1 ? "Falta 1 cosa" : `Faltan ${todo.length} cosas`}
            </h2>
            <ul className="mt-2 divide-y divide-border">
              {todo.map((item) => (
                <li key={item.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
                  <span className="min-w-0 flex-1 basis-56 text-[0.9375rem] leading-snug text-foreground">{item.text}</span>
                  <a href={item.href} className={linkButton}>
                    {item.action}
                  </a>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Section
          icon={Receipt}
          title="Presupuestos"
          action={
            <a href={`/presupuesto?obra=${id}`} className={linkButton}>
              <Plus aria-hidden />
              Nuevo
            </a>
          }
        >
          {ficha.budgets.length === 0 ? (
            <Empty>Ninguno todavía.</Empty>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {ficha.budgets.map((budget) => (
                <a key={budget.id} href={`/presupuesto?abrir=${encodeURIComponent(budget.id)}`} className={chip}>
                  <span className="truncate">
                    {[shortDay(budget.date), budget.settings.reference || budgetTitle(budget), `${formatNumber(budget.total, 2)} €`, statusNote(budget)].filter(Boolean).join(" · ")}
                  </span>
                </a>
              ))}
            </div>
          )}
        </Section>

        <Section
          icon={FileText}
          title="Memoria y boletín"
          action={
            <a href={`/documentos?obra=${id}`} className={linkButton}>
              {memoria ? "Abrir" : "Hacer la memoria"}
            </a>
          }
        >
          {memoria ? (
            <p className="text-[0.9375rem] leading-snug text-foreground">
              {memoria.missing === 0 ? "Completa: lista para descargar." : memoria.missing === 1 ? "Le falta 1 dato." : `Le faltan ${memoria.missing} datos.`}
              {memoria.open ? <span className="text-muted-foreground"> Es la que tienes abierta en Memorias.</span> : null}
            </p>
          ) : (
            <Empty>Sin empezar. Sale con el titular y la dirección de la agenda.</Empty>
          )}
          {installation.certificateDate ? <p className="mt-1.5 text-sm text-muted-foreground">Boletín del {shortDay(installation.certificateDate)}.</p> : null}
        </Section>

        <Section
          icon={ClipboardCheck}
          title="Actas de pruebas"
          action={
            <a href={`/acta-pruebas?obra=${id}`} className={linkButton}>
              <Plus aria-hidden />
              Nueva
            </a>
          }
        >
          {ficha.reports.length === 0 ? (
            <Empty>Ninguna todavía.</Empty>
          ) : (
            <ul className="grid gap-1.5">
              {ficha.reports.map(({ report, pending, failing }) => (
                <li key={report.id}>
                  <a href={`/acta-pruebas?abrir=${encodeURIComponent(report.id)}`} className={chip}>
                    <span className="truncate">
                      {shortDay(report.date)} · {failing > 0 ? `${failing} no cumplen` : pending > 0 ? `${pending} sin hacer` : "todas bien"}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section
          icon={Wrench}
          title="Partes de trabajo"
          action={
            <a href={`/partes?obra=${id}`} className={linkButton}>
              <Plus aria-hidden />
              Nuevo
            </a>
          }
        >
          {ficha.orders.length === 0 ? (
            <Empty>Ninguno todavía.</Empty>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {ficha.orders.map((order) => (
                <a key={order.id} href={`/partes?abrir=${encodeURIComponent(order.id)}`} className={chip}>
                  <span className="truncate">
                    {order.number} · {shortDay(order.date)}
                    {order.signature ? " · firmado" : " · sin firmar"}
                  </span>
                </a>
              ))}
            </div>
          )}
        </Section>

        <Section
          icon={CalendarClock}
          title="Citas"
          action={
            <a href={`/agenda?instalacion=${id}&cita=nueva`} className={linkButton}>
              <Plus aria-hidden />
              Nueva
            </a>
          }
        >
          {ficha.appointments.pending.length === 0 ? (
            <Empty>Sin citas pendientes.</Empty>
          ) : (
            <ul className="grid gap-1">
              {ficha.appointments.pending.slice(0, 4).map((appointment) => (
                <li key={appointment.id} className={cn("text-[0.9375rem] leading-snug", appointment.date < today ? "text-warn-text" : "text-foreground")}>
                  <span className="font-semibold">{longDate(appointment.date)}</span>
                  {appointment.time ? ` a las ${appointment.time}` : ""} · {APPOINTMENT_KIND_LABELS[appointment.kind]}: {appointment.title}
                  {appointment.date < today ? " (pasada, sin marcar como hecha)" : ""}
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section icon={ShieldCheck} title="Inspecciones (ITC-BT-05)">
          <p className="text-[0.9375rem] leading-snug text-foreground">
            {inspection.nextDue ? `Próxima antes del ${shortDay(inspection.nextDue)}.` : inspection.everyYears === null ? "Sin inspecciones periódicas." : "Falta un dato para saber cuándo le toca."}
          </p>
          <p className="mt-1 text-sm leading-snug text-muted-foreground">{inspection.reason}</p>
        </Section>
      </div>
    </div>
  );
}
