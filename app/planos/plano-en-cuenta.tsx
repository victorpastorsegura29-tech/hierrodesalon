"use client";

// Correcciones del plano en la cuenta (Pro con planos): guardarlas, que vuelvan
// solas al abrir el mismo plano en cualquier dispositivo, y la lista de los
// planos guardados. El archivo del plano nunca sale del dispositivo.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, CloudUpload, Trash2 } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { useAccount } from "@/components/cuentas/use-account";
import { Button } from "@/components/ui/button";
import { CloudError } from "@/lib/nube/api";
import {
  fetchSavedPlan,
  listSavedPlans,
  MAX_SAVED_PLAN_BYTES,
  MAX_SAVED_PLANS,
  putSavedPlan,
  removeSavedPlan,
  SAVED_PLAN_VERSION,
  savedPlanBytes,
  savedPlanName,
  type SavedPlan,
  type SavedPlanEntry,
  type SavedPlanFile,
} from "@/lib/planos/en-cuenta";
import { cn } from "@/lib/utils";

const DATE = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" });
const formatDate = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : DATE.format(date);
};

const LINK = "font-medium text-foreground underline underline-offset-4";

/** Espera antes de guardar un cambio (para guardar una vez tras varias correcciones seguidas). */
const SAVE_DELAY_MS = 1200;

/** Lo que la página quiere guardar del plano abierto. */
export interface PlanSnapshot {
  settings: Record<string, unknown>;
  pdfScale: { choice: string; other: string };
  corrections: number;
}

interface PlanInAccountProps {
  /** Huella del conjunto de archivos abiertos. */
  planId: string;
  files: SavedPlanFile[];
  snapshot: PlanSnapshot;
  /** Pone en la página lo guardado. */
  onRestore: (plan: SavedPlan) => void;
  /** Quita de la página las correcciones (lo guardado se queda en la cuenta). */
  onDiscard: () => void;
}

type SaveStatus =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "offline" }
  | { kind: "refused"; message: string }
  | { kind: "error" };

const REFUSAL_TEXT: Record<string, string> = {
  plan: "Tu plan ya no guarda cambios en los planos. Lo que ya estaba guardado se mantiene.",
  size: "Este plano tiene demasiadas correcciones para guardarlas en la cuenta.",
  full: `Ya tienes ${MAX_SAVED_PLANS} planos guardados. Quita alguno para guardar este.`,
};

/**
 * Barra del plano abierto: si está guardado en la cuenta, si se recuperaron
 * sus correcciones y el botón para guardarlo. Se monta de nuevo con cada
 * plano (la página le pone `key={planId}`).
 */
