// Referencia catastral: 20 caracteres para un inmueble o 14 para la finca
// entera. Las dos últimas letras de las 20 son de control: salen de las otras
// 18, así que una errata al copiarla se ve sin preguntar a nadie.

/** Letras de control por el resto de dividir entre 23. */
const CONTROL_LETTERS = "MQWERTYUIOPASDFGHJKLBZX";
/** Peso de cada posición. */
const WEIGHTS = [13, 15, 12, 5, 4, 17, 9, 21, 3, 7, 1] as const;
/** Abecedario español: la Ñ cuenta, y por eso la O vale 16 y la Z 27. */
const ALPHABET = "ABCDEFGHIJKLMNÑOPQRSTUVWXYZ";

/** Referencia como la escribe el Catastro: mayúsculas, sin espacios, guiones ni puntos. */
export function cleanReference(text: string): string {
  return text.toLocaleUpperCase("es").replace(/[^0-9A-ZÑ]/g, "");
}

function controlLetter(eleven: string): string {
  const sum = [...eleven].reduce((total, character, index) => {
    const value = /\d/.test(character) ? Number(character) : ALPHABET.indexOf(character) + 1;
    return total + value * WEIGHTS[index];
  }, 0);
  return CONTROL_LETTERS[sum % CONTROL_LETTERS.length];
}

/** Las dos letras de control que corresponden a las 18 primeras posiciones. */
export function controlLetters(reference: string): string {
  const position = reference.slice(14, 18);
  return controlLetter(reference.slice(0, 7) + position) + controlLetter(reference.slice(7, 14) + position);
}

export type ReferenceCheck =
  | { ok: true; reference: string }
  | { ok: false; reason: "empty" | "length" | "control"; length: number };

/** Comprueba la longitud y, si es la de un inmueble, las letras de control. */
export function checkReference(text: string): ReferenceCheck {
  const reference = cleanReference(text);
  if (reference === "") return { ok: false, reason: "empty", length: 0 };
  if (reference.length !== 14 && reference.length !== 20) return { ok: false, reason: "length", length: reference.length };
  if (reference.length === 20 && controlLetters(reference) !== reference.slice(18)) return { ok: false, reason: "control", length: 20 };
  return { ok: true, reference };
}

/** Qué decirle a quien la escribe, o `null` si está bien o vacía. */
export function referenceProblem(text: string): string | null {
  const check = checkReference(text);
  if (check.ok || check.reason === "empty") return null;
  if (check.reason === "control") return "Las dos letras finales no cuadran con el resto: revisa si hay algún carácter cambiado.";
  return `Tiene ${check.length} ${check.length === 1 ? "carácter" : "caracteres"}, y son 20 para un inmueble o 14 para la finca entera.`;
}

/**
 * Aviso junto a la casilla de la memoria. Solo cuando está claro que hay una
 * errata: ni mientras se escribe ni con las de Navarra o el País Vasco, que
 * son más cortas y de otra forma.
 */
export function referenceHint(text: string): string | undefined {
  const check = checkReference(text);
  return !check.ok && check.length >= 20 ? (referenceProblem(text) ?? undefined) : undefined;
}
