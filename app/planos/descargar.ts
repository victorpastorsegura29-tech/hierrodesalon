// Descargas desde el navegador: el DXF de los ejemplos y las hojas de cálculo.

import { countUse } from "@/lib/medida/cliente";

/** Descarga un texto (o unos bytes ya codificados) como archivo desde el navegador. */
export function downloadText(fileName: string, content: string | Uint8Array<ArrayBuffer>, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  countUse("descargar");
  URL.revokeObjectURL(url);
}

/** Número con coma decimal, como lo lee Excel en español. */
export const csvNumber = (value: number, decimals = 2): string => value.toFixed(decimals).replace(".", ",");

/** Hoja de cálculo en CSV con punto y coma (con BOM para que Excel lea bien los acentos). */
export function toCsvText(rows: string[][]): string {
  const cell = (value: string) => (/[";\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  return `\uFEFF${rows.map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;
}
