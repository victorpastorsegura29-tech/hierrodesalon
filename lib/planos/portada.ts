import type { BuildingAnalysis } from "./edificio";

export const previewPaths = {
  piso: "/modelos/piso-v2.bin",
  edificio: "/modelos/edificio-v2.bin",
} as const;
export type PreviewId = keyof typeof previewPaths;

// Las tres cuadrículas por planta ocupan mucho más como JSON. Se guardan
// seguidas, sin convertir cada celda a texto, y al final van los metadatos.
export function packPreview(id: PreviewId, building: BuildingAnalysis) {
  const grids: Uint8Array[] = [];
  const floors = building.floors.map(({ analysis, ...floor }) => {
    const { blocked, inside, roomIds, ...map } = analysis.floor;
    grids.push(blocked, inside, new Uint8Array(roomIds.buffer, roomIds.byteOffset, roomIds.byteLength));
    return { ...floor, analysis: { ...analysis, floor: map } };
  });
  const json = new TextEncoder().encode(JSON.stringify({ id, building: { ...building, floors } }));
  const size = grids.reduce((sum, grid) => sum + grid.length, 0);
  const bytes = new Uint8Array(size + json.length + 4);
  let offset = 0;
  for (const grid of grids) {
    bytes.set(grid, offset);
    offset += grid.length;
  }
  bytes.set(json, size);
  new DataView(bytes.buffer).setUint32(bytes.length - 4, size);
  return bytes;
}

export function unpackPreview(id: PreviewId, buffer: ArrayBuffer): BuildingAnalysis {
  const end = buffer.byteLength - 4;
  const size = new DataView(buffer).getUint32(end);
  const data = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, size, end - size)));
  if (data.id !== id) throw new Error("Ejemplo incorrecto");
  const building: BuildingAnalysis = data.building;
  let offset = 0;
  for (const { analysis: { floor } } of building.floors) {
    const count = floor.grid.nx * floor.grid.ny;
    floor.blocked = new Uint8Array(buffer, offset, count);
    floor.inside = new Uint8Array(buffer, offset + count, count);
    floor.roomIds = new Int16Array(buffer, offset + 2 * count, count);
    offset += 4 * count;
  }
  if (!offset || offset !== size) throw new Error("Cuadrícula incompleta");
  return building;
}
