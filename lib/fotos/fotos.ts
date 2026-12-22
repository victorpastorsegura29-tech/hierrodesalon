// Fotos de un parte de trabajo o de un acta de pruebas.
//
// El parte (o el acta) guarda solo la ficha de cada foto: su clave, su pie y
// su tamaño. La imagen se queda en este dispositivo, en IndexedDB (ver
// almacen.ts): pesa demasiado para la cuenta y para localStorage. Por eso, un
// parte abierto en otro dispositivo sabe que tiene fotos, pero no las tiene.
// Aquí no hay interfaz ni almacén.

import { z } from "zod";
import { shortText } from "@/lib/dispositivo/lista";

export const MAX_PHOTOS = 8;
export const MAX_CAPTION = 120;

export const photoSchema = z.object({
  id: z.string().min(1).max(60),
  /** Pie de foto: «Antes», «Cuadro terminado»... */
  caption: shortText(MAX_CAPTION),
  width: z.number().int().positive().max(20_000),
  height: z.number().int().positive().max(20_000),
});
export type Photo = z.infer<typeof photoSchema>;

/** Lista de fotos de un elemento guardado: si llega mal, se queda sin fotos, pero el elemento no se pierde. */
export const photosSchema = z
  .array(photoSchema)
  .default([])
  .catch([])
  .transform((list) => list.slice(0, MAX_PHOTOS));

/** Pies de foto habituales, para elegirlos en vez de escribirlos. */
export const CAPTION_SUGGESTIONS = ["Antes", "Después", "Cuadro terminado", "Pantalla del medidor", "Contador", "Toma de tierra", "Avería"];

/** Lado mayor de la foto guardada, en puntos, y calidad del JPEG: se lee bien la pantalla de un medidor y pesa unos 300 kB. */
export const PHOTO_MAX_SIDE = 1600;
export const PHOTO_QUALITY = 0.72;

export function newPhotoId(): string {
  return `foto-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Tamaño de la foto reducida: cabe en un cuadrado de `max` puntos sin deformarse y nunca se agranda. */
export function fitPhoto(width: number, height: number, max = PHOTO_MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
