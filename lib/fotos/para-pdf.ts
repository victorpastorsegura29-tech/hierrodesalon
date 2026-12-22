// Las fotos de un parte o de un acta, listas para su PDF.

import { getPhotos } from "./almacen";
import type { Photo } from "./fotos";
import type { PdfPhoto } from "./pdf";

/** Las que están en este dispositivo, en su orden. Las que no están (se hicieron en otro) no salen. */
export async function photosForPdf(photos: ReadonlyArray<Photo>): Promise<PdfPhoto[]> {
  if (photos.length === 0) return [];
  const stored = await getPhotos(photos.map((photo) => photo.id));
  return photos.flatMap((photo) => {
    const found = stored.get(photo.id);
    return found ? [{ bytes: found.bytes, caption: photo.caption }] : [];
  });
}
