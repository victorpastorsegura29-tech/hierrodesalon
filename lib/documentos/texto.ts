// Medida y corte de textos con las fuentes estándar de PDF (Helvetica y
// Symbol). La vista previa y el PDF usan estas mismas funciones, así que un
// texto ocupa lo mismo y se corta por el mismo sitio en los dos.

import { HELVETICA_BOLD_WIDTHS, HELVETICA_WIDTHS, SYMBOL_WIDTHS } from "./metricas";

export type FontStyle = "regular" | "bold" | "italic" | "boldItalic";

/** Caracteres que se cambian por otro equivalente que sí tienen las fuentes. */
const REPLACEMENTS: Record<string, string> = {
  "Ω": "Ω", // signo de ohmio → omega
  "∆": "Δ", // incremento → delta
  " ": " ",
  " ": " ",
  " ": " ",
  "‐": "-",
  "‑": "-",
  "−": "-",
  "′": "'",
  // Redondeo hacia arriba (⌈x⌉): la Symbol no tiene esos signos, pero sí la
  // parte de arriba de los corchetes grandes, que se ve igual.
  "⌈": "\uf8ee",
  "⌉": "\uf8f9",
  "\t": " ",
};

function isBold(font: FontStyle): boolean {
  return font === "bold" || font === "boldItalic";
}

/** Ancho de un carácter en milésimas, y si hay que dibujarlo con la fuente Symbol. `null` = no se puede dibujar. */
function glyph(codePoint: number, bold: boolean): { width: number; symbol: boolean } | null {
  const width = (bold ? HELVETICA_BOLD_WIDTHS : HELVETICA_WIDTHS)[codePoint];
  if (width !== undefined) return { width, symbol: false };
  const symbolWidth = SYMBOL_WIDTHS[codePoint];
  if (symbolWidth !== undefined) return { width: symbolWidth, symbol: true };
  return null;
}

/**
 * Deja el texto en una sola línea y con caracteres que las fuentes del PDF
 * saben dibujar: une saltos de línea, cambia los signos equivalentes y pone
 * «?» en lo que no existe (emojis, alfabetos no latinos).
 */
export function sanitizeText(text: string): string {
  let out = "";
  for (const char of text.normalize("NFC").replace(/[\r\n]+/g, " ")) {
    const replaced = REPLACEMENTS[char] ?? char;
    const codePoint = replaced.codePointAt(0) ?? 32;
    if (codePoint < 32) continue;
    out += glyph(codePoint, false) ? replaced : "?";
  }
  return out;
}

/** Trozo de texto que se dibuja con una misma fuente. */
export interface TextRun {
  text: string;
  /** `true` = fuente Symbol (letras griegas y signos matemáticos). */
  symbol: boolean;
  /** Ancho en puntos al tamaño pedido. */
  width: number;
}

/** Parte un texto (ya saneado) en trozos de Helvetica y de Symbol, con su ancho. */
export function textRuns(text: string, size: number, font: FontStyle = "regular"): TextRun[] {
  const bold = isBold(font);
  const runs: TextRun[] = [];
  for (const char of text) {
    const info = glyph(char.codePointAt(0) ?? 32, bold) ?? { width: 556, symbol: false };
    const width = (info.width * size) / 1000;
    const last = runs[runs.length - 1];
    if (last && last.symbol === info.symbol) {
      last.text += char;
      last.width += width;
    } else {
      runs.push({ text: char, symbol: info.symbol, width });
    }
  }
  return runs;
}

/** Ancho de un texto en puntos. */
export function textWidth(text: string, size: number, font: FontStyle = "regular"): number {
  const bold = isBold(font);
  let total = 0;
  for (const char of text) total += glyph(char.codePointAt(0) ?? 32, bold)?.width ?? 556;
  return (total * size) / 1000;
}

/**
 * Corta un texto en líneas que quepan en `maxWidth`. Respeta los saltos de
 * línea que haya escrito el usuario y parte las palabras más largas que la
 * línea entera.
 */
export function wrapText(text: string, maxWidth: number, size: number, font: FontStyle = "regular"): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    // El signo de tanto por ciento no se queda solo al empezar una línea
    const words = sanitizeText(paragraph).split(/ (?!%)/).filter(Boolean);
    let current = "";
    for (let word of words) {
      // Palabra más ancha que la línea: se parte por donde quepa
      while (textWidth(word, size, font) > maxWidth && word.length > 1) {
        let cut = word.length - 1;
        while (cut > 1 && textWidth(word.slice(0, cut), size, font) > maxWidth) cut -= 1;
        if (current) {
          lines.push(current);
          current = "";
        }
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const candidate = current ? `${current} ${word}` : word;
      if (textWidth(candidate, size, font) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    lines.push(current);
  }
  // Las líneas vacías del final no aportan nada
  while (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** Recorta un texto con puntos suspensivos para que quepa en `maxWidth`. */
export function truncateText(text: string, maxWidth: number, size: number, font: FontStyle = "regular"): string {
  if (textWidth(text, size, font) <= maxWidth) return text;
  const ellipsis = "…";
  let cut = text.length;
  while (cut > 0 && textWidth(text.slice(0, cut).trimEnd() + ellipsis, size, font) > maxWidth) cut -= 1;
  return cut > 0 ? text.slice(0, cut).trimEnd() + ellipsis : "";
}

/** Resultado de encajar un texto en una casilla. */
export interface FittedText {
  lines: string[];
  size: number;
  /** `true` si ni con la letra más pequeña ha cabido entero y se ha recortado. */
  truncated: boolean;
}

/**
 * Encaja un texto en una casilla de `width` × `height` puntos: primero al
 * tamaño de letra de la casilla; si no cabe, lo va reduciendo hasta
 * `minSize`; y si aun así no cabe, lo recorta con puntos suspensivos.
 */
export function fitText(
  text: string,
  box: { width: number; height: number },
  options: { size: number; minSize?: number; multiline?: boolean; font?: FontStyle; lineHeight?: number },
): FittedText {
  const font = options.font ?? "regular";
  const minSize = Math.min(options.minSize ?? 5, options.size);
  const lineHeight = options.lineHeight ?? 1.15;
  const clean = options.multiline ? text : sanitizeText(text);

  for (let size = options.size; size >= minSize - 1e-6; size -= 0.5) {
    if (options.multiline) {
      const lines = wrapText(clean, box.width, size, font);
      if (lines.length * size * lineHeight <= box.height + 1e-6 || lines.length === 1) {
        if (lines.every((line) => textWidth(line, size, font) <= box.width + 1e-6)) return { lines, size, truncated: false };
      }
    } else if (textWidth(clean, size, font) <= box.width) {
      return { lines: [clean], size, truncated: false };
    }
  }

  // No cabe ni con la letra mínima: se recorta
  if (options.multiline) {
    const maxLines = Math.max(1, Math.floor(box.height / (minSize * lineHeight)));
    const lines = wrapText(clean, box.width, minSize, font);
    const kept = lines.slice(0, maxLines);
    if (lines.length > maxLines) {
      kept[maxLines - 1] = truncateText(`${kept[maxLines - 1]} …`, box.width, minSize, font);
    }
    return { lines: kept, size: minSize, truncated: lines.length > maxLines };
  }
  return { lines: [truncateText(clean, box.width, minSize, font)], size: minSize, truncated: true };
}
