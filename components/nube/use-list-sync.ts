"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAccount } from "@/components/cuentas/use-account";
import { useProjects } from "@/components/proyectos/use-projects";
import { canStoreInAccount } from "@/lib/cuentas/cuenta";
import { storedUser } from "@/lib/cuentas/sesion-local";
import { LIST_SYNC_EVENT, listChanges, syncList, type ListAdapter, type ListSyncOutcome } from "@/lib/nube/listas";
import type { ProjectSummary } from "@/lib/proyectos/proyectos";

const NOTHING = { owner: null, status: "syncing" as const, refused: new Set<string>() as ReadonlySet<string> };

/** Cuánto se espera tras el último cambio antes de hablar con la cuenta. */
const SAVE_DELAY_MS = 2500;
/** Al volver a la pestaña no se vuelve a preguntar si se acaba de hacer. */
const REVISIT_GAP_MS = 20_000;

export type ListSyncState =
  /** Nadie ha entrado: todo se queda en este aparato. */
  | "guest"
  /** Hablando con la cuenta (o a punto de hacerlo). */
  | "syncing"
  /** Al día. */
  | "synced"
  | "offline"
  | "error"
  /** Lo que hay en este aparato es de otra cuenta. */
  | "other-account";

export interface ListSync<T> {
  state: ListSyncState;
  signedIn: boolean;
  /** Proyectos de la cuenta, para elegir a cuál pertenece cada cosa. */
  projects: ProjectSummary[];
  /** Aún no se sabe qué proyectos hay. */
  projectsLoading: boolean;
  /** ¿Pertenece a un proyecto con el expediente pagado? (Sale con el logo propio y se guarda en la cuenta.) */
  inPaidProject(item: T): boolean;
  /** ¿El plan deja guardarlo en la cuenta? */
  canStore(item: T): boolean;
  /** ¿La cuenta lo ha rechazado por otra causa (pesa demasiado, cuenta llena)? */
  wasRefused(item: T): boolean;
  /** Avisa de que algo se ha guardado o borrado en este aparato: se manda a la cuenta en un momento. */
  changed(item?: T): void;
  /** Vuelve a intentarlo ahora. */
  retry(): void;
  /** Pasa a esta cuenta lo que hay en el aparato, aunque se guardara con otra. */
  adopt(): void;
}

/**
 * Mantiene al día con la cuenta una lista guardada en este aparato: al abrir,
 * al cambiar algo, al recuperar la conexión y al volver a la pestaña. Cuando
 * la sincronización cambia la lista del aparato avisa con `LIST_SYNC_EVENT`.
 * Avisa igual, haya cuenta o no, cuando la cambia otra pestaña de la web: sin
 * eso, la pestaña que se quedó atrás guardaba su versión vieja encima.
 */
export function useListSync<T>(adapter: ListAdapter<T>): ListSync<T> {
  const { user, account } = useAccount();
  const { list } = useProjects();
  const userId = user?.id ?? null;
  // Resultado de la última vuelta y de qué cuenta era (al cambiar de cuenta deja de valer)
  const [result, setResult] = useState<{ owner: string | null; status: ListSyncState; refused: ReadonlySet<string> }>(NOTHING);
  const state: ListSyncState = !userId ? "guest" : result.owner === userId ? result.status : "syncing";
  const refused = result.owner === userId ? result.refused : NOTHING.refused;

  const projects = useMemo(() => list ?? [], [list]);
  const paid = useMemo(() => new Set(projects.filter((project) => project.paid).map((project) => project.id)), [projects]);
  const paidKey = useMemo(() => [...paid].sort().join(" "), [paid]);
  const pro = account?.pro === true;
  const known = account !== null;

  const inPaidProject = useCallback(
    (item: T) => {
      const projectId = adapter.projectId(item);
      return projectId !== null && paid.has(projectId);
    },
    [adapter, paid],
  );
  const canStore = useCallback((item: T) => canStoreInAccount(adapter.kind, account, inPaidProject(item)), [adapter, account, inPaidProject]);

  // La vuelta en marcha usa siempre la última regla, aunque el plan llegue a mitad
  const canStoreNow = useRef(canStore);
  useEffect(() => {
    canStoreNow.current = canStore;
  }, [canStore]);

  const alive = useRef(true);
  const busy = useRef(false);
  const again = useRef(false);
  const adoptNext = useRef(false);
  const lastRun = useRef(0);
  const timer = useRef<number | null>(null);

  const apply = useCallback((owner: string | null, outcome: ListSyncOutcome) => {
    setResult((current) => {
      const same = current.refused.size === outcome.refused.length && outcome.refused.every((id) => current.refused.has(id));
      if (same && current.owner === owner && current.status === outcome.status) return current;
      return { owner, status: outcome.status, refused: same ? current.refused : new Set(outcome.refused) };
    });
  }, []);

  /** Deja a la vista que se está hablando con la cuenta. */
  const showSyncing = useCallback((only?: ReadonlyArray<ListSyncState>) => {
    setResult((current) => (current.status === "syncing" || (only && !only.includes(current.status)) ? current : { ...current, status: "syncing" }));
  }, []);

  const run = useCallback(async () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (busy.current) {
      again.current = true;
      return;
    }
    busy.current = true;
    try {
      for (;;) {
        again.current = false;
        const adopt = adoptNext.current;
        adoptNext.current = false;
        lastRun.current = Date.now();
        const owner = storedUser()?.id ?? null;
        const outcome = await syncList(adapter, { canStore: (item) => canStoreNow.current(item), adopt });
        if (!alive.current) return;
        if (!again.current) {
          apply(owner, outcome);
          return;
        }
      }
    } finally {
      busy.current = false;
    }
  }, [adapter, apply]);

  // Al abrir, al entrar o salir de la cuenta y cuando se sabe el plan o cambian los proyectos pagados
  useEffect(() => {
    if (userId) void run();
  }, [userId, known, pro, paidKey, run]);

  useEffect(() => {
    alive.current = true;
    const onOnline = () => void run();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        // Se va de la pestaña con algo pendiente: se manda ya
        if (timer.current !== null) void run();
      } else if (Date.now() - lastRun.current > REVISIT_GAP_MS) void run();
    };
    const onLeave = () => {
      if (timer.current !== null) void run();
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", onLeave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive.current = false;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      // Al salir de la herramienta con algo pendiente, se manda igualmente
      if (timer.current !== null) void run();
    };
  }, [run]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== adapter.storageKey) return;
      const detail = listChanges(adapter, event.oldValue, event.newValue);
      if (detail) window.dispatchEvent(new CustomEvent(LIST_SYNC_EVENT, { detail }));
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [adapter]);

  const changed = useCallback(
    (item?: T) => {
      if (!userId) return;
      // Lo que el plan no deja guardar en la cuenta no hace falta ni preguntarlo
      if (item !== undefined && !canStoreNow.current(item)) return;
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void run(), SAVE_DELAY_MS);
      showSyncing(["synced", "error"]);
    },
    [userId, run, showSyncing],
  );

  const retry = useCallback(() => {
    if (!userId) return;
    showSyncing();
    void run();
  }, [userId, run, showSyncing]);

  const adopt = useCallback(() => {
    if (!userId) return;
    adoptNext.current = true;
    showSyncing();
    void run();
  }, [userId, run, showSyncing]);

  const wasRefused = useCallback((item: T) => refused.has(adapter.id(item)), [adapter, refused]);

  return { state, signedIn: userId !== null, projects, projectsLoading: list === null, inPaidProject, canStore, wasRefused, changed, retry, adopt };
}
