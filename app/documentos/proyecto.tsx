"use client";

// El expediente como proyecto de la cuenta: «Guardar como proyecto» y, una vez
// enlazado, se guarda solo en la cuenta con cada cambio (además de en este
// aparato). Si otro aparato lo cambia o lo borra entretanto, se avisa y se
// deja elegir; nunca se pisa sin preguntar.

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Check, CloudOff, FolderOpen, FolderPlus, RefreshCw } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { LimitNotice } from "@/components/cuentas/limites";
import { useAccount } from "@/components/cuentas/use-account";
import { Button } from "@/components/ui/button";
import { projectsLeft } from "@/lib/cuentas/cuenta";
import type { DraftClaim } from "@/lib/documentos/pestana";
import type { Dossier } from "@/lib/documentos/tipos";
import { CloudError } from "@/lib/nube/api";
import { createProject, fetchProject, pushProject, readLink, refreshProjects, writeLink, type ProjectFailure, type ProjectLink } from "@/lib/proyectos/almacen";
import { suggestProjectName } from "@/lib/proyectos/proyectos";
import { cn } from "@/lib/utils";

/** Cuánto se espera sin tocar nada antes de guardar en la cuenta. */
const SAVE_DELAY_MS = 1500;

export type ProjectStatus = "saved" | "saving" | "offline" | "conflict" | "deleted" | "limit" | "size" | "error";

export interface ProjectController {
  link: ProjectLink | null;
  status: ProjectStatus;
  /** Aviso de algo que ha pasado solo (se ha traído una versión más nueva, se ha desenlazado...). */
  note: string | null;
  clearNote: () => void;
  /** Guarda el expediente abierto como proyecto nuevo. */
  create: (name: string) => Promise<{ ok: true } | ProjectFailure>;
  /** El borrador deja de ser ese proyecto (que sigue en la cuenta como estaba). */
  detach: (reason?: string) => void;
  /** En un conflicto: esta versión pasa a ser la buena. */
  keepMine: () => void;
  /** En un conflicto: se carga la versión de la cuenta. */
  takeTheirs: () => void;
  retry: () => void;
}

/**
 * Enlace entre el borrador de /documentos y un proyecto de la cuenta.
 * `load` pone un expediente traído de la cuenta en el formulario.
 * `changedOnOpen`: al abrir ya se le ha añadido algo (datos del plano o del
 * acta de pruebas), así que hay que guardarlo.
 * `draft`: si otra pestaña ha abierto otro expediente, el enlace guardado es el
 * suyo y aquí no se toca; el de esta sigue valiendo mientras esté abierta.
 */
