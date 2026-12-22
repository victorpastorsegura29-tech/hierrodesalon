// Lectura de las listas guardadas en este dispositivo (partes, actas).
//
// Se lee cada elemento por separado: si uno está mal, se salta ese y no se
// pierden los demás. Y los textos demasiado largos se recortan en vez de dar
// el elemento por malo (pegar una parrafada no puede borrar un parte).

import { z } from "zod";

/** Texto de hasta `max` letras: lo que pasa se corta. Vacío si no está. */
export const shortText = (max: number) =>
  z
    .string()
    .default("")
    .transform((value) => (value.length > max ? value.slice(0, max) : value));

/** Lista de hasta `max` elementos: los que pasan se quitan. */
export const shortList = <T extends z.ZodType>(item: T, max: number) => z.array(item).transform((list) => (list.length > max ? list.slice(0, max) : list));

/**
 * Lee una lista guardada como texto JSON; lo que no vale se salta. No hay un
 * máximo: lo que se dejara de leer se perdería al volver a guardar. El límite
 * lo pone el sitio del dispositivo, y al llenarse se avisa (ver guardar.ts).
 */
export function parseItems<T extends z.ZodType>(raw: string | null, schema: T): Array<z.output<T>> {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    const items: Array<z.output<T>> = [];
    for (const item of value) {
      const parsed = schema.safeParse(item);
      if (parsed.success) items.push(parsed.data);
    }
    return items;
  } catch {
    return [];
  }
}
