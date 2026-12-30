"use client";

// Página /copia: qué hay guardado en este dispositivo, descargar una copia de
// todo, cargarla (sumando, sin borrar nada) y pedir al navegador que no lo
// borre. La lógica está en lib/dispositivo/copia.ts.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Download, ShieldCheck, Upload } from "lucide-react";
import { Notice } from "@/components/calculadora/notice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SaveError, saveFile } from "@/app/documentos/descargar";
import {
  BACKUP_PARTS,
  backupFileName,
  buildBackup,
  hasWork,
  readBackup,
  restoreBackup,
  summarize,
  unreadableIn,
  type BackupFile,
  type BackupPart,
  type BackupSummary,
  type RestoreReport,
} from "@/lib/dispositivo/copia";
import { restoreVersions, versionsForBackup, type BackupVersion } from "@/lib/dispositivo/versiones";
import { askPersist, asksBeforePersisting, isAppleMobile, persistState, type PersistState } from "@/lib/dispositivo/persistir";
import { formatNumber } from "@/lib/formato";
import { photoTotals, PhotoStoreError } from "@/lib/fotos/almacen";
import { restorePhotos, withPhotos, type BackupPhoto } from "@/lib/fotos/copia";
import { workOrdersAdapter } from "@/lib/partes/nube";
import { savedBudgetsAdapter } from "@/lib/presupuesto/nube";
import { reportsAdapter } from "@/lib/acta/nube";
import { IphoneStorageNotice } from "./aviso-iphone";
import { refreshDeviceWork, useDeviceWork } from "./use-device-work";

const LAST_BACKUP_KEY = "instalacalc:copia:ultima:v1";

const PARTS: Readonly<Record<BackupPart, { href: string; one: string; many: string; max?: string }>> = {
  presupuestos: { href: "/presupuesto", one: "presupuesto", many: "presupuestos" },
  partes: { href: "/partes", one: "parte de trabajo", many: "partes de trabajo" },
  actas: { href: "/acta-pruebas", one: "acta de pruebas", many: "actas de pruebas" },
  agenda: { href: "/agenda", one: "cliente o cita en la agenda", many: "clientes y citas en la agenda" },
  cuadros: { href: "/cuadro", one: "cuadro eléctrico", many: "cuadros eléctricos", max: "30 cuadros" },
  planos: { href: "/planos/dibujar", one: "plano dibujado", many: "planos dibujados" },
  calculos: { href: "/guardados", one: "cálculo guardado", many: "cálculos guardados" },
  tarifa: { href: "/presupuesto", one: "precio o artículo de tu tarifa", many: "precios y artículos de tu tarifa" },
  memoria: { href: "/documentos", one: "expediente de Memorias", many: "expedientes de Memorias" },
  obras: { href: "/obras", one: "memoria guardada con su obra", many: "memorias guardadas con su obra" },
};

function count(part: BackupPart, value: number): string {
  return `${formatNumber(value, 0)} ${value === 1 ? PARTS[part].one : PARTS[part].many}`;
}

const dateFormat = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : dateFormat.format(date);
}

const noChanges = () => () => {};

function lastBackup(): string | null {
  try {
    return window.localStorage.getItem(LAST_BACKUP_KEY);
  } catch {
    return null;
  }
}

const photosText = (value: number) => `${formatNumber(value, 0)} ${value === 1 ? "foto" : "fotos"}`;
const versionsText = (value: number) => `${formatNumber(value, 0)} ${value === 1 ? "versión del historial" : "versiones del historial"}`;
const megabytes = (bytes: number) => `${formatNumber(Math.max(0.1, bytes / 1024 / 1024), 1)} MB`;

/** Partes y actas que hay en este dispositivo: solo se cargan las fotos de alguno de ellos. */
function photoOwners(): Set<string> {
  return new Set([
    ...workOrdersAdapter.parseList(window.localStorage.getItem(workOrdersAdapter.storageKey)).map((order) => order.id),
    ...reportsAdapter.parseList(window.localStorage.getItem(reportsAdapter.storageKey)).map((report) => report.id),
  ]);
}

