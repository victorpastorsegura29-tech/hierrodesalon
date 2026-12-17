// Huella del contenido de un plano: identifica el dibujo, no el archivo.
//
// Al volver a guardar un DXF en el programa de CAD sin tocar el dibujo cambian
// la cabecera (fecha de guardado, versión del programa), los objetos internos
// y los identificadores de cada pieza, pero no lo dibujado. La huella solo
// mira lo dibujado (secciones BLOCKS y ENTITIES, sin identificadores), así que:
//  · las correcciones guardadas en la cuenta vuelven al abrir el mismo plano
//    aunque se haya guardado otra vez;
//  · con los límites encendidos, ese plano no cuenta como otro.
// Un PDF se identifica por el archivo exacto y la página.

import { sha256Hex } from "@/lib/cuentas/limites";

/** Secciones del DXF con el dibujo. */
const DRAWING_SECTIONS = new Set(["BLOCKS", "ENTITIES"]);

/**
 * Códigos que cambian al volver a guardar sin cambiar el dibujo:
 * identificadores (5, 105), grupos y referencias a otros objetos (102, 330,
 * 340, 350, 360) y comentarios (999).
 */
const VOLATILE_CODES = new Set([5, 102, 105, 330, 340, 350, 360, 999]);

/** Lo dibujado del DXF, en pares «código:valor» (sin lo que cambia al volver a guardarlo). */
export function dxfDrawingText(text: string): string {
  const lines = text.split(/\r\n|\r|\n/);
  const out: string[] = [];
  let section: string | null = null;
  let expectName = false;
  for (let index = 0; index + 1 < lines.length; index += 2) {
    const code = Number.parseInt(lines[index].trim(), 10);
    const value = lines[index + 1].trim();
    if (code === 0 && value === "SECTION") {
      section = null;
      expectName = true;
      continue;
    }
    if (expectName && code === 2) {
      section = value.toUpperCase();
      expectName = false;
      continue;
    }
    if (code === 0 && value === "ENDSEC") {
      section = null;
      continue;
    }
    if (section === null || !DRAWING_SECTIONS.has(section) || VOLATILE_CODES.has(code)) continue;
    out.push(`${code}:${value}`);
  }
  return out.join("\n");
}

/** Huella del dibujo de un DXF (64 caracteres hexadecimales). Sin secciones reconocibles, la del texto entero. */
export async function dxfContentPrint(text: string): Promise<string> {
  const drawing = dxfDrawingText(text);
  return sha256Hex(drawing === "" ? text : drawing);
}

/** Huella de una página de un PDF a partir de la del archivo. */
export function pdfPagePrint(fileHash: string, page: number): string {
  return `${fileHash}:${page}`;
}

/** Identificador de un conjunto de archivos (en su orden: las plantas van por posición). */
export function planSetId(prints: ReadonlyArray<string>): Promise<string> {
  return sha256Hex(prints.join("\n"));
}
