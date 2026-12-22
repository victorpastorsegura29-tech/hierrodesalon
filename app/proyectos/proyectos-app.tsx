"use client";

// «Mis proyectos»: la lista de obras guardadas en la cuenta. Desde aquí se
// abren en /documentos, se les cambia el nombre y se borran, y se ve lo que
// cuelga de cada una: sus presupuestos, actas de pruebas y partes de trabajo.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { CloudOff, FolderOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { LimitNotice } from "@/components/cuentas/limites";
import { useAccount } from "@/components/cuentas/use-account";
import { useDeviceList } from "@/components/nube/use-device-list";
import { useListSync } from "@/components/nube/use-list-sync";
import { useProjects } from "@/components/proyectos/use-projects";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { reportsAdapter } from "@/lib/acta/nube";
import { projectsLeft } from "@/lib/cuentas/cuenta";
import { DOSSIER_DRAFT_KEY, parseDossier } from "@/lib/documentos/expediente";
import { isExampleDossier } from "@/lib/documentos/huella";
import { formatNumber } from "@/lib/formato";
import { CloudError } from "@/lib/nube/api";
import { workOrdersAdapter } from "@/lib/partes/nube";
import { statusNote } from "@/lib/presupuesto/aceptacion";
import { budgetTitle } from "@/lib/presupuesto/guardados";
import { savedBudgetsAdapter } from "@/lib/presupuesto/nube";
import { deleteProject, fetchProject, placeInDocuments, pushProject, readLink, renameProject, type ProjectFailure } from "@/lib/proyectos/almacen";
import { isBlankDossier, type ProjectSummary } from "@/lib/proyectos/proyectos";
import { cn } from "@/lib/utils";

const noSubscription = () => () => {};

function formatDay(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("es-ES", { dateStyle: "medium" }).format(date);
}

/** Lo que hay ahora mismo en /documentos, para no pisarlo sin avisar. */
function currentDraft() {
  try {
    return parseDossier(window.localStorage.getItem(DOSSIER_DRAFT_KEY) ?? "");
  } catch {
    return null;
  }
}

const FAILURE_TEXT: Record<ProjectFailure["reason"], string> = {
  guest: "Tu sesión ha caducado. Vuelve a entrar en tu cuenta.",
  offline: "Sin conexión. Prueba otra vez cuando tengas cobertura.",
  limit: "Ya tienes todos los proyectos que guarda tu plan.",
  conflict: "Ese proyecto ha cambiado o se ha borrado desde otro dispositivo. Se ha actualizado la lista.",
  size: "El expediente pesa demasiado para guardarlo.",
  error: "Algo ha fallado. Prueba otra vez en un momento.",
};

export function ProyectosApp() {
  const inBrowser = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  if (!inBrowser) return <Skeleton className="mt-8 h-72 rounded-card" />;
  return <ProjectList />;
}

type Pending = { id: string; action: "open" | "rename" | "delete" };

const shortDay = (iso: string) => iso.split("-").reverse().join("/");

/** Una cosa que cuelga de un proyecto, lista para pintarla como enlace. */
interface Hanging {
  id: string;
  label: string;
}

/** Cuántos enlaces se enseñan de cada tipo antes de resumir el resto. */
const SHOWN = 4;

