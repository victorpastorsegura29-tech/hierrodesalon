// Huella de cada impreso oficial, sacada al compilar de los archivos de
// /public. El service worker guarda cada impreso con su huella: si un impreso
// cambia, se nota aunque el archivo se llame igual, y si no cambia, el móvil
// no lo vuelve a descargar al publicar una versión nueva de la web.
// Solo se usa al compilar (lee el disco): no importarlo desde el navegador.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { offlineForms } from "./paginas";

/** Caracteres de la huella SHA-256 (en hexadecimal) que se guardan. */
export const FORM_FINGERPRINT_LENGTH = 16;

export interface FormFingerprints {
  /** Dirección del archivo → principio de su SHA-256 en hexadecimal. */
  files: Record<string, string>;
  /** Lo que pesan todos juntos, en bytes. */
  totalBytes: number;
}

export function formFingerprints(publicDir: string = join(process.cwd(), "public")): FormFingerprints {
  const files: Record<string, string> = {};
  let totalBytes = 0;
  for (const path of offlineForms()) {
    const bytes = readFileSync(join(publicDir, path));
    files[path] = createHash("sha256").update(bytes).digest("hex").slice(0, FORM_FINGERPRINT_LENGTH);
    totalBytes += bytes.length;
  }
  return { files, totalBytes };
}
