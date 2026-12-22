import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { crc32, createZip } from "@/lib/zip";

const text = (value: string) => new TextEncoder().encode(value);

describe("zip sin librerías", () => {
  it("la suma de control es la del estándar", () => {
    expect(crc32(text("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it("otro programa lo abre y saca lo mismo, con acentos en el nombre y archivos vacíos", async () => {
    const binary = Uint8Array.from({ length: 70_000 }, (_, index) => (index * 7) % 256);
    const files = [
      { name: "memoria-tecnica.pdf", bytes: binary },
      { name: "año.txt", bytes: text("Ω y ñ") },
      { name: "vacio.txt", bytes: new Uint8Array() },
    ];
    const folder = mkdtempSync(join(tmpdir(), "zip-"));
    try {
      const path = join(folder, "obra.zip");
      writeFileSync(path, new Uint8Array(await createZip(files, new Date(2026, 11, 22, 10, 30, 8)).arrayBuffer()));
      // testzip() repasa las sumas de control; devuelve None si están bien
      const script = "import zipfile,sys,json;z=zipfile.ZipFile(sys.argv[1]);print(json.dumps([z.testzip(),[[i.filename,i.file_size,list(i.date_time)] for i in z.infolist()],z.read('año.txt').decode()]))";
      const [bad, entries, note] = JSON.parse(execFileSync("python3", ["-I", "-c", script, path], { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf8" } }));
      expect(bad).toBeNull();
      expect(entries).toEqual(files.map((file) => [file.name, file.bytes.length, [2026, 12, 22, 10, 30, 8]]));
      expect(note).toBe("Ω y ñ");
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