function HangingRow({ title, items, tool, projectId, newLabel }: { title: string; items: Hanging[]; tool: string; projectId: string; newLabel: string }) {
  const chip = "inline-flex min-h-8 items-center rounded-full border border-border px-3 text-xs font-medium text-foreground hover:bg-muted";
  return (
    <div className="grid gap-1.5 sm:grid-cols-[9.5rem_minmax(0,1fr)] sm:items-baseline">
      <dt className="text-xs font-semibold text-muted-foreground">
        {title}
        {items.length > 0 ? ` (${items.length})` : ""}
      </dt>
      <dd className="flex min-w-0 flex-wrap gap-1.5">
        {/* Los editores leen la URL al montarse. Una navegación completa les da la ficha elegida desde el primer render. */}
        {items.slice(0, SHOWN).map((item) => (
          <a key={item.id} href={`${tool}?abrir=${encodeURIComponent(item.id)}`} className={cn(chip, "max-w-full")}>
            <span className="truncate">{item.label}</span>
          </a>
        ))}
        {items.length > SHOWN ? <span className="inline-flex min-h-8 items-center px-1 text-xs text-muted-foreground">y {items.length - SHOWN} más</span> : null}
        <a href={`${tool}?proyecto=${encodeURIComponent(projectId)}`} className={cn(chip, "border-dashed text-muted-foreground")}>
          <Plus aria-hidden className="mr-1 size-3.5" />
          {newLabel}
        </a>
      </dd>
    </div>
  );
}

