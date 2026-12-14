// Análisis del plano en segundo plano: un edificio de varias plantas puede
// tardar unos segundos y, hecho aquí, la página sigue respondiendo mientras
// tanto. El plano no sale del dispositivo: este trabajador corre en el propio
// navegador.
//
// Los archivos se mandan una vez y se quedan aquí ya leídos; cada cambio de
// ajustes solo manda las opciones.

import { DxfError, parseDxf, type DxfDocument } from "@/lib/planos/dxf";
import { analyzeBuilding, type BuildingAnalysis, type BuildingOptionsInput } from "@/lib/planos/edificio";

export interface WorkerFile {
  id: number;
  name: string;
  text: string;
}

export type AnalysisRequest =
  /** Archivos que hay ahora (los que no vengan se olvidan). */
  | { type: "files"; files: WorkerFile[] }
  | { type: "analyze"; id: number; fileIds: number[]; options: BuildingOptionsInput };

export type AnalysisResponse =
  | { id: number; building: BuildingAnalysis }
  /** `fileId`: archivo que no se ha podido leer, si el fallo es de un archivo. */
  | { id: number; error: string; dxf: boolean; fileId: number | null };

const scope = self as unknown as { onmessage: ((event: MessageEvent<AnalysisRequest>) => void) | null; postMessage: (message: AnalysisResponse) => void };

const files = new Map<number, { name: string; text: string; document: DxfDocument | null }>();

scope.onmessage = (event) => {
  const request = event.data;
  if (request.type === "files") {
    const keep = new Set(request.files.map((file) => file.id));
    for (const id of [...files.keys()]) if (!keep.has(id)) files.delete(id);
    for (const file of request.files) if (!files.has(file.id)) files.set(file.id, { name: file.name, text: file.text, document: null });
    return;
  }
  const { id, fileIds, options } = request;
  let current: number | null = null;
  try {
    const sources = fileIds.map((fileId) => {
      current = fileId;
      const file = files.get(fileId);
      if (!file) throw new Error("Falta un archivo: vuelve a subirlo.");
      file.document ??= parseDxf(file.text);
      return { name: file.name, source: file.document };
    });
    current = null;
    scope.postMessage({ id, building: analyzeBuilding(sources, options) });
  } catch (problem) {
    scope.postMessage({ id, error: problem instanceof Error ? problem.message : String(problem), dxf: problem instanceof DxfError, fileId: current });
  }
};
