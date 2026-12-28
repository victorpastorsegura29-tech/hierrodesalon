"use client";

// Lanza el análisis de los planos en un trabajador aparte (la página no se
// queda parada mientras se mide un edificio) y, si el navegador no puede, en
// la propia página. Si se piden cambios mientras se calcula, solo se hace el
// último; y si lo que llega es otro plano, no se espera a que acabe el de antes.

import { useEffect, useRef, useState } from "react";
import { countError } from "@/lib/medida/cliente";
import type { PreviewId } from "@/lib/planos/portada";
import { DxfError, type DxfDocument } from "@/lib/planos/dxf";
import type { BuildingAnalysis, BuildingOptionsInput } from "@/lib/planos/edificio";
import type { PdfSymbol, ScaleDispute, ScaleSource } from "@/lib/planos/pdf-geometria";
import type { AnalysisRequest, AnalysisResponse, WorkerFile } from "./analisis-worker";
import { forgetWorker, linkBuildingToWorker, receiveFloorData, type GeometryWorker } from "./visor/fuente";

export interface PlanFile extends WorkerFile {
  /** Tamaño del archivo, en bytes. */
  size: number;
  /** Si sale de una página de un PDF: de cuál y cómo se ha leído. */
  pdf?: PdfFileInfo;
  /**
   * Huella del contenido (lib/planos/huella.ts): reconoce el plano aunque se
   * vuelva a guardar. Los ejemplos no la llevan.
   */
  print?: string;
}

/** Cómo se ha convertido una página de PDF en plano. */
export interface PdfFileInfo {
  /** PDF del que sale (para volver a convertirlo con otra escala). */
  source: number;
  /** Nombre del PDF. */
  fileName: string;
  page: number;
  pageCount: number;
  scale: number;
  scaleSource: ScaleSource;
  scaleText: string | null;
  scaleDispute: ScaleDispute | null;
  hasLayers: boolean;
  wallWidthsMm: number[];
  symbols: PdfSymbol[];
}

export interface AnalysisFailure {
  message: string;
  /** El fallo es de lectura del DXF (no del análisis). */
  dxf: boolean;
  /** Archivo que no se ha podido leer, si se sabe. */
  fileId: number | null;
}

interface Job {
  preview?: PreviewId;
  files: PlanFile[];
  options: BuildingOptionsInput;
}

interface Done extends Job {
  building: BuildingAnalysis | null;
  failure: AnalysisFailure | null;
}

export interface AnalysisState {
  /** Último edificio medido (puede ser de unos ajustes anteriores mientras se calcula el nuevo). */
  building: BuildingAnalysis | null;
  /** Fallo del último cálculo, si lo hubo. */
  failure: AnalysisFailure | null;
  /** `true` mientras lo que se ve no corresponde a los archivos y ajustes de ahora. */
  busy: boolean;
}

/** Lo que se espera al plano de antes, en ms, antes de cortarlo porque se ha abierto otro. */
const CUT_AFTER_MS = 1000;

/** ¿Son los mismos planos? Al volver a un ejemplo la lista es nueva, pero sus archivos no. */
const samePlans = (a: PlanFile[], b: PlanFile[]) => a.length === b.length && a.every((file, index) => file.id === b[index].id);

const failureOf = (problem: unknown, fileId: number | null): AnalysisFailure => ({
  message: problem instanceof Error ? problem.message : String(problem),
  dxf: problem instanceof DxfError,
  fileId,
});

