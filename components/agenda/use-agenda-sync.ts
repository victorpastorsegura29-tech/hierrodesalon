"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAccount } from "@/components/cuentas/use-account";
import { loadAgenda } from "@/lib/agenda/almacen";
import { todayIso } from "@/lib/agenda/fechas";
import { syncAgenda, type AgendaSyncStatus } from "@/lib/agenda/nube";
import { syncReminders, type RemindersSyncStatus } from "@/lib/agenda/recordatorios";
import { canStoreInAccount } from "@/lib/cuentas/cuenta";
import { storedUser } from "@/lib/cuentas/sesion-local";
import { browserStorage } from "@/lib/obras/agenda-obras";

/** Cuánto se espera tras el último cambio antes de hablar con la cuenta. */
const SAVE_DELAY_MS = 2500;
/** Al volver a la pestaña no se vuelve a preguntar si se acaba de hacer. */
const REVISIT_GAP_MS = 20_000;

export type AgendaSyncState =
  /** Nadie ha entrado: la agenda se queda en este dispositivo. */
  | "guest"
  /** Hablando con la cuenta (o a punto de hacerlo). */
  | "syncing"
  | AgendaSyncStatus;

export interface AgendaSync {
  state: AgendaSyncState;
  /** Correo de quien ha entrado (a él van los avisos); null si nadie. */
  email: string | null;
  /** ¿Se sabe ya qué plan tiene la cuenta? */
  planKnown: boolean;
  /** ¿El plan guarda la agenda en la cuenta y manda avisos por correo? (Pro.) */
  included: boolean;
  /** Cómo han quedado los avisos por correo la última vez; null si aún no se sabe. */
  notices: RemindersSyncStatus | null;
  /** Avisa de que la agenda ha cambiado en este dispositivo: se manda a la cuenta en un momento. */
  changed(): void;
  /** Vuelve a intentarlo ahora. */
  retry(): void;
  /** Pasa a esta cuenta la agenda que hay en el dispositivo, aunque se guardara con otra. */
  adopt(): void;
}

interface Result {
  owner: string | null;
  status: AgendaSyncState;
  notices: RemindersSyncStatus | null;
}

const NOTHING: Result = { owner: null, status: "syncing", notices: null };

/**
 * Mantiene la agenda de este dispositivo al día con la cuenta y deja en ella
 * los avisos por correo: al abrir, al cambiar algo, al recuperar la conexión y
 * al volver a la pestaña. Cuando llega algo de la cuenta, `syncAgenda` avisa
 * con `AGENDA_SYNC_EVENT` y la página vuelve a leer la agenda.
 */
export function useAgendaSync(): AgendaSync {
  const { user, account } = useAccount();
  const userId = user?.id ?? null;
  const included = canStoreInAccount("agenda", account);
  const planKnown = account !== null;
  // Resultado de la última vuelta y de qué cuenta era (al cambiar de cuenta deja de valer)
  const [result, setResult] = useState<Result>(NOTHING);
  const mine = result.owner === userId;
  const state: AgendaSyncState = !userId ? "guest" : mine ? result.status : "syncing";

  // La vuelta en marcha usa siempre el último plan conocido, aunque llegue a mitad
  const includedNow = useRef(included);
  const planKnownNow = useRef(planKnown);
  useEffect(() => {
    includedNow.current = included;
    planKnownNow.current = planKnown;
  }, [included, planKnown]);

  const alive = useRef(true);
  const busy = useRef(false);
  const again = useRef(false);
  const adoptNext = useRef(false);
  const lastRun = useRef(0);
  const timer = useRef<number | null>(null);

  const showSyncing = useCallback((only?: ReadonlyArray<AgendaSyncState>) => {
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
        const outcome = await syncAgenda({ canStore: includedNow.current, adopt });
        // Los avisos salen de la agenda ya puesta de acuerdo con la cuenta (o de
        // la de aquí, si pesa demasiado para la cuenta: sigue valiendo). Sin
        // saber aún el plan no se mandan: una lista vacía borraría en la cuenta
        // los avisos pendientes que dejó otro dispositivo.
        let notices: RemindersSyncStatus | null = null;
        if (planKnownNow.current && (outcome.status === "synced" || outcome.status === "local" || outcome.status === "size")) {
          const local = loadAgenda(browserStorage());
          if (local.error === null) notices = await syncReminders({ data: local.data, today: todayIso(), canSend: includedNow.current });
        }
        if (!alive.current) return;
        if (!again.current) {
          setResult((current) =>
            current.owner === owner && current.status === outcome.status && current.notices === notices ? current : { owner, status: outcome.status, notices },
          );
          return;
        }
      }
    } finally {
      busy.current = false;
    }
  }, []);

  // Al abrir, al entrar o salir de la cuenta y cuando se sabe el plan
  useEffect(() => {
    if (userId) void run();
  }, [userId, planKnown, included, run]);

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
      // Al salir de la agenda con algo pendiente, se manda igualmente
      if (timer.current !== null) void run();
    };
  }, [run]);

  const changed = useCallback(() => {
    if (!userId) return;
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void run(), SAVE_DELAY_MS);
    // Con un plan que no la guarda en la cuenta no hay nada que enseñar
    if (includedNow.current) showSyncing(["synced", "error"]);
  }, [userId, run, showSyncing]);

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

  return { state, email: user?.email ?? null, planKnown, included, notices: mine ? result.notices : null, changed, retry, adopt };
}