/** Lo que dice el informe de cada parte, en una frase. */
function reportLine(part: BackupPart, report: RestoreReport): string | null {
  const result = report.parts[part];
  if (!result) return null;
  if (result.failed) return `${PARTS[part].many[0].toUpperCase()}${PARTS[part].many.slice(1)}: no se han podido guardar (el dispositivo está lleno o no deja guardar).`;
  if (part === "memoria") {
    if (result.added) return "El expediente de Memorias de la copia ya está abierto en Memorias.";
    return null;
  }
  if (part === "tarifa") return result.added ? "Tu tarifa propia tiene ahora también los precios y artículos de la copia." : null;
  const bits: string[] = [];
  if (result.added) bits.push(`${formatNumber(result.added, 0)} ${result.added === 1 ? "nuevo" : "nuevos"}`);
  if (result.updated) bits.push(`${formatNumber(result.updated, 0)} ${result.updated === 1 ? "actualizado" : "actualizados"} con la versión más reciente`);
  if (result.skipped) bits.push(`${formatNumber(result.skipped, 0)} no ${result.skipped === 1 ? "cabe" : "caben"}${PARTS[part].max ? ` (este dispositivo guarda como mucho ${PARTS[part].max})` : ""}`);
  if (bits.length === 0) return null;
  return `${PARTS[part].many[0].toUpperCase()}${PARTS[part].many.slice(1)}: ${bits.join(", ")}.`;
}

