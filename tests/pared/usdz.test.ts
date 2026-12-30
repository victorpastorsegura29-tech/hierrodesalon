import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { pieceMeshes } from "@/app/ver-en-la-pared/piezas";
import { DEFAULT_CHOICE } from "@/lib/pared/catalogo";
import { encodePng, storeZlib } from "@/lib/pared/png";
import { buildUsdz, usdScene } from "@/lib/pared/usdz";

const meshes = await pieceMeshes({ ...DEFAULT_CHOICE, items: ["socket", "tv"] }, () => {
  throw new Error("Aquí no hay cuadros");
});

/** Archivos del zip leídos de sus cabeceras: nombre, si va comprimido y dónde empieza. */
function entries(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const result: Array<{ name: string; method: number; start: number; size: number }> = [];
  for (let at = 0; view.getUint32(at, true) === 0x04034b50; ) {
    const [size, nameLength, extraLength] = [view.getUint32(at + 18, true), view.getUint16(at + 26, true), view.getUint16(at + 28, true)];
    const start = at + 30 + nameLength + extraLength;
    result.push({ name: new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength)), method: view.getUint16(at + 8, true), start, size });
    at = start + size;
  }
  return result;
}

describe("archivo para el iPhone", () => {
  it("va sin comprimir, con la escena la primera, cada dibujo una vez y todo en múltiplos de 64", async () => {
    const blob = buildUsdz(meshes);
    expect(blob.type).toBe("model/vnd.usdz+zip");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const files = entries(bytes);
    const pictures = new Set(meshes.flatMap(({ picture }) => picture?.name ?? []));
    expect(files[0].name).toBe("modelo.usda");
    expect(files.slice(1).map(({ name }) => name).sort()).toEqual([...pictures].map((name) => `dibujos/${name}.png`).sort());
    for (const file of files) expect([file.method, file.start % 64]).toEqual([0, 0]);
    for (const { name, start, size } of files.slice(1)) {
      const picture = meshes.find((mesh) => `dibujos/${mesh.picture?.name}.png` === name)!.picture!;
      expect(Buffer.from(bytes.subarray(start, start + size)).equals(Buffer.from(picture.png))).toBe(true);
    }
  });

  it("se cuelga de una pared, en metros y derecho", () => {
    const scene = usdScene(meshes);
    expect(scene).toContain("metersPerUnit = 1\n");
    expect(scene).toContain('upAxis = "Y"');
    expect(scene).toContain('preliminary:planeAnchoring:alignment = "vertical"');
    expect(scene).toContain("matrix4d xformOp:transform = ((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1))");
    // Ni un número roto, y cada pieza con su material.
    expect(scene).not.toMatch(/NaN|Infinity|undefined|e-\d/);
    expect(scene.match(/def Mesh /g)?.length).toBe(meshes.length);
    expect(scene.match(/def Material /g)?.length).toBe(meshes.length);
    for (const [open, close] of ["{}", "()", "[]"]) expect(scene.split(open).length).toBe(scene.split(close).length);
  });
});

describe("dibujos PNG", () => {
  it("se leen igual que se escribieron, con compresor o sin él", async () => {
    const [width, height] = [5, 3];
    const pixels = Uint8Array.from({ length: width * height * 4 }, (_, at) => (at * 37) % 256);
    const png = await encodePng(width, height, pixels);
    const view = new DataView(png.buffer);
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect([view.getUint32(16), view.getUint32(20), png[24], png[25]]).toEqual([width, height, 8, 6]);
    const long = view.getUint32(33);
    const rows = inflateSync(png.subarray(41, 41 + long));
    for (let row = 0; row < height; row++) {
      expect(rows[row * (width * 4 + 1)]).toBe(0);
      expect([...rows.subarray(row * (width * 4 + 1) + 1, (row + 1) * (width * 4 + 1))]).toEqual([...pixels.subarray(row * width * 4, (row + 1) * width * 4)]);
    }
    const big = Uint8Array.from({ length: 70_000 }, (_, at) => at % 251);
    expect(Buffer.from(inflateSync(storeZlib(big))).equals(Buffer.from(big))).toBe(true);
    await expect(encodePng(2, 2, new Uint8Array(3))).rejects.toThrow(RangeError);
  });
});
