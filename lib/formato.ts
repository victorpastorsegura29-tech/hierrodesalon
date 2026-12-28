// Lectura y escritura de números en formato español.
// Regla del proyecto: se calcula con precisión completa y solo se redondea al mostrar.

const LOCALE = "es-ES";

// Crear un Intl.NumberFormat cuesta mucho más que usarlo (en un móvil se nota
// al cargar páginas con muchos números y al escribir en las calculadoras):
// se crea uno por cada combinación de decimales y se reutiliza. El texto que
// sale es el mismo.
const fixedFormats = new Map<number, Intl.NumberFormat>();
const compactFormats = new Map<number, Intl.NumberFormat>();

function cached(cache: Map<number, Intl.NumberFormat>, decimals: number, minimum: number): Intl.NumberFormat {
  let format = cache.get(decimals);
  if (!format) {
    format = new Intl.NumberFormat(LOCALE, {
      minimumFractionDigits: minimum,
      maximumFractionDigits: decimals,
      useGrouping: "always",
    });
    cache.set(decimals, format);
  }
  return format;
}

/**
 * Convierte lo que escribe el usuario en un número.
 * Acepta coma y punto como separador decimal ("2,5" y "2.5" valen lo mismo)
 * e ignora los espacios. Devuelve `null` si el texto está vacío o no es un número.
 *
 * "1.500" se lee como 1,5 para que el punto del teclado numérico del móvil
 * funcione siempre como decimal (`thousandsNotice` avisa de ello). Los puntos
 * solo son de miles cuando no puede ser otra cosa: "1.500,00" y "1.500.000".
 */
export function parseDecimal(raw: string): number | null {
  const typed = raw.replace(/\s/g, "");
  const thousands = /^-?[1-9]\d{0,2}(\.\d{3})+,\d*$/.test(typed) || /^-?[1-9]\d{0,2}(\.\d{3}){2,}$/.test(typed);
  const text = (thousands ? typed.replaceAll(".", "") : typed).replace(",", ".");
  if (text === "" || text === "." || text === "-") return null;
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/**
 * Aviso para quien escribe «1.500» queriendo decir mil quinientos: se lee como
 * 1,5. `null` si lo escrito no se presta a confusión.
 */
export function thousandsNotice(raw: string): string | null {
  const typed = raw.replace(/\s/g, "");
  if (!/^-?[1-9]\d{0,2}\.\d{3}$/.test(typed)) return null;
  return `«${typed}» se lee como ${formatCompact(Number(typed))}: el punto separa los decimales. Si querías poner ${formatNumber(Number(typed) * 1000, 0)}, escribe ${typed.replace(".", "")}.`;
}

/**
 * Escribe un número con decimales fijos y coma decimal: 2.3567 → "2,36".
 * El separador de miles se pone siempre, también en números de 4 cifras
 * (3000 → "3.000"), que es lo habitual en documentación técnica.
 */
export function formatNumber(value: number, decimals = 2): string {
  return cached(fixedFormats, decimals, decimals).format(value);
}

/**
 * Escribe un número sin ceros de relleno: 2.5 → "2,5", 25 → "25".
 * Útil para repetir los datos de entrada en el paso a paso.
 */
export function formatCompact(value: number, maxDecimals = 3): string {
  return cached(compactFormats, maxDecimals, 0).format(value);
}

/** Escribe un precio en euros: 9.9 → "9,90 €", 99 → "99 €", 0 → "0 €". */
export function formatPrice(value: number): string {
  const decimals = Number.isInteger(value) ? 0 : 2;
  return `${formatNumber(value, decimals)} €`;
}
