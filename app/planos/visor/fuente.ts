// De dónde salen las piezas de cada planta: del trabajador que ha medido el
// edificio (que ya tiene el análisis y no hay que volver a mandárselo) o, si
// no lo hay, de la propia página, planta a planta y sin bloquearla de golpe.
//
// Las listas de vértices llegan como arrays que se pasan sin copiar; aquí
// solo se reparten las respuestas.

import type { BuildingAnalysis } from "@/lib/planos/edificio";
import type { FloorData, FloorRequest, SceneCache } from "./datos";

/** Trabajador que tiene los edificios que ha medido. */
export interface GeometryWorker {
  /** Pide al trabajador las piezas de una planta de uno de sus análisis. */
  send: (id: number, analysisId: number, request: FloorRequest) => void;
  /** `false` en cuanto se cierra o se rompe. */
  alive: boolean;
}

/** Respuesta del trabajador a una petición de piezas. */
export type GeometryResponse = { geometry: number; data: FloorData } | { geometry: number; missing: true } | { geometry: number; error: string };

interface PendingJob {
  building: BuildingAnalysis;
  request: FloorRequest;
  worker: GeometryWorker;
  resolve: (data: FloorData) => void;
  reject: (problem: unknown) => void;
}

const links = new WeakMap<BuildingAnalysis, { worker: GeometryWorker; analysisId: number }>();
const localScenes = new WeakMap<BuildingAnalysis, SceneCache>();
const pending = new Map<number, PendingJob>();
let nextId = 1;

/** Apunta que este edificio lo ha medido ese trabajador, con ese número de análisis. */
export function linkBuildingToWorker(building: BuildingAnalysis, worker: GeometryWorker, analysisId: number) {
  links.set(building, { worker, analysisId });
}

/** Piezas de una planta (su base o la instalación de un modelo). */
export function requestFloorData(building: BuildingAnalysis, request: FloorRequest): Promise<FloorData> {
  const link = links.get(building);
  if (!link || !link.worker.alive) return computeHere(building, request);
  return new Promise<FloorData>((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { building, request, worker: link.worker, resolve, reject });
    try {
      link.worker.send(id, link.analysisId, request);
    } catch {
      pending.delete(id);
      links.delete(building);
      computeHere(building, request).then(resolve, reject);
    }
  });
}

/** Reparte una respuesta del trabajador. */
export function receiveFloorData(response: GeometryResponse) {
  const job = pending.get(response.geometry);
  if (!job) return;
  pending.delete(response.geometry);
  if ("data" in response) {
    job.resolve(response.data);
    return;
  }
  // El trabajador ya no guarda ese edificio o no ha podido: se hace aquí.
  links.delete(job.building);
  computeHere(job.building, job.request).then(job.resolve, job.reject);
}

/** El trabajador se ha cerrado: lo que se le había pedido se hace en la página. */
export function forgetWorker(worker: GeometryWorker) {
  worker.alive = false;
  for (const [id, job] of [...pending]) {
    if (job.worker !== worker) continue;
    pending.delete(id);
    computeHere(job.building, job.request).then(job.resolve, job.reject);
  }
}

/**
 * En la propia página, cada pieza en su turno para que la página pueda pintar
 * entre una y otra. El código que hace las piezas solo se descarga si hace
 * falta aquí (lo normal es que las haga el trabajador).
 */
function computeHere(building: BuildingAnalysis, request: FloorRequest): Promise<FloorData> {
  return import("./datos").then(
    ({ buildFloorData, SceneCache }) =>
      new Promise<FloorData>((resolve, reject) => {
        setTimeout(() => {
          try {
            let scenes = localScenes.get(building);
            if (!scenes) {
              scenes = new SceneCache(building);
              localScenes.set(building, scenes);
            }
            resolve(buildFloorData(building, request, scenes));
          } catch (problem) {
            reject(problem);
          }
        }, 0);
      }),
  );
}
