// Genera lib/documentos/metricas.ts: el ancho de cada letra de las fuentes
// estándar de PDF (Helvetica, Helvetica negrita y Symbol), sacado de las
// tablas AFM de Adobe que trae pdf-lib. Con estos anchos la vista previa y el
// PDF cortan las líneas y ajustan los textos exactamente igual.
//
// Uso (desde la raíz del repo):  node scripts/documentos/generar-metricas.mjs
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Font, FontNames, Encodings } = require("@pdf-lib/standard-fonts");

function widths(fontName, encoding) {
  const font = Font.load(fontName);
  const out = {};
  for (const codePoint of encoding.supportedCodePoints) {
    const { name } = encoding.encodeUnicodeCodePoint(codePoint);
    const width = font.getWidthOfGlyph(name);
    if (typeof width === "number") out[codePoint] = width;
  }
  return { out, font };
}

const regular = widths(FontNames.Helvetica, Encodings.WinAnsi);
const bold = widths(FontNames.HelveticaBold, Encodings.WinAnsi);
const symbol = widths(FontNames.Symbol, Encodings.Symbol);

const table = (map) =>
  "{" +
  Object.keys(map)
    .map(Number)
    .sort((a, b) => a - b)
    .map((cp) => `${cp}:${map[cp]}`)
    .join(",") +
  "}";

const text = `// ARCHIVO GENERADO por scripts/documentos/generar-metricas.mjs. No editar a mano.
//
// Ancho de cada carácter, en milésimas del tamaño de letra, de las fuentes
// estándar de PDF (tablas AFM de Adobe incluidas en pdf-lib). La clave es el
// código Unicode del carácter. Helvetica cursiva mide lo mismo que la normal.

/** Helvetica: caracteres que admite la codificación WinAnsi. */
export const HELVETICA_WIDTHS: Readonly<Record<number, number>> = ${table(regular.out)};

/** Helvetica negrita. */
export const HELVETICA_BOLD_WIDTHS: Readonly<Record<number, number>> = ${table(bold.out)};

/** Symbol: letras griegas y signos matemáticos (Ω, Δ, φ, ≤, ≥, √...). */
export const SYMBOL_WIDTHS: Readonly<Record<number, number>> = ${table(symbol.out)};

/** Altura de la letra sobre la línea base y caída bajo ella, en milésimas (Helvetica). */
export const HELVETICA_ASCENDER = ${regular.font.Ascender};
export const HELVETICA_DESCENDER = ${regular.font.Descender};
export const HELVETICA_CAP_HEIGHT = ${regular.font.CapHeight};
`;

writeFileSync(new URL("../../lib/documentos/metricas.ts", import.meta.url), text);
console.log(
  "Helvetica:", Object.keys(regular.out).length,
  "negrita:", Object.keys(bold.out).length,
  "Symbol:", Object.keys(symbol.out).length,
);
