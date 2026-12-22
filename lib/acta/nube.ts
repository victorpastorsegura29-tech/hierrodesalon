// Cómo se guardan las actas de pruebas en la cuenta: la lista de este aparato
// se pone de acuerdo con la de la cuenta (lib/nube/listas.ts).

import { deletePhotosOf } from "@/lib/fotos/almacen";
import type { ListAdapter } from "@/lib/nube/listas";
import { parseReports, REPORTS_STORAGE_KEY, testReportSchema, type TestReport } from "./acta";

export const reportsAdapter: ListAdapter<TestReport> = {
  kind: "acta",
  storageKey: REPORTS_STORAGE_KEY,
  parseList: parseReports,
  parseItem(value) {
    const parsed = testReportSchema.safeParse(value);
    return parsed.success ? parsed.data : null;
  },
  id: (report) => report.id,
  at: (report) => report.updatedAt,
  withAt: (report, at) => ({ ...report, updatedAt: at }),
  projectId: (report) => report.projectId,
  maxDownloads: 200,
  onRemoved: (id) => void deletePhotosOf(id).catch(() => {}),
};
