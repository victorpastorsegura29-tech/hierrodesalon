// Análisis del plano en segundo plano: un edificio de varias plantas puede
// tardar unos segundos y, hecho aquí, la página sigue respondiendo mientras
// tanto. El plano no sale del dispositivo: este trabajador corre en el propio
// navegador.
//
// Los archivos se mandan una vez y se quedan aquí ya leídos; cada cambio de
// ajustes solo manda las opciones.
//
// También prepara las piezas del visor 3D de cada planta: los últimos
// edificios medidos se quedan aquí y el visor pide sus plantas de una en una
// (primero las que se ven).

import { DxfError, parseDxf, type DxfDocument } from "@/lib/planos/dxf";
import { analyzeBuilding, type BuildingAnalysis, type BuildingOptionsInput } from "@/lib/planos/edificio";
import { buildFloorData, SceneCache, transferablesOf, type FloorRequest } from "./visor/datos";
import type { GeometryResponse } from "./visor/fuente";
import { previewPaths, unpackPreview, type PreviewId } from "@/lib/planos/portada";

export interface WorkerFile {
  id: number;
  name: string;
  text: string;
}

export type AnalysisRequest =
  /** Archivos que hay ahora (los que no vengan se olvidan). */
  | { type: "files"; files: WorkerFile[] }
  | { type: "analyze"; id: number; fileIds: number[]; options: BuildingOptionsInput; preview?: PreviewId }
  /** Piezas del visor de una planta de un análisis ya hecho. */
  | { type: "geometry"; id: number; analysisId: number; request: FloorRequest };

export type AnalysisResponse =
  /** Ya ha arrancado: si se rompe después, es por el plano y no por el navegador. */
  | { ready: true }
  | { id: number; building: BuildingAnalysis }
  /** `fileId`: archivo que no se ha podido leer, si el fallo es de un archivo. */
  | { id: number; error: string; dxf: boolean; fileId: number | null }
  | GeometryResponse;

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<AnalysisRequest>) => void) | null;
  postMessage: (message: AnalysisResponse, transfer?: Transferable[]) => void;
};

const files = new Map<number, { name: string; text: string; document: DxfDocument | null }>();
/** Últimos edificios medidos, con sus plantas ya preparadas para el visor. */
const KEPT_ANALYSES = 2;
const analyses = new Map<number, { building: BuildingAnalysis; scenes: SceneCache; preview?: PreviewId }>();

async function loadPreview(id: PreviewId) {
  try {
    const response = await fetch(previewPaths[id], { signal: AbortSignal.timeout(2000) });
    if (!response.ok || !response.body) return null;
    const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
    return unpackPreview(id, await new Response(stream).arrayBuffer());
  } catch {
    // Versión anterior sin el recurso, red lenta o navegador sin descompresión.
    return null;
  }
}

scope.onmessage = async (event) => {
  const request = event.data;
  if (request.type === "geometry") {
    const analysis = analyses.get(request.analysisId);
    if (!analysis) {
      scope.postMessage({ geometry: request.id, missing: true });
      return;
    }
    try {
      const data = buildFloorData(analysis.building, request.request, analysis.scenes);
      scope.postMessage({ geometry: request.id, data }, transferablesOf(data));
    } catch (problem) {
      scope.postMessage({ geometry: request.id, error: problem instanceof Error ? problem.message : String(problem) });
    }
    return;
  }
  if (request.type === "files") {
    const keep = new Set(request.files.map((file) => file.id));
    for (const id of [...files.keys()]) if (!keep.has(id)) files.delete(id);
    for (const file of request.files) if (!files.has(file.id)) files.set(file.id, { name: file.name, text: file.text, document: null });
    return;
  }
  const { id, fileIds, options, preview } = request;
  let current: number | null = null;
  try {
    const cached = preview && [...analyses.values()].find(entry => entry.preview === preview);
    const prepared = cached ? cached.building : preview ? await loadPreview(preview) : null;
    const building = prepared ?? analyzeBuilding(fileIds.map((fileId) => {
      current = fileId;
      const file = files.get(fileId);
      if (!file) throw new Error("Falta un archivo: vuelve a subirlo.");
      file.document ??= parseDxf(file.text);
      current = null;
      return { name: file.name, source: file.document };
    }), options);
    analyses.set(id, cached || { building, scenes: new SceneCache(building), preview });
    for (const old of [...analyses.keys()].slice(0, -KEPT_ANALYSES)) analyses.delete(old);
    scope.postMessage({ id, building });
  } catch (problem) {
    scope.postMessage({ id, error: problem instanceof Error ? problem.message : String(problem), dxf: problem instanceof DxfError, fileId: current });
  }
};
scope.postMessage({ ready: true });
