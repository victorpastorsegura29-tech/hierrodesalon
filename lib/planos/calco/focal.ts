// La distancia focal que apunta el móvil en cada foto (datos EXIF del JPEG).
// Con ella se deshace mejor la inclinación al enderezar. Solo se lee en el
// dispositivo, y no se guarda.

const EXIF_POINTER = 0x8769;
/** Focal equivalente en una cámara de carrete de 35 mm. */
const FOCAL_35 = 0xa405;
/** Diagonal de ese carrete, en milímetros. */
const FILM_DIAGONAL = 43.27;

/** Focal en tantos por uno del lado largo de la foto, o `null` si no viene. */
export function focalOf(bytes: ArrayBuffer, width: number, height: number): number | null {
  const view = new DataView(bytes);
  try {
    const equivalent = exifFocal(view);
    if (!equivalent) return null;
    return ((equivalent / FILM_DIAGONAL) * Math.hypot(width, height)) / Math.max(width, height);
  } catch {
    // Datos cortados o mal escritos: como si no los hubiera.
    return null;
  }
}

function exifFocal(view: DataView): number | null {
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
  let at = 2;
  while (at + 4 <= view.byteLength) {
    const marker = view.getUint16(at);
    // Aquí empieza la imagen: ya no hay más datos.
    if (marker === 0xffda || (marker & 0xff00) !== 0xff00) return null;
    const length = view.getUint16(at + 2);
    if (marker === 0xffe1 && view.getUint32(at + 4) === 0x45786966) return tiffFocal(view, at + 10);
    at += 2 + length;
  }
  return null;
}

function tiffFocal(view: DataView, start: number): number | null {
  const little = view.getUint16(start) === 0x4949;
  const find = (directory: number, tag: number): number | null => {
    const count = view.getUint16(start + directory, little);
    for (let index = 0; index < count; index++) {
      const entry = start + directory + 2 + index * 12;
      if (view.getUint16(entry, little) === tag) return entry;
    }
    return null;
  };
  const pointer = find(view.getUint32(start + 4, little), EXIF_POINTER);
  if (pointer === null) return null;
  const entry = find(view.getUint32(pointer + 8, little), FOCAL_35);
  return entry === null ? null : view.getUint16(entry + 8, little);
}
