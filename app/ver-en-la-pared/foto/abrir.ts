// La foto de la pared, lista para poner piezas encima: con qué cámara se hizo y
// cómo están las paredes que se ven. Todo pasa en el dispositivo.

import { openPhoto, type OpenImage } from "@/app/planos/dibujar/calcar/abrir-imagen";
import { shrinkToGray, type Gray } from "@/lib/planos/calco/imagen";
import { findLines, readRoom, type RoomLook } from "@/lib/pared/lineas";
import { lensOf, type Lens } from "@/lib/pared/plano";

export { OpenImageError } from "@/app/planos/dibujar/calcar/abrir-imagen";

/** Lado largo de la foto con la que se trabaja y de la copia en la que se buscan las líneas, en puntos. */
const PHOTO_SIDE = 3200;
const LINES_SIDE = 800;

export interface WallPhoto {
  image: OpenImage;
  lens: Lens;
  /** La foto en pequeño y en gris. */
  gray: Gray;
  room: RoomLook;
}

export async function openWallPhoto(file: Blob): Promise<WallPhoto> {
  const image = await openPhoto(file, PHOTO_SIDE);
  const { picture, focal } = image;
  const gray = shrinkToGray(picture, LINES_SIDE);
  return { image, gray, lens: lensOf(picture.width, picture.height, focal), room: readRoom(findLines(gray), lensOf(gray.width, gray.height, focal)) };
}
