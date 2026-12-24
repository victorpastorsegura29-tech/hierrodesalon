// Nombres de los archivos que salen de un plano.

/** «plano-piso-de-ana.pdf»: sin acentos, espacios ni signos. */
export function planFileName(name: string, extension: "pdf" | "dxf", suffix = ""): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${["plano", base.replace(/^(mi-)?plano-?/, ""), suffix].filter(Boolean).join("-")}.${extension}`;
}