export function useProjectLink(dossier: Dossier, load: (dossier: Dossier) => void, draft: DraftClaim, changedOnOpen = false): ProjectController {
  const { user } = useAccount();
  const [link, setLinkState] = useState<ProjectLink | null>(readLink);
  const [status, setStatus] = useState<ProjectStatus>(() => (readLink()?.dirty ? "saving" : "saved"));
  const [note, setNote] = useState<string | null>(null);

  const linkRef = useRef(link);
  const dossierRef = useRef(dossier);
  const statusRef = useRef(status);
  const busy = useRef(false);
  const again = useRef(false);
  const timer = useRef<number | null>(null);
  /** Último expediente visto: si es el mismo (o viene de la cuenta), no hay nada nuevo que guardar. */
  const seen = useRef(dossier);

  const setLink = useCallback(
    (next: ProjectLink | null) => {
      linkRef.current = next;
      if (!draft.lost()) {
        writeLink(next);
        draft.claim();
      }
      setLinkState(next);
    },
    [draft],
  );
  const mark = useCallback((next: ProjectStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  useEffect(() => {
    dossierRef.current = dossier;
  }, [dossier]);

  const push = useCallback(
    async (force = false) => {
      const first = linkRef.current;
      if (!first) return;
      if (busy.current) {
        again.current = true;
        return;
      }
      busy.current = true;
      try {
        let forced = force;
        // Se repite mientras se siga escribiendo durante el guardado
        for (;;) {
          const current = linkRef.current;
          if (!current || current.id !== first.id) return;
          mark("saving");
          again.current = false;
          const sent = dossierRef.current;
          const result = await pushProject(current, sent, undefined, forced);
          forced = false;
          // Mientras se guardaba se ha desenlazado o se ha abierto otro proyecto
          if (linkRef.current?.id !== first.id) return;
          if (!result.ok) {
            if (result.reason === "conflict") mark(result.deleted ? "deleted" : "conflict");
            // Con la sesión caducada el borrador sigue en el aparato y se sube al volver a entrar
            else mark(result.reason === "guest" ? "offline" : result.reason);
            return;
          }
          const changedSince = dossierRef.current !== sent;
          setLink({ ...result.link, dirty: changedSince });
          if (!changedSince && !again.current) {
            mark("saved");
            return;
          }
        }
      } finally {
        busy.current = false;
      }
    },
    [mark, setLink],
  );

  // Al abrir: si quedaron cambios sin subir, se suben; si no, se mira si la cuenta tiene algo más nuevo
  useEffect(() => {
    const current = linkRef.current;
    if (!current) return;
    if (current.dirty || changedOnOpen) {
      if (!current.dirty) setLink({ ...current, dirty: true });
      void push();
      return;
    }
    let cancelled = false;
    fetchProject(current.id)
      .then((found) => {
        if (cancelled || linkRef.current?.id !== current.id || linkRef.current.dirty) return;
        if (!found) {
          mark("deleted");
          return;
        }
        if (found.at > current.at) {
          seen.current = found.project.dossier;
          load(found.project.dossier);
          setLink({ ...current, name: found.project.name, at: found.at, dirty: false });
          setNote("Se han traído los cambios que hiciste en este proyecto desde otro dispositivo.");
        } else if (found.project.name !== current.name) {
          setLink({ ...current, name: found.project.name });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled && !(error instanceof CloudError && error.code === "offline")) mark("error");
      });
    return () => {
      cancelled = true;
    };
    // Solo al abrir la página
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cada cambio del expediente: se apunta que falta subirlo y se sube al rato
  useEffect(() => {
    if (seen.current === dossier) return;
    seen.current = dossier;
    const current = linkRef.current;
    if (!current) return;
    if (!current.dirty) setLink({ ...current, dirty: true });
    // Con un conflicto abierto no se sube nada hasta que el usuario elija
    if (statusRef.current === "conflict" || statusRef.current === "deleted") return;
    mark("saving");
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void push();
    }, SAVE_DELAY_MS);
  }, [dossier, mark, push, setLink]);

  // Al volver la cobertura o al salir de la página, lo pendiente se sube
  useEffect(() => {
    const flush = () => {
      if (!linkRef.current?.dirty || statusRef.current === "conflict" || statusRef.current === "deleted") return;
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      void push();
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("online", flush);
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("online", flush);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
      flush();
    };
  }, [push]);

  // Si se sale de la cuenta (o entra otra), el borrador deja de estar enlazado
  const userId = user?.id ?? null;
  useEffect(() => {
    const own = linkRef.current?.owner === userId ? linkRef.current : null;
    const stored = draft.lost() ? own : readLink();
    if ((stored?.id ?? null) !== (linkRef.current?.id ?? null)) {
      linkRef.current = stored;
      setLinkState(stored);
      mark(stored?.dirty ? "saving" : "saved");
    }
  }, [userId, mark, draft]);

  const create = useCallback(
    async (name: string) => {
      const sent = dossierRef.current;
      const result = await createProject(sent, name);
      if (!result.ok) return result;
      // Lo escrito mientras se creaba el proyecto no iba en él: queda pendiente y se sube
      const changedSince = dossierRef.current !== sent;
      setLink({ ...result.link, dirty: changedSince });
      if (changedSince) void push();
      else mark("saved");
      // La lista de proyectos (y si su expediente está pagado) se pide otra vez a la cuenta
      void refreshProjects();
      return { ok: true as const };
    },
    [mark, push, setLink],
  );

  const detach = useCallback(
    (reason?: string) => {
      const current = linkRef.current;
      if (!current) return;
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      // Lo último que se escribió en el proyecto se sube antes de soltarlo
      if (current.dirty && statusRef.current !== "conflict" && statusRef.current !== "deleted") void pushProject(current, dossierRef.current);
      setLink(null);
      mark("saved");
      setNote(reason ?? `El proyecto «${current.name}» sigue guardado en tu cuenta. Lo que hagas ahora no lo cambia.`);
    },
    [mark, setLink],
  );

  const keepMine = useCallback(() => void push(true), [push]);

  const takeTheirs = useCallback(() => {
    const current = linkRef.current;
    if (!current) return;
    mark("saving");
    fetchProject(current.id)
      .then((found) => {
        if (linkRef.current?.id !== current.id) return;
        if (!found) {
          mark("deleted");
          return;
        }
        seen.current = found.project.dossier;
        load(found.project.dossier);
        setLink({ ...current, name: found.project.name, at: found.at, dirty: false });
        mark("saved");
      })
      .catch((error: unknown) => mark(error instanceof CloudError && error.code === "offline" ? "offline" : "error"));
  }, [load, mark, setLink]);

  const retry = useCallback(() => void push(), [push]);
  const clearNote = useCallback(() => setNote(null), []);

  return { link, status, note, clearNote, create, detach, keepMine, takeTheirs, retry };
}

const STATUS_TEXT: Partial<Record<ProjectStatus, string>> = {
  saved: "Guardado en tu cuenta",
  saving: "Sincronizando con tu cuenta…",
  offline: "Sin conexión. Sincronización pendiente",
};

/** Barra del proyecto encima del formulario. */
export function ProjectBar({ project, dossier, isExample }: { project: ProjectController; dossier: Dossier; isExample: boolean }) {
  const { user, account } = useAccount();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ProjectFailure | null>(null);
  const inputId = useId();
  const { link, status } = project;

  const start = () => {
    setFailure(null);
    setName(suggestProjectName(dossier));
    setOpen(true);
  };

  const save = async () => {
    setBusy(true);
    setFailure(null);
    const result = await project.create(name);
    setBusy(false);
    if (result.ok) setOpen(false);
    else setFailure(result);
  };

  const left = account ? projectsLeft(account) : null;

  if (link) {
    return (
      <div className="mb-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-control border border-border bg-card px-3 py-2">
          <FolderOpen aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          <p className="min-w-0 flex-1 basis-48 truncate text-sm font-semibold text-foreground">
            <span className="font-normal text-muted-foreground">Proyecto: </span>
            {link.name}
          </p>
          {STATUS_TEXT[status] ? (
            <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {status === "saved" ? <Check aria-hidden className="size-3.5" /> : status === "offline" ? <CloudOff aria-hidden className="size-3.5" /> : null}
              {STATUS_TEXT[status]}
            </p>
          ) : null}
          <Link href="/proyectos" className="text-xs font-semibold text-foreground underline underline-offset-4">
            Mis proyectos
          </Link>
        </div>
        {status === "conflict" ? (
          <Notice tone="warn" title="Este proyecto se ha cambiado desde otro dispositivo" className="mt-2">
            Lo que tienes aquí y lo que hay en tu cuenta no coinciden. Elige con cuál te quedas; la otra versión se pierde.
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="outline" size="compact" onClick={project.takeTheirs}>
                Cargar la de mi cuenta
              </Button>
              <Button variant="outline" size="compact" onClick={project.keepMine}>
                Quedarme con la de este dispositivo
              </Button>
            </div>
          </Notice>
        ) : null}
        {status === "deleted" ? (
          <Notice tone="warn" title="Este proyecto se borró desde otro dispositivo" className="mt-2">
            El expediente sigue abierto. Puedes volver a guardarlo en tu cuenta o seguir sin proyecto.
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="outline" size="compact" onClick={project.keepMine}>
                Guardarlo otra vez
              </Button>
              <Button variant="outline" size="compact" onClick={() => project.detach("El expediente ya no está enlazado a ningún proyecto.")}>
                Seguir sin proyecto
              </Button>
            </div>
          </Notice>
        ) : null}
        {status === "limit" ? (
          <LimitNotice reason="limit" kind="project" className="mt-2" />
        ) : null}
        {status === "size" ? (
          <Notice tone="warn" className="mt-2">
            Este expediente pesa demasiado para guardarlo en tu cuenta. Puedes descargar una copia con «Guardar copia».
          </Notice>
        ) : null}
        {status === "error" ? (
          <Notice tone="warn" className="mt-2">
            No se ha podido guardar en tu cuenta.
            <div className="mt-3">
              <Button variant="outline" size="compact" onClick={project.retry}>
                <RefreshCw aria-hidden />
                Reintentar
              </Button>
            </div>
          </Notice>
        ) : null}
        <ProjectNote project={project} />
      </div>
    );
  }

  return (
    <div className="mb-4">
      {open ? (
        <div className="rounded-control border border-border bg-card p-3">
          {!user ? (
            <LimitNotice reason="guest" kind="project" />
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <label htmlFor={inputId} className="mb-1 block text-[0.8125rem] leading-tight font-medium text-muted-foreground">
                Nombre del proyecto
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id={inputId}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={200}
                  placeholder="Reforma del local de la calle Mayor"
                  autoFocus
                  className="h-11 min-w-0 flex-1 basis-56 rounded-control border-[1.5px] border-input bg-card px-3 text-[0.9375rem] font-medium text-foreground focus:border-primary focus:ring-3 focus:ring-accent focus:outline-none"
                />
                <Button type="submit" size="compact" loading={busy}>
                  Guardar en mi cuenta
                </Button>
                <Button variant="ghost" size="compact" onClick={() => setOpen(false)}>
                  Cancelar
                </Button>
              </div>
              <p className="mt-2 text-xs leading-snug text-muted-foreground">
                Se guarda en tu cuenta con cada cambio y lo abres desde cualquier dispositivo.
                {left !== null && account ? ` Tu plan guarda ${account.projectLimit} proyectos: te ${left === 1 ? "queda 1" : `quedan ${left}`}.` : ""}
                {isExample ? " Ojo: ahora mismo tienes abierto un ejemplo con datos inventados." : ""}
              </p>
              {failure?.reason === "limit" ? <LimitNotice reason="limit" kind="project" className="mt-3" /> : null}
              {failure?.reason === "offline" ? (
                <Notice tone="warn" className="mt-3">
                  Sin conexión no se puede crear el proyecto. Vuelve a pulsar «Guardar» cuando tengas cobertura.
                </Notice>
              ) : null}
              {failure?.reason === "size" ? (
                <Notice tone="warn" className="mt-3">
                  Este expediente pesa demasiado para guardarlo en tu cuenta.
                </Notice>
              ) : null}
              {failure?.reason === "guest" ? <LimitNotice reason="guest" kind="project" className="mt-3" /> : null}
              {failure?.reason === "error" || failure?.reason === "conflict" ? (
                <Notice tone="warn" className="mt-3">
                  No se ha podido guardar en tu cuenta. Prueba otra vez en un momento.
                </Notice>
              ) : null}
            </form>
          )}
          {!user ? (
            <button type="button" onClick={() => setOpen(false)} className="mt-2 min-h-11 text-sm font-semibold text-muted-foreground hover:text-foreground">
              Cerrar
            </button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Button variant="outline" size="compact" onClick={start}>
            <FolderPlus aria-hidden />
            Guardar como proyecto
          </Button>
          <Link href="/proyectos" className={cn("text-sm font-semibold text-foreground underline underline-offset-4", !user && "hidden")}>
            Mis proyectos
          </Link>
        </div>
      )}
      <ProjectNote project={project} />
    </div>
  );
}

function ProjectNote({ project }: { project: ProjectController }) {
  if (!project.note) return null;
  return (
    <p role="status" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      {project.note}
      <button type="button" onClick={project.clearNote} className="font-semibold text-foreground underline underline-offset-4">
        Entendido
      </button>
    </p>
  );
}