export function BackupApp() {
  const work = useDeviceWork();
  const last = useSyncExternalStore(noChanges, lastBackup, () => null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<{ backup: BackupFile; summary: BackupSummary; photos: BackupPhoto[]; versions: BackupVersion[] } | null>(null);
  /** Versiones guardadas aquí (null mientras se miran o si no se pueden leer). */
  const [versionCount, setVersionCount] = useState<number | null>(null);
  const [versionsMissing, setVersionsMissing] = useState(false);
  const [versionReport, setVersionReport] = useState<{ added: number; failed: boolean } | null>(null);
  const [report, setReport] = useState<RestoreReport | null>(null);
  /** Fotos guardadas aquí (null mientras se miran o si no se pueden leer) y si van en la copia. */
  const [photos, setPhotos] = useState<{ count: number; bytes: number } | null>(null);
  const [includePhotos, setIncludePhotos] = useState(true);
  const [leftOut, setLeftOut] = useState(0);
  const [photoReport, setPhotoReport] = useState<{ added: number; stopped: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [persist, setPersist] = useState<PersistState | null>(null);
  const [apple, setApple] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    void persistState().then(async (state) => {
      // En los navegadores que no preguntan se pide sin más; en Firefox, con el botón
      const next = state === "not-persisted" && !asksBeforePersisting(navigator.userAgent) && work && hasWork(work) ? await askPersist() : state;
      if (alive) {
        setPersist(next);
        setApple(isAppleMobile(navigator.userAgent, navigator.maxTouchPoints));
      }
    });
    return () => {
      alive = false;
    };
  }, [work]);

  useEffect(() => {
    let alive = true;
    photoTotals().then(
      (totals) => alive && setPhotos(totals),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [photoReport]);

  useEffect(() => {
    let alive = true;
    versionsForBackup().then(
      (rows) => alive && setVersionCount(rows.length),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [versionReport]);

  const download = async () => {
    setError(null);
    setBusy(true);
    const now = new Date();
    try {
      // Si el historial no se puede leer, la copia sale igual y se avisa
      const versions = await versionsForBackup().catch(() => null);
      setVersionsMissing(versions === null);
      const backup = buildBackup(window.localStorage, now);
      const text = JSON.stringify(versions?.length ? { ...backup, versions } : backup);
      const file = includePhotos && photos && photos.count > 0 ? await withPhotos(text) : { parts: [text], left: 0 };
      await saveFile(backupFileName(now), new Blob(file.parts, { type: "application/json" }));
      setLeftOut(file.left);
      try {
        window.localStorage.setItem(LAST_BACKUP_KEY, now.toISOString());
      } catch {
        // Sin sitio: solo no se recuerda la fecha
      }
      setSavedAt(now.toISOString());
    } catch (cause) {
      setError(cause instanceof SaveError || cause instanceof PhotoStoreError ? cause.message : "No se ha podido preparar la copia.");
    } finally {
      setBusy(false);
    }
  };

  const choose = async (file: File | undefined) => {
    setError(null);
    setReport(null);
    setPhotoReport(null);
    setVersionReport(null);
    setLoaded(null);
    if (!file) return;
    const read = readBackup(await file.text());
    if (!read.ok) {
      setError(read.error);
      return;
    }
    setLoaded({ backup: read.backup, summary: summarize((part) => read.backup.data[part] ?? null), photos: read.photos, versions: read.versions });
  };

  const restore = async () => {
    if (!loaded) return;
    setError(null);
    setBusy(true);
    try {
      const result = restoreBackup(window.localStorage, loaded.backup, new Date());
      if (loaded.photos.length > 0) setPhotoReport(await restorePhotos(loaded.photos, photoOwners()));
      if (loaded.versions.length > 0) {
        const budgets = new Set(savedBudgetsAdapter.parseList(window.localStorage.getItem(savedBudgetsAdapter.storageKey)).map((budget) => budget.id));
        setVersionReport(
          await restoreVersions(loaded.versions, budgets).then(
            (added) => ({ added, failed: false }),
            () => ({ added: 0, failed: true }),
          ),
        );
      }
      setReport(result);
    } catch {
      setError("El navegador no deja guardar en este dispositivo (¿modo privado?). No se ha cargado nada.");
    }
    setBusy(false);
    setLoaded(null);
    refreshDeviceWork();
  };

  const downloadOtherDossier = async () => {
    if (!report?.otherDossier) return;
    const name = (report.otherDossier.holder.name || "sin-titular").toLowerCase().replace(/[^a-z0-9áéíóúüñ]+/gi, "-");
    try {
      await saveFile(`expediente-${name}.json`, new Blob([JSON.stringify(report.otherDossier, null, 2)], { type: "application/json" }));
    } catch (cause) {
      setError(cause instanceof SaveError ? cause.message : "No se ha podido guardar el expediente.");
    }
  };

  const lost = loaded ? unreadableIn(loaded.backup) : {};
  const unreadable = BACKUP_PARTS.filter((part) => lost[part]).map((part) => {
    const missing = lost[part] ?? 0;
    return part === "agenda" ? `${formatNumber(missing, 0)} ${missing === 1 ? "ficha" : "fichas"} de la agenda` : count(part, missing);
  });
  const shownLast = savedAt ?? last;
  const parts = work ? BACKUP_PARTS.filter((part) => work[part] > 0) : [];
  const reportLines = report ? BACKUP_PARTS.map((part) => reportLine(part, report)).filter((line): line is string => line !== null) : [];
  if (photoReport?.added) reportLines.push(`Fotos de partes y actas: ${formatNumber(photoReport.added, 0)} ${photoReport.added === 1 ? "nueva" : "nuevas"}.`);
  if (photoReport?.stopped) reportLines.push("No se han podido guardar todas las fotos: no queda sitio en este dispositivo o el navegador no deja.");

  if (versionReport?.added) reportLines.push(`Historial: ${versionsText(versionReport.added)} ${versionReport.added === 1 ? "recuperada" : "recuperadas"}.`);
  if (versionReport?.failed) reportLines.push("No se ha podido guardar el historial de versiones en este dispositivo.");

  return (
    <div className="mt-8 grid gap-6 lg:grid-cols-2 lg:items-start">
      <IphoneStorageNotice always className="lg:col-span-2" />

      <Card className="p-4 sm:p-6">
        <h2 className="section-title">En este dispositivo</h2>
        {work === null ? (
          <p className="mt-2 text-[0.9375rem] text-muted-foreground">Leyendo lo guardado…</p>
        ) : parts.length === 0 ? (
          <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">Todavía no hay nada guardado en este dispositivo.</p>
        ) : (
          <ul className="mt-3 grid gap-1">
            {parts.map((part) => (
              <li key={part}>
                <Link href={PARTS[part].href} className="flex min-h-11 items-center text-[0.9375rem] text-foreground underline-offset-4 hover:underline">
                  {part === "memoria" ? "Un expediente empezado en Memorias" : count(part, work[part])}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {versionCount ? <p className="mt-2 text-sm text-muted-foreground">La copia incluye {versionsText(versionCount)}.</p> : null}
        {photos && photos.count > 0 ? (
          <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-3 border-t border-border pt-3 text-[0.9375rem] text-foreground">
            <input type="checkbox" checked={includePhotos} onChange={(event) => setIncludePhotos(event.target.checked)} className="size-5 shrink-0 accent-primary" />
            <span>
              Incluir {photos.count === 1 ? "la foto" : `las ${formatNumber(photos.count, 0)} fotos`} de partes y actas ({megabytes(photos.bytes)})
            </span>
          </label>
        ) : null}
        <Button variant="accent" block className="mt-4" onClick={download} loading={busy && !loaded} disabled={!work || !hasWork(work)}>
          <Download aria-hidden />
          Descargar copia de todo
        </Button>
        {savedAt ? (
          <p role="status" className="mt-2 text-sm font-medium text-foreground">
            Copia descargada. Guárdala fuera de este dispositivo: mándatela por correo o súbela a Drive o a iCloud.
            {versionsMissing ? " Va sin el historial de versiones: el navegador no ha dejado leerlo." : ""}
            {leftOut > 0 ? ` No han cabido ${photosText(leftOut)}, las más antiguas: siguen en este dispositivo.` : ""}
          </p>
        ) : shownLast ? (
          <p className="mt-2 text-sm text-muted-foreground">Última copia desde aquí: {when(shownLast)}.</p>
        ) : null}
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          La copia lleva tu trabajo, con las firmas de tus clientes, y nunca tu contraseña ni tu sesión. Los planos que dibujas sí van. No van dentro las
          tarifas importadas de Excel, los planos subidos en DXF o PDF ni la imagen que calcas: vuelve a cargarlos si cambias de dispositivo.
        </p>
      </Card>

      <Card className="p-4 sm:p-6">
        <h2 className="section-title">Cargar una copia</h2>
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
          Se suma a lo que ya hay: no se borra nada. Si algo está en los dos sitios, se queda la versión más reciente.
        </p>
        <Button variant="outline" block className="mt-4" onClick={() => fileInput.current?.click()}>
          <Upload aria-hidden />
          Elegir el archivo de la copia
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(event) => {
            void choose(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        {loaded ? (
          <div className="mt-4 rounded-control border border-border bg-muted p-3.5">
            <p className="text-[0.9375rem] font-semibold text-foreground">
              Copia {loaded.backup.createdAt ? `del ${when(loaded.backup.createdAt)}` : "sin fecha"}
            </p>
            {hasWork(loaded.summary) ? (
              <ul className="mt-1 list-disc pl-5 text-[0.9375rem] leading-relaxed text-foreground">
                {BACKUP_PARTS.filter((part) => loaded.summary[part] > 0).map((part) => (
                  <li key={part}>{part === "memoria" ? "Un expediente de Memorias" : count(part, loaded.summary[part])}</li>
                ))}
                {loaded.photos.length > 0 ? <li>{photosText(loaded.photos.length)} de partes y actas</li> : null}
                {loaded.versions.length > 0 ? <li>{versionsText(loaded.versions.length)}</li> : null}
              </ul>
            ) : (
              <p className="mt-1 text-[0.9375rem] text-muted-foreground">{unreadable.length > 0 ? "No hay nada que se pueda cargar." : "La copia está vacía."}</p>
            )}
            {unreadable.length > 0 ? (
              <p className="mt-2 text-[0.9375rem] leading-relaxed font-medium text-warn-text">
                No se ha podido leer una parte de la copia y no se cargará: {unreadable.join(", ")}. Guarda el archivo por si hace falta.
              </p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="compact" onClick={restore} loading={busy} disabled={!hasWork(loaded.summary)} className="flex-1">
                Cargar la copia
              </Button>
              <Button size="compact" variant="ghost" onClick={() => setLoaded(null)} className="flex-1">
                Cancelar
              </Button>
            </div>
          </div>
        ) : null}
        {report ? (
          <div role="status" className="mt-4 rounded-control bg-ok-soft p-3.5 text-[0.9375rem] leading-relaxed text-ok-text">
            <p className="font-semibold">Copia cargada.</p>
            {reportLines.length > 0 ? (
              <ul className="mt-1 list-disc pl-5">
                {reportLines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : (
              <p>No traía nada que no tuvieras ya.</p>
            )}
          </div>
        ) : null}
        {report?.otherDossier ? (
          <Notice tone="info" className="mt-3">
            <p>
              La copia trae otro expediente de Memorias{report.otherDossier.holder.name ? ` (titular: ${report.otherDossier.holder.name})` : ""}. No se ha cargado para
              no sustituir el que tienes abierto.
            </p>
            <Button size="compact" variant="outline" className="mt-2" onClick={downloadOtherDossier}>
              <Download aria-hidden />
              Descargar ese expediente
            </Button>
            <p className="mt-2 text-sm">Después, en Memorias, ábrelo con «Abrir copia».</p>
          </Notice>
        ) : null}
        {error ? (
          <p role="alert" className="mt-3 rounded-control bg-bad-soft px-3.5 py-2.5 text-[0.9375rem] text-bad-text">
            {error}
          </p>
        ) : null}
      </Card>

      {persist && persist !== "unsupported" ? (
        <Card className="p-4 sm:p-6 lg:col-span-2">
          <h2 className="flex items-center gap-2 section-title">
            <ShieldCheck aria-hidden className="size-6" />
            Que el navegador no lo borre
          </h2>
          {persist === "persisted" ? (
            <p className="mt-2 text-[0.9375rem] leading-relaxed text-foreground">
              Protegido: el navegador no borrará lo guardado aquí para hacer sitio.{" "}
              {apple ? "Aun así, en iPhone y iPad añade InstalaCalc a la pantalla de inicio y haz copias de vez en cuando." : "Aun así, haz copias de vez en cuando: si limpias el navegador o cambias de dispositivo, se pierde."}
            </p>
          ) : (
            <>
              <p className="mt-2 text-[0.9375rem] leading-relaxed text-muted-foreground">
                El navegador todavía no ha dejado protegido lo guardado aquí: si le falta sitio, puede borrarlo.{" "}
                {apple ? "En iPhone y iPad, lo que más ayuda es añadir InstalaCalc a la pantalla de inicio." : "Puedes pedírselo; algunos navegadores solo lo dan a las webs que más usas."}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="compact" variant="outline" onClick={async () => setPersist(await askPersist())}>
                  Pedir que no lo borre
                </Button>
                {apple ? (
                  <Link href="/instalar" className="inline-flex min-h-12 items-center px-2 text-sm font-semibold underline underline-offset-4">
                    Añadir a la pantalla de inicio
                  </Link>
                ) : null}
              </div>
            </>
          )}
        </Card>
      ) : null}
    </div>
  );
}
