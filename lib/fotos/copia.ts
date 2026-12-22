// Las fotos de partes y actas dentro de la copia de seguridad del dispositivo
// (ver lib/dispositivo/copia.ts). Van en base64 porque la copia es un archivo
// de texto. El archivo se monta a trozos: con muchas fotos, un solo texto con
// todo no cabría en la memoria de un móvil.

import { z } from "zod";
import { eachPhoto, getPhotos, putPhoto, type StoredPhoto } from "./almacen";

/** Lo que como mucho ocupan las fotos de una copia. Con más, un móvil no podría volver a leerla. */
export const MAX_BACKUP_PHOTO_BYTES = 120 * 1024 * 1024;

const backupPhotoSchema = z.object({
  id: z.string().min(1).max(60),
  owner: z.enum(["parte", "acta"]),
  ownerId: z.string().min(1).max(80),
  width: z.number().int().positive().max(20_000),
  height: z.number().int().positive().max(20_000),
  createdAt: z.string().max(40).catch(""),
  /** Imagen JPEG en base64. */
  jpeg: z.string().min(1).max(20_000_000),
});
export type BackupPhoto = z.infer<typeof backupPhotoSchema>;

export function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let text = "";
  // A trozos: pasar miles de argumentos de una vez desborda la pila
  for (let start = 0; start < view.length; start += 0x8000) text += String.fromCharCode(...view.subarray(start, start + 0x8000));
  return btoa(text);
}

/** Los bytes de la imagen; null si no es base64 o no es un JPEG. */
export function jpegFromBase64(text: string): ArrayBuffer | null {
  let raw: string;
  try {
    raw = atob(text);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? bytes.buffer : null;
}

/** Qué fotos entran en la copia si no caben todas: las más recientes. */
export function photosThatFit(photos: ReadonlyArray<{ id: string; size: number; createdAt: string }>, max = MAX_BACKUP_PHOTO_BYTES): Set<string> {
  const chosen = new Set<string>();
  let total = 0;
  for (const photo of [...photos].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))) {
    if (total + photo.size > max) break;
    total += photo.size;
    chosen.add(photo.id);
  }
  return chosen;
}

/**
 * El archivo de la copia con las fotos dentro. `text` es la copia ya escrita
 * (un objeto JSON sin fotos). Devuelve también cuántas no han cabido.
 */
export async function withPhotos(text: string): Promise<{ parts: BlobPart[]; included: number; left: number }> {
  const sizes: Array<{ id: string; size: number; createdAt: string }> = [];
  await eachPhoto((photo) => sizes.push({ id: photo.id, size: photo.bytes.byteLength, createdAt: photo.createdAt }));
  const chosen = photosThatFit(sizes);
  if (chosen.size === 0) return { parts: [text], included: 0, left: sizes.length };
  const parts: BlobPart[] = [text.slice(0, text.lastIndexOf("}")), ',"photos":['];
  let included = 0;
  await eachPhoto((photo) => {
    if (!chosen.has(photo.id)) return;
    const item: BackupPhoto = { id: photo.id, owner: photo.owner, ownerId: photo.ownerId, width: photo.width, height: photo.height, createdAt: photo.createdAt, jpeg: toBase64(photo.bytes) };
    // Un Blob por foto: el navegador puede sacarlo de la memoria
    parts.push(new Blob([(included > 0 ? "," : "") + JSON.stringify(item)]));
    included += 1;
  });
  parts.push("]}");
  return { parts, included, left: sizes.length - included };
}

/** Las fotos de una copia, sin las que no se entienden. */
export function readBackupPhotos(value: unknown): BackupPhoto[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const parsed = backupPhotoSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/**
 * Guarda en este dispositivo las fotos de la copia que faltan y cuyo parte o
 * acta está aquí. `stopped`: no han cabido todas.
 */
export async function restorePhotos(photos: ReadonlyArray<BackupPhoto>, owners: ReadonlySet<string>): Promise<{ added: number; stopped: boolean }> {
  const wanted = photos.filter((photo) => owners.has(photo.ownerId));
  let added = 0;
  try {
    const known = await getPhotos(wanted.map((photo) => photo.id));
    for (const { jpeg, ...photo } of wanted) {
      if (known.has(photo.id)) continue;
      const bytes = jpegFromBase64(jpeg);
      if (!bytes) continue;
      await putPhoto({ ...photo, bytes } satisfies StoredPhoto);
      added += 1;
    }
  } catch {
    return { added, stopped: true };
  }
  return { added, stopped: false };
}
