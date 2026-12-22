// Hace un archivo .zip en el navegador, sin librerías. Los archivos van tal
// cual, sin comprimir: casi todo son PDF, que ya van comprimidos por dentro.

export interface ZipFile {
  /** Nombre dentro del zip, sin carpetas. */
  name: string;
  bytes: Uint8Array;
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  return crc >>> 0;
});

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ byte) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

/** Lo más grande que cabe sin la extensión ZIP64, que no todos los programas leen. */
const MAX_BYTES = 0xffffffff;

/** Fecha y hora en el formato de MS-DOS que usa el zip (hora local, de dos en dos segundos). */
function dosDate(date: Date): { time: number; day: number } {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day: (Math.max(0, date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

export function createZip(files: ReadonlyArray<ZipFile>, date: Date = new Date()): Blob {
  const { time, day } = dosDate(date);
  const encoder = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.bytes);
    // Lo común de la cabecera del archivo y de su entrada en el directorio
    const common = new Uint8Array(26);
    const view = new DataView(common.buffer);
    view.setUint16(0, 20, true); // versión 2.0
    view.setUint16(2, 0x0800, true); // nombres en UTF-8
    view.setUint16(4, 0, true); // sin comprimir
    view.setUint16(6, time, true);
    view.setUint16(8, day, true);
    view.setUint32(10, crc, true);
    view.setUint32(14, file.bytes.length, true);
    view.setUint32(18, file.bytes.length, true);
    view.setUint16(22, name.length, true);

    const local = new Uint8Array(30 + name.length);
    new DataView(local.buffer).setUint32(0, 0x04034b50, true);
    local.set(common, 4);
    local.set(name, 30);

    const entry = new Uint8Array(46 + name.length);
    const entryView = new DataView(entry.buffer);
    entryView.setUint32(0, 0x02014b50, true);
    entryView.setUint16(4, 20, true);
    entry.set(common, 6);
    entryView.setUint32(42, offset, true);
    entry.set(name, 46);

    parts.push(local, file.bytes.slice());
    directory.push(entry);
    offset += local.length + file.bytes.length;
  }
  const directorySize = directory.reduce((sum, entry) => sum + entry.length, 0);
  if (offset + directorySize > MAX_BYTES || files.length > 0xffff) throw new RangeError("Demasiado grande para un zip");
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, directorySize, true);
  endView.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end], { type: "application/zip" });
}
