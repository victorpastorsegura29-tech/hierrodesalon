// Mensaje que acompaña al PDF al enviarlo desde el móvil (en los navegadores
// de Apple se envía solo el archivo: ver lib/compartir/archivo.ts).

function greeting(name: string): string {
  const clean = name.trim();
  return clean ? `Hola, ${clean}:` : "Hola:";
}

function join(parts: ReadonlyArray<string>): string {
  return parts.map((part) => part.trim()).filter(Boolean).join(" ");
}

/** Presupuesto: «Hola, Ana: te paso el presupuesto P-12 de la reforma de C/ Mayor 3.» */
export function budgetShareText(settings: { client: string; site: string; reference: string }): string {
  const what = join(["el presupuesto", settings.reference, settings.site.trim() ? `de ${settings.site.trim()}` : ""]);
  return `${greeting(settings.client)} te paso ${what}.`;
}

/** Parte de trabajo, firmado o no. */
export function workOrderShareText(order: { client: string; number: string; signed: boolean }): string {
  return `${greeting(order.client)} te paso ${join(["el parte de trabajo", order.number, order.signed ? "firmado" : ""])}.`;
}

/** Acta de pruebas. */
export function testReportShareText(report: { title: string; date: string }): string {
  return `Te paso ${join(["el acta de pruebas", report.title.trim() ? `de ${report.title.trim()}` : "", report.date ? `del ${spanishDate(report.date)}` : ""])}.`;
}

/** Memoria técnica o certificado de una obra. */
export function dossierShareText(document: string, address: string): string {
  return `Te paso ${join([document, address.trim() ? `de ${address.trim()}` : ""])}.`;
}

/** Hoja del cuadro. */
export function panelShareText(name: string): string {
  return `Te paso ${join(["la hoja del cuadro", name.trim() ? `«${name.trim()}»` : ""])}.`;
}

/** 2026-12-22 → 22/12/2026 (si no tiene esa forma, tal cual). */
function spanishDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}