export function PlanInAccount({ planId, files, snapshot, onRestore, onDiscard }: PlanInAccountProps) {
  const { user, account } = useAccount();
  const canSave = account?.plan === "proPlanos";
  const [saved, setSaved] = useState<SavedPlanEntry | null>(null);
  const [looked, setLooked] = useState(false);
  // Lo que se cambie se guarda solo (tras guardarlo una vez o recuperarlo)
  const [linked, setLinked] = useState(false);
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveStatus>({ kind: "idle" });
  const [confirmRemove, setConfirmRemove] = useState(false);
  const lastPayload = useRef<string | null>(null);
  const skipNext = useRef(false);
  // Lo último de la página y de la cuenta, para las funciones que se llaman más tarde
  const savedRef = useRef<SavedPlanEntry | null>(null);
  const snapshotRef = useRef(snapshot);
  const filesRef = useRef(files);
  const onRestoreRef = useRef(onRestore);
  useEffect(() => {
    snapshotRef.current = snapshot;
    filesRef.current = files;
    onRestoreRef.current = onRestore;
  });
  const payload = JSON.stringify([snapshot.settings, snapshot.pdfScale]);

  const keepSaved = useCallback((entry: SavedPlanEntry | null) => {
    savedRef.current = entry;
    setSaved(entry);
  }, []);

  const restore = useCallback((entry: SavedPlanEntry) => {
    skipNext.current = true;
    onRestoreRef.current(entry.plan);
    setRestoredAt(entry.at);
    setLinked(true);
    setStatus({ kind: "saved" });
  }, []);

  // ¿Este plano ya estaba guardado? Si la página no tiene correcciones, se ponen las guardadas.
  const userId = user?.id ?? null;
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetchSavedPlan(planId)
      .then((entry) => {
        if (cancelled) return;
        keepSaved(entry);
        setLooked(true);
        if (entry && snapshotRef.current.corrections === 0) restore(entry);
      })
      .catch(() => {
        if (!cancelled) setLooked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [planId, userId, restore, keepSaved]);

  const save = useCallback(async () => {
    const current = snapshotRef.current;
    const files = filesRef.current;
    const plan: SavedPlan = {
      v: SAVED_PLAN_VERSION,
      name: savedPlanName(files),
      files,
      settings: current.settings,
      pdfScale: current.pdfScale,
      corrections: current.corrections,
    };
    const body = JSON.stringify([current.settings, current.pdfScale]);
    if (savedPlanBytes(plan) > MAX_SAVED_PLAN_BYTES) {
      setStatus({ kind: "refused", message: REFUSAL_TEXT.size });
      setLinked(false);
      return;
    }
    setStatus({ kind: "saving" });
    try {
      const result = await putSavedPlan(planId, plan, savedRef.current?.at ?? null);
      if (result.ok) {
        lastPayload.current = body;
        keepSaved({ id: planId, at: result.at, plan });
        setStatus({ kind: "saved" });
        return;
      }
      const message = REFUSAL_TEXT[result.reason];
      setStatus(message ? { kind: "refused", message } : { kind: "error" });
      if (message) setLinked(false);
    } catch (error) {
      setStatus({ kind: error instanceof CloudError && error.code === "offline" ? "offline" : "error" });
    }
  }, [planId, keepSaved]);

  // Con el plano guardado, cada cambio se guarda solo (un poco después del último)
  useEffect(() => {
    if (!linked || !canSave) return;
    if (skipNext.current) {
      skipNext.current = false;
      lastPayload.current = payload;
      return;
    }
    if (payload === lastPayload.current) return;
    const timer = window.setTimeout(() => void save(), SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [payload, linked, canSave, save]);

  // Sin conexión: se vuelve a intentar al volver
  useEffect(() => {
    if (status.kind !== "offline") return;
    const retry = () => void save();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [status.kind, save]);

  const remove = async () => {
    setConfirmRemove(false);
    try {
      const result = await removeSavedPlan(planId, saved?.at ?? null);
      if (!result.ok) {
        setStatus({ kind: "error" });
        return;
      }
      keepSaved(null);
      setLinked(false);
      setRestoredAt(null);
      lastPayload.current = null;
      setStatus({ kind: "idle" });
    } catch (error) {
      setStatus({ kind: error instanceof CloudError && error.code === "offline" ? "offline" : "error" });
    }
  };

  // Sin Pro con planos: solo se avisa si hay correcciones que se perderían
  if (!user || (account && !canSave && !saved)) {
    if (snapshot.corrections === 0 || (user && !account)) return null;
    return (
      <p className="-mt-2 text-sm leading-relaxed text-muted-foreground">
        Estas correcciones se pierden al cambiar de plano. Con Pro con planos se guardan en tu cuenta y vuelven solas al abrir
        el plano en cualquier dispositivo.{" "}
        <Link href="/precios" className={LINK}>
          Ver planes
        </Link>
      </p>
    );
  }
  if (!account || !looked) return null;

  return (
    <div className="-mt-2 grid gap-3">
      {restoredAt ? (
        <Notice title="Correcciones recuperadas de tu cuenta">
          <span className="block">
            Este plano ya lo tenías guardado: tiene las correcciones del {formatDate(restoredAt)}.
            {canSave ? " Lo que cambies se guarda solo." : ""}
          </span>
          <Button
            variant="outline"
            size="compact"
            className="mt-2"
            onClick={() => {
              setRestoredAt(null);
              setLinked(false);
              setStatus({ kind: "idle" });
              onDiscard();
            }}
          >
            Empezar sin ellas
          </Button>
        </Notice>
      ) : null}

      {saved && !linked && !restoredAt ? (
        <Notice title="Tienes guardadas otras correcciones de este plano">
          <span className="block">Son del {formatDate(saved.at)}. Puedes ponerlas o guardar encima las de ahora.</span>
          <span className="mt-2 flex flex-wrap gap-2">
            <Button variant="outline" size="compact" onClick={() => restore(saved)}>
              Ponerlas
            </Button>
            {canSave ? (
              <Button
                variant="ghost"
                size="compact"
                onClick={() => {
                  setLinked(true);
                  void save();
                }}
              >
                Guardar encima las de ahora
              </Button>
            ) : null}
          </span>
        </Notice>
      ) : null}

      {canSave && !saved && !linked ? (
        <div className="flex flex-col gap-2 rounded-control border border-border bg-card px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Guarda las correcciones y los ajustes de este plano en tu cuenta (el archivo no sale de tu dispositivo): al abrir
            el mismo plano en cualquier dispositivo, vuelven solas.
          </p>
          <Button
            variant="outline"
            size="compact"
            className="shrink-0"
            loading={status.kind === "saving"}
            onClick={() => {
              setLinked(true);
              void save();
            }}
          >
            <CloudUpload aria-hidden />
            Guardar en tu cuenta
          </Button>
        </div>
      ) : null}

      {saved && (linked || status.kind === "refused") ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <p role="status" className={cn("flex items-center gap-1.5", status.kind === "refused" || status.kind === "error" ? "text-warn-text" : "text-muted-foreground")}>
            {status.kind === "saving" ? (
              "Guardando en tu cuenta…"
            ) : status.kind === "offline" ? (
              "Sin conexión: se guardará al volver."
            ) : status.kind === "error" ? (
              "No se ha podido guardar ahora. Se intentará con el próximo cambio."
            ) : status.kind === "refused" ? (
              status.message
            ) : (
              <>
                <Check aria-hidden className="size-4 text-ok-text" />
                Guardado en tu cuenta · {formatDate(saved.at)}
              </>
            )}
          </p>
          {confirmRemove ? (
            <span className="flex items-center gap-2">
              <span className="text-muted-foreground">¿Quitar de tu cuenta las correcciones de este plano?</span>
              <Button variant="outline" size="compact" onClick={() => void remove()}>
                Sí, quitar
              </Button>
              <Button variant="ghost" size="compact" onClick={() => setConfirmRemove(false)}>
                No
              </Button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirmRemove(true)} className="inline-flex min-h-10 items-center gap-1.5 text-muted-foreground underline underline-offset-4 hover:text-foreground">
              <Trash2 aria-hidden className="size-4" />
              Quitar de tu cuenta
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** Lista de los planos guardados en la cuenta (cuando no hay ninguno abierto). */
export function SavedPlansList() {
  const { user } = useAccount();
  const userId = user?.id ?? null;
  const [entries, setEntries] = useState<SavedPlanEntry[] | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    listSavedPlans()
      .then((list) => {
        if (!cancelled) setEntries(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (!userId || !entries || entries.length === 0) return null;

  const remove = async (entry: SavedPlanEntry) => {
    setConfirm(null);
    try {
      const result = await removeSavedPlan(entry.id, entry.at);
      if (result.ok) setEntries((current) => (current ?? []).filter((item) => item.id !== entry.id));
      else setFailed(true);
    } catch {
      setFailed(true);
    }
  };

  return (
    <section aria-labelledby="planos-guardados" className="mt-5 border-t border-border pt-4">
      <h3 id="planos-guardados" className="text-lg leading-tight font-bold text-foreground">
        Tus planos guardados en la cuenta
      </h3>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
        Abre el mismo archivo (DXF o PDF) y sus correcciones vuelven solas. El archivo no se guarda: lo tienes tú.
      </p>
      {failed ? (
        <p role="alert" className="mt-2 text-sm font-medium text-warn-text">
          No se ha podido quitar ahora. Prueba otra vez en un rato.
        </p>
      ) : null}
      <ul className="mt-3 grid gap-2">
        {entries.slice(0, 30).map((entry) => (
          <li key={entry.id} className="flex flex-col gap-2 rounded-control border border-border px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">{entry.plan.name}</p>
              <p className="text-xs text-muted-foreground">
                {entry.plan.corrections === 1 ? "1 corrección" : `${entry.plan.corrections} correcciones`} · {formatDate(entry.at)}
              </p>
            </div>
            {confirm === entry.id ? (
              <span className="flex shrink-0 items-center gap-2">
                <Button variant="outline" size="compact" onClick={() => void remove(entry)}>
                  Sí, quitar
                </Button>
                <Button variant="ghost" size="compact" onClick={() => setConfirm(null)}>
                  No
                </Button>
              </span>
            ) : (
              <Button variant="ghost" size="compact" className="shrink-0" onClick={() => setConfirm(entry.id)} aria-label={`Quitar ${entry.plan.name} de tu cuenta`}>
                <Trash2 aria-hidden />
                Quitar
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