export function useBuildingAnalysis(files: PlanFile[], options: BuildingOptionsInput, preview?: PreviewId): AnalysisState {
  const [done, setDone] = useState<Done | null>(null);
  const engineRef = useRef<{ request: (job: Job) => void } | null>(null);

  useEffect(() => {
    let disposed = false;
    let worker: Worker | null = null;
    // El mismo trabajador prepara las piezas del visor 3D de lo que ha medido.
    let geometry: GeometryWorker | null = null;
    let broken = typeof Worker === "undefined";
    /** El trabajador ha llegado a arrancar. */
    let ready = false;
    let sentFiles: PlanFile[] | null = null;
    let running: (Job & { id: number }) | null = null;
    let pending: Job | null = null;
    let nextId = 1;
    let timer = 0;
    let cutTimer = 0;
    // Planos ya leídos, para el cálculo en la propia página.
    const documents = new Map<number, DxfDocument>();

    const finish = (job: Job, building: BuildingAnalysis | null, failure: AnalysisFailure | null) => {
      // Lo que no es un problema del archivo es un fallo nuestro
      if (failure && !failure.dxf) countError({ name: "Analisis", message: failure.message });
      if (!disposed) setDone({ files: job.files, options: job.options, preview: job.preview, building, failure });
    };
    const next = () => {
      if (running || !pending || disposed) return;
      const job = pending;
      pending = null;
      start(job);
    };
    const runHere = (job: Job & { id: number }) => {
      // Un instante después, para que dé tiempo a pintar «Analizando…». El
      // análisis solo se descarga si hace falta aquí (lo normal es el trabajador).
      timer = window.setTimeout(async () => {
        timer = 0;
        let parseDxf: typeof import("@/lib/planos/dxf").parseDxf;
        let analyzeBuilding: typeof import("@/lib/planos/edificio").analyzeBuilding;
        try {
          [{ parseDxf }, { analyzeBuilding }] = await Promise.all([import("@/lib/planos/dxf"), import("@/lib/planos/edificio")]);
        } catch (problem) {
          finish(job, null, failureOf(problem, null));
          running = null;
          next();
          return;
        }
        if (disposed) return;
        let current: number | null = null;
        // Los planos que ya no están se olvidan (pueden pesar mucho).
        const ids = new Set(job.files.map((file) => file.id));
        for (const id of [...documents.keys()]) if (!ids.has(id)) documents.delete(id);
        try {
          const sources = job.files.map((file) => {
            current = file.id;
            let document = documents.get(file.id);
            if (!document) {
              document = parseDxf(file.text);
              documents.set(file.id, document);
            }
            return { name: file.name, source: document };
          });
          current = null;
          finish(job, analyzeBuilding(sources, job.options), null);
        } catch (problem) {
          finish(job, null, failureOf(problem, current));
        }
        running = null;
        next();
      }, 30);
    };
    const onMessage = (event: MessageEvent<AnalysisResponse>) => {
      const response = event.data;
      if ("ready" in response) {
        ready = true;
        return;
      }
      if ("geometry" in response) {
        receiveFloorData(response);
        return;
      }
      if (!running || response.id !== running.id) return;
      const job = running;
      running = null;
      if ("building" in response) {
        if (geometry) linkBuildingToWorker(response.building, geometry, response.id);
        finish(job, response.building, null);
      }
      else finish(job, null, { message: response.error, dxf: response.dxf, fileId: response.fileId });
      next();
    };
    const closeWorker = () => {
      worker?.terminate();
      worker = null;
      if (geometry) forgetWorker(geometry);
      geometry = null;
      sentFiles = null;
      ready = false;
    };
    const onError = (event: Event) => {
      event.preventDefault();
      const job = running;
      running = null;
      if (ready) {
        // Se ha roto a mitad de un plano (por ejemplo, sin memoria): repetirlo en
        // la página la dejaría colgada. Se dice, y el siguiente empieza de cero.
        if (job) finish(job, null, { message: "El trabajador se ha cerrado a mitad del análisis.", dxf: false, fileId: null });
      } else {
        // El trabajador no ha podido arrancar: se sigue en la página.
        broken = true;
        if (job) pending ??= job;
      }
      closeWorker();
      next();
    };
    const start = (job: Job) => {
      running = { ...job, id: nextId++ };
      if (!broken && !worker) {
        try {
          const created = new Worker(new URL("./analisis-worker.ts", import.meta.url), { type: "module" });
          created.addEventListener("message", onMessage);
          created.addEventListener("error", onError);
          worker = created;
          geometry = {
            alive: true,
            send(id, analysisId, request) {
              const message: AnalysisRequest = { type: "geometry", id, analysisId, request };
              created.postMessage(message);
            },
          };
        } catch {
          broken = true;
          worker = null;
        }
      }
      if (broken || !worker) {
        runHere(running);
        return;
      }
      if (sentFiles !== job.files) {
        const message: AnalysisRequest = { type: "files", files: job.files.map(({ id, name, text }) => ({ id, name, text })) };
        worker.postMessage(message);
        sentFiles = job.files;
      }
      const message: AnalysisRequest = { type: "analyze", id: running.id, fileIds: job.files.map((file) => file.id), options: job.options, preview: job.preview };
      worker.postMessage(message);
    };

    engineRef.current = {
      request(job) {
        if (!running) {
          start(job);
          return;
        }
        pending = job;
        const late = running;
        window.clearTimeout(cutTimer);
        if (!worker || samePlans(job.files, late.files)) return;
        cutTimer = window.setTimeout(() => {
          if (running !== late || !worker) return;
          running = null;
          closeWorker();
          next();
        }, CUT_AFTER_MS);
      },
    };
    return () => {
      disposed = true;
      engineRef.current = null;
      if (timer) window.clearTimeout(timer);
      window.clearTimeout(cutTimer);
      worker?.terminate();
      if (geometry) forgetWorker(geometry);
    };
  }, []);

  useEffect(() => {
    if (files.length > 0) engineRef.current?.request({ files, options, preview });
  }, [files, options, preview]);

  if (files.length === 0) return { building: null, failure: null, busy: false };
  const current = done !== null && done.files === files && done.options === options && done.preview === preview;
  return { building: done?.building ?? null, failure: current ? done.failure : null, busy: !current };
}
