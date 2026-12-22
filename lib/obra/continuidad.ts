import { parseReports, REPORTS_STORAGE_KEY } from "@/lib/acta/acta";
import { DOSSIER_DRAFT_KEY, parseDossier } from "@/lib/documentos/expediente";
import { isExampleDossier } from "@/lib/documentos/huella";
import { isoAt, NEVER } from "@/lib/nube/fusion";
import { parseWorkOrders, WORK_ORDERS_STORAGE_KEY } from "@/lib/partes/partes";
import { onlyBudgets, parseSavedBudgets, SAVED_BUDGETS_KEY } from "@/lib/presupuesto/guardados";
import { PROJECT_LINK_KEY, readLink } from "@/lib/proyectos/almacen";
import { isBlankDossier } from "@/lib/proyectos/proyectos";

export type Work = { kind: string; title: string; href: string; updated: string; linked: boolean };

// Solo se muestran registros vinculados si el proyecto abierto pertenece a la sesión.
export function recentWork(): Work[] {
  const project = readLink();
  const read = (key: string) => localStorage.getItem(key);
  const items: Work[] = [];
  function add(record: { id: string; updatedAt: string; projectId: string | null }, kind: string, title: string, path: string) {
    const updated = isoAt(record.updatedAt);
    if (updated <= NEVER || (record.projectId !== null && record.projectId !== project?.id)) return;
    items.push({ kind, title, href: path + "?abrir=" + encodeURIComponent(record.id), updated, linked: record.projectId !== null });
  }
  for (const budget of onlyBudgets(parseSavedBudgets(read(SAVED_BUDGETS_KEY)))) {
    const { site, client, reference } = budget.settings;
    add(budget, "Presupuesto", [reference, site, client].filter(Boolean).join(" · "), "/presupuesto");
  }
  for (const report of parseReports(read(REPORTS_STORAGE_KEY))) {
    add(report, "Acta de pruebas", report.title || report.address, "/acta-pruebas");
  }
  for (const order of parseWorkOrders(read(WORK_ORDERS_STORAGE_KEY))) {
    add(order, "Parte de trabajo", [order.number, order.client || order.address].filter(Boolean).join(" · "), "/partes");
  }
  items.sort((a, b) => b.updated.localeCompare(a.updated));
  const recent = items.filter((item, index) => index < 6 || items.findIndex(other => other.kind === item.kind) === index);

  // El expediente abierto no tiene fecha de edición. No inventamos una para ordenarlo.
  const raw = read(DOSSIER_DRAFT_KEY);
  const draft = raw && (project || read(PROJECT_LINK_KEY) === null) ? parseDossier(raw) : null;
  if (draft && !isBlankDossier(draft)) {
    recent.unshift({
      kind: isExampleDossier(draft) ? "Expediente de ejemplo" : "Expediente abierto",
      title: project?.name || draft.holder.name || draft.site.address || draft.plan?.unitName || "Memoria y boletín",
      href: "/documentos", updated: "", linked: !!project,
    });
  }
  return recent;
}