function ProjectList() {
  const router = useRouter();
  const { user, account } = useAccount();
  const { list, status } = useProjects();
  // Lo que cuelga de los proyectos vive en las listas de cada herramienta: se ponen al día con la cuenta al entrar aquí
  useListSync(savedBudgetsAdapter);
  useListSync(reportsAdapter);
  useListSync(workOrdersAdapter);
  const budgets = useDeviceList(savedBudgetsAdapter);
  const reports = useDeviceList(reportsAdapter);
  const orders = useDeviceList(workOrdersAdapter);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  /** Aviso antes de abrir: qué se perdería en /documentos. */
  const [openWarning, setOpenWarning] = useState<string | null>(null);

  if (!user) {
    return (
      <div className="mt-8 max-w-xl">
        <LimitNotice reason="guest" kind="project" />
      </div>
    );
  }

  const openId = readLink()?.id ?? null;
  const left = account ? projectsLeft(account, list?.length ?? account.projects) : null;

  const open = async (project: ProjectSummary, confirmed = false) => {
    setError(null);
    const link = readLink();
    if (link?.id === project.id) {
      router.push("/documentos");
      return;
    }
    const draft = currentDraft();
    if (!confirmed && !link && draft && !isBlankDossier(draft) && !isExampleDossier(draft)) {
      setOpenWarning(
        `En Memorias tienes un expediente sin guardar como proyecto${draft.holder.name.trim() ? ` (${draft.holder.name.trim()})` : ""}. Si abres este proyecto, lo pierdes.`,
      );
      setPending({ id: project.id, action: "open" });
      return;
    }
    setBusy(project.id);
    try {
      // Lo que quedara sin subir del proyecto que estaba abierto se sube antes de cambiar
      if (link?.dirty && draft) {
        const saved = await pushProject(link, draft);
        if (!saved.ok && !confirmed) {
          setOpenWarning(`El proyecto «${link.name}», abierto en Memorias, tiene cambios que no se han podido subir a tu cuenta. Si abres otro, esos cambios se pierden.`);
          setPending({ id: project.id, action: "open" });
          return;
        }
      }
      const found = await fetchProject(project.id);
      if (!found) {
        setError(FAILURE_TEXT.conflict);
        return;
      }
      if (!placeInDocuments(found.project, found.at)) {
        setError("Este navegador no deja guardar (¿modo privado?), así que no se puede abrir el proyecto.");
        return;
      }
      router.push("/documentos");
    } catch (cause) {
      setError(cause instanceof CloudError && cause.code === "offline" ? "Sin conexión no se puede abrir un proyecto que no esté ya abierto en este dispositivo." : FAILURE_TEXT.error);
    } finally {
      setBusy(null);
    }
  };

  const rename = async (project: ProjectSummary) => {
    setBusy(project.id);
    setError(null);
    const result = await renameProject(project.id, newName);
    setBusy(null);
    if (result.ok) setPending(null);
    else setError(FAILURE_TEXT[result.reason]);
  };

  const remove = async (project: ProjectSummary) => {
    setBusy(project.id);
    setError(null);
    const result = await deleteProject(project.id);
    setBusy(null);
    if (result.ok) setPending(null);
    else setError(FAILURE_TEXT[result.reason]);
  };

  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[0.9375rem] font-medium text-foreground" role="status">
          {list === null
            ? "Cargando tus proyectos…"
            : account && account.projectLimit !== null
              ? `${list.length} de ${account.projectLimit} proyectos`
              : `${list.length} ${list.length === 1 ? "proyecto" : "proyectos"}`}
        </p>
        <Link href="/documentos" className={buttonVariants({ variant: "outline", size: "compact" })}>
          <Plus aria-hidden />
          Empezar uno en Memorias
        </Link>
      </div>

      {status === "offline" ? (
        <Notice tone="warn" className="mt-4">
          <span className="inline-flex items-center gap-2">
            <CloudOff aria-hidden className="size-4" />
            Sin conexión: esta es la lista que se vio la última vez en este dispositivo.
          </span>
        </Notice>
      ) : null}
      {status === "error" ? (
        <Notice tone="warn" className="mt-4">
          No se ha podido leer la lista de tu cuenta. Recarga la página para volver a intentarlo.
        </Notice>
      ) : null}
      {error ? (
        <p role="alert" className="mt-4 rounded-control border border-bad/40 bg-bad-soft px-3 py-2.5 text-sm font-medium text-bad-text">
          {error}
        </p>
      ) : null}

      {list === null ? (
        status === "offline" || status === "error" ? null : (
          <Skeleton className="mt-4 h-40 rounded-card" />
        )
      ) : list.length === 0 ? (
        <div className="mt-4 rounded-card border border-dashed border-border bg-card p-6">
          <p className="text-[0.9375rem] font-semibold text-foreground">Aún no has guardado ningún proyecto</p>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            Abre Memorias, rellena el expediente de una obra y pulsa «Guardar como proyecto». A partir de ahí se guarda solo en tu cuenta.
          </p>
        </div>
      ) : (
        <ul className="mt-4 grid gap-3">
          {list.map((project) => {
            const current = pending?.id === project.id ? pending.action : null;
            const working = busy === project.id;
            return (
              <li key={project.id} className="rounded-card border border-border bg-card p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                  <div className="min-w-0 flex-1 basis-60">
                    <h2 className="text-[1.0625rem] leading-snug font-bold break-words text-foreground">{project.name}</h2>
                    {project.client || project.address ? (
                      <p className="mt-0.5 text-sm leading-snug break-words text-muted-foreground">{[project.client, project.address].filter(Boolean).join(" · ")}</p>
                    ) : null}
                    <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span>Cambiado el {formatDay(project.at)}</span>
                      {openId === project.id ? <span className="font-semibold text-foreground">Abierto en Memorias</span> : null}
                      {project.paid || account?.pro ? <span>Sale con tu logo</span> : null}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="compact" loading={working && current === null} disabled={busy !== null} onClick={() => void open(project)}>
                      <FolderOpen aria-hidden />
                      Abrir
                    </Button>
                    <Button
                      variant="outline"
                      size="compact"
                      disabled={busy !== null}
                      aria-label={`Cambiar el nombre de ${project.name}`}
                      onClick={() => {
                        setError(null);
                        setNewName(project.name);
                        setPending({ id: project.id, action: "rename" });
                      }}
                    >
                      <Pencil aria-hidden />
                      Nombre
                    </Button>
                    <Button
                      variant="outline"
                      size="compact"
                      disabled={busy !== null}
                      aria-label={`Borrar ${project.name}`}
                      onClick={() => {
                        setError(null);
                        setPending({ id: project.id, action: "delete" });
                      }}
                    >
                      <Trash2 aria-hidden />
                      Borrar
                    </Button>
                  </div>
                </div>

                <dl className="mt-4 grid gap-2.5 border-t border-border pt-3.5">
                  <HangingRow
                    title="Presupuestos"
                    tool="/presupuesto"
                    projectId={project.id}
                    newLabel="Nuevo"
                    items={budgets
                      .filter((item) => item.projectId === project.id && item.template === null)
                      .map((item) => ({ id: item.id, label: [shortDay(item.date), budgetTitle(item), `${formatNumber(item.total, 2)} €`, statusNote(item)].filter(Boolean).join(" · ") }))}
                  />
                  <HangingRow
                    title="Actas de pruebas"
                    tool="/acta-pruebas"
                    projectId={project.id}
                    newLabel="Nueva"
                    items={reports.filter((item) => item.projectId === project.id).map((item) => ({ id: item.id, label: `${shortDay(item.date)} · ${item.title || "Sin nombre"}` }))}
                  />
                  <HangingRow
                    title="Partes de trabajo"
                    tool="/partes"
                    projectId={project.id}
                    newLabel="Nuevo"
                    items={orders.filter((item) => item.projectId === project.id).map((item) => ({ id: item.id, label: `${item.number} · ${shortDay(item.date)}${item.signature ? " · firmado" : ""}` }))}
                  />
                </dl>

                {current === "open" ? (
                  <div role="alert" className="mt-4 rounded-control bg-warn-soft p-3 text-sm leading-snug text-warn-text">
                    <p>{openWarning}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button variant="outline" size="compact" loading={working} onClick={() => void open(project, true)}>
                        Abrir de todas formas
                      </Button>
                      <Link href="/documentos" className={buttonVariants({ variant: "outline", size: "compact" })}>
                        Ir a Memorias a guardarlo
                      </Link>
                      <Button variant="ghost" size="compact" onClick={() => setPending(null)}>
                        Cancelar
                      </Button>
                    </div>
                  </div>
                ) : null}

                {current === "rename" ? (
                  <form
                    className="mt-4 flex flex-wrap gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void rename(project);
                    }}
                  >
                    <label className="sr-only" htmlFor={`nombre-${project.id}`}>
                      Nombre del proyecto
                    </label>
                    <input
                      id={`nombre-${project.id}`}
                      value={newName}
                      onChange={(event) => setNewName(event.target.value)}
                      maxLength={200}
                      autoFocus
                      className="h-11 min-w-0 flex-1 basis-56 rounded-control border-[1.5px] border-input bg-card px-3 text-[0.9375rem] font-medium text-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
                    />
                    <Button type="submit" size="compact" loading={working} disabled={newName.trim() === ""}>
                      Guardar nombre
                    </Button>
                    <Button variant="ghost" size="compact" onClick={() => setPending(null)}>
                      Cancelar
                    </Button>
                  </form>
                ) : null}

                {current === "delete" ? (
                  <div role="alert" className="mt-4 rounded-control bg-bad-soft p-3 text-sm leading-snug text-bad-text">
                    <p>
                      Se borra de tu cuenta y de todos tus dispositivos, con su expediente. No se puede deshacer. Sus presupuestos, actas y partes no se borran:
                      siguen en sus herramientas, ya sin proyecto.
                      {openId === project.id ? " El expediente que tienes abierto en Memorias se queda en este dispositivo, ya sin proyecto." : ""}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button variant="outline" size="compact" loading={working} onClick={() => void remove(project)} className="border-bad text-bad-text">
                        <Trash2 aria-hidden />
                        Sí, borrar para siempre
                      </Button>
                      <Button variant="ghost" size="compact" onClick={() => setPending(null)}>
                        Cancelar
                      </Button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {list !== null && left === 0 ? <LimitNotice reason="limit" kind="project" className={cn("mt-4")} /> : null}
      {list !== null && account && account.projectLimit === null ? (
        <p className="mt-4 text-sm text-muted-foreground">Tu plan guarda proyectos sin límite.</p>
      ) : null}
    </div>
  );
}
