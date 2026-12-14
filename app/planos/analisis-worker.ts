// Análisis del plano en segundo plano: un edificio de varias plantas puede
// tardar unos segundos y, hecho aquí, la página sigue respondiendo mientras
// tanto. El plano no sale del dispositivo: este trabajador corre en el propio
// navegador.

import { DxfError } from "@/lib/planos/dxf";
import { analyzeBuilding, type BuildingAnalysis, type BuildingFile, type BuildingOptionsInput } from "@/lib/planos/edificio";

export interface AnalysisRequest {
  id: number;
  files: BuildingFile[];
  options: BuildingOptionsInput;
}

export type AnalysisResponse = { id: number; building: BuildingAnalysis } | { id: number; error: string; dxf: boolean };

const scope = self as unknown as { onmessage: ((event: MessageEvent<AnalysisRequest>) => void) | null; postMessage: (message: AnalysisResponse) => void };

scope.onmessage = (event) => {
  const { id, files, options } = event.data;
  try {
    scope.postMessage({ id, building: analyzeBuilding(files, options) });
  } catch (problem) {
    scope.postMessage({ id, error: problem instanceof Error ? problem.message : String(problem), dxf: problem instanceof DxfError });
  }
};
