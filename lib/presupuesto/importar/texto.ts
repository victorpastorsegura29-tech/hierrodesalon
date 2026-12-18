// Pasar a texto los bytes de un archivo de tarifa. Los BC3 vienen casi siempre
// en el juego de caracteres de Windows (ANSI, windows-1252), aunque la norma
// FIEBDC-3 dice que, si el registro ~V no indica otro, es el 850 de MS-DOS; y
// algunos programas ya escriben UTF-8. Los CSV pueden venir en UTF-8 (con o
// sin BOM) o en windows-1252 si salen de un Excel en español.

// Caracteres 0x80-0xFF de las páginas de códigos 850 y 437 de MS-DOS.
const CP850_HIGH =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00AD±‗¾¶§÷¸°¨·¹³²■\u00A0";
const CP437_HIGH =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00A0";

export type Charset = "utf-8" | "windows-1252" | "cp850" | "cp437";

function decodeDos(bytes: Uint8Array, table: string): string {
  let text = "";
  const chunk: string[] = [];
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index];
    chunk.push(byte < 0x80 ? String.fromCharCode(byte) : table[byte - 0x80]);
    if (chunk.length >= 8192) {
      text += chunk.join("");
      chunk.length = 0;
    }
  }
  return text + chunk.join("");
}

export function decodeAs(bytes: Uint8Array, charset: Charset): string {
  if (charset === "cp850") return decodeDos(bytes, CP850_HIGH);
  if (charset === "cp437") return decodeDos(bytes, CP437_HIGH);
  const start = charset === "utf-8" && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  return new TextDecoder(charset).decode(bytes.subarray(start));
}

/** ¿Son UTF-8 válido? (Un archivo solo con letras sin tilde también lo es, y da igual cómo se lea.) */
function isUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** Letras de un texto en español frente a símbolos raros: cuanto más alto, más pinta de bien leído. */
function spanishScore(text: string): number {
  let score = 0;
  for (const char of text) {
    if ("áéíóúñÁÉÍÓÚÑüÜ¿¡ºª€²".includes(char)) score += 1;
    else if (/[\u2500-\u25ff\u0080-\u009f]/.test(char)) score -= 2;
  }
  return score;
}

/**
 * Texto de un archivo: con BOM o UTF-8 válido, en UTF-8; si no, el juego que
 * se pida (`hint`) o, sin pista, el que deje un texto en español más limpio
 * entre windows-1252 y 850.
 */
export function decodeBytes(bytes: Uint8Array, hint: Charset | null = null): { text: string; charset: Charset } {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { text: new TextDecoder("utf-16le").decode(bytes.subarray(2)), charset: "utf-8" };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { text: new TextDecoder("utf-16be").decode(bytes.subarray(2)), charset: "utf-8" };
  if (isUtf8(bytes)) return { text: decodeAs(bytes, "utf-8"), charset: "utf-8" };
  if (hint && hint !== "utf-8") return { text: decodeAs(bytes, hint), charset: hint };
  const ansi = decodeAs(bytes, "windows-1252");
  const dos = decodeAs(bytes, "cp850");
  return spanishScore(dos) > spanishScore(ansi) ? { text: dos, charset: "cp850" } : { text: ansi, charset: "windows-1252" };
}
