// Correo de «¿Ves algo raro?»: se abre ya escrito con la página en la que
// estaba la persona y lo que hace falta para reproducirlo.

export interface ProblemContext {
  /** Título de la página (document.title). */
  title: string;
  /** Dirección de la página, con sus datos si los lleva. */
  url: string;
  /** Más datos de la herramienta (resultado, datos de entrada...). */
  extra?: ReadonlyArray<string>;
  /** Navegador y sistema, para poder reproducirlo. */
  userAgent?: string;
}

/** Enlace mailto: con el asunto y el cuerpo ya escritos. */
export function problemMailto(address: string, context: ProblemContext): string {
  const subject = `Algo raro en InstalaCalc: ${context.title.replace(/\s*[·|–-]\s*InstalaCalc\s*$/, "").trim() || "una página"}`;
  const body = [
    "Cuéntanos qué esperabas ver y qué sale (si puedes, adjunta una captura):",
    "",
    "",
    "",
    "--- Datos para encontrarlo (no los borres) ---",
    `Página: ${context.url}`,
    ...(context.extra ?? []),
    ...(context.userAgent ? [`Navegador: ${context.userAgent}`] : []),
  ].join("\r\n");
  return `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
