import { describe, expect, it } from "vitest";
import { DOWNLOADED_STORAGE_KEY, identityFields, MAX_REMEMBERED, needsConfirmation, rememberDownload, wasDownloaded } from "@/lib/documentos/descargas";
import { emptyDossier, exampleDossier } from "@/lib/documentos/expediente";

class MemoryStorage {
  data = new Map<string, string>();
  full = false;
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.full) throw new DOMException("lleno", "QuotaExceededError");
    this.data.set(key, value);
  }
}

const key = (n: number) => n.toString(16).padStart(64, "0");

describe("obras ya descargadas en este dispositivo", () => {
  it("se apuntan por cuenta y no se mezclan entre cuentas", () => {
    const storage = new MemoryStorage();
    expect(wasDownloaded(storage, "ana", key(1))).toBe(false);
    rememberDownload(storage, "ana", key(1));
    expect(wasDownloaded(storage, "ana", key(1))).toBe(true);
    expect(wasDownloaded(storage, "luis", key(1))).toBe(false);
  });

  it("guarda solo huellas, nunca los datos de la obra", () => {
    const storage = new MemoryStorage();
    rememberDownload(storage, "ana", key(7));
    expect(storage.getItem(DOWNLOADED_STORAGE_KEY)).toBe(JSON.stringify({ ana: [key(7)] }));
  });

  it("se queda con las más recientes y no repite", () => {
    const storage = new MemoryStorage();
    for (let n = 0; n < MAX_REMEMBERED + 5; n++) rememberDownload(storage, "ana", key(n));
    rememberDownload(storage, "ana", key(10));
    const kept = JSON.parse(storage.getItem(DOWNLOADED_STORAGE_KEY) ?? "{}").ana as string[];
    expect(kept).toHaveLength(MAX_REMEMBERED);
    expect(kept[0]).toBe(key(10));
    expect(new Set(kept).size).toBe(kept.length);
    expect(wasDownloaded(storage, "ana", key(0))).toBe(false);
    expect(wasDownloaded(storage, "ana", key(MAX_REMEMBERED + 4))).toBe(true);
  });

  it("aguanta datos rotos y un dispositivo lleno", () => {
    const storage = new MemoryStorage();
    storage.setItem(DOWNLOADED_STORAGE_KEY, "{roto");
    expect(wasDownloaded(storage, "ana", key(1))).toBe(false);
    storage.setItem(DOWNLOADED_STORAGE_KEY, JSON.stringify({ ana: ["no-es-huella", 3, key(2)] }));
    expect(wasDownloaded(storage, "ana", key(2))).toBe(true);
    expect(wasDownloaded(storage, "ana", "no-es-huella")).toBe(false);
    storage.full = true;
    expect(() => rememberDownload(storage, "ana", key(3))).not.toThrow();
  });
});

describe("cuándo se pide confirmar antes de gastar un documento", () => {
  const base = { limitsOn: true, example: false, signedIn: true, pro: false, known: false };

  it("solo con una obra nueva de una cuenta que paga por obra", () => {
    expect(needsConfirmation(base)).toBe(true);
    expect(needsConfirmation({ ...base, limitsOn: false })).toBe(false);
    expect(needsConfirmation({ ...base, example: true })).toBe(false);
    expect(needsConfirmation({ ...base, signedIn: false })).toBe(false);
    expect(needsConfirmation({ ...base, pro: true })).toBe(false);
    expect(needsConfirmation({ ...base, known: true })).toBe(false);
  });
});

describe("datos con los que se reconoce la obra", () => {
  it("enseña NIF, dirección y código postal, sin espacios de sobra", () => {
    const dossier = exampleDossier("dwelling", "2026-12-22");
    dossier.holder.idNumber = " 12345678Z ";
    const { fields, empty } = identityFields(dossier);
    expect(fields.map((field) => field.label)).toEqual(["NIF del titular", "Dirección de la instalación", "Código postal"]);
    expect(fields[0].value).toBe("12345678Z");
    expect(empty).toBe(false);
  });

  it("avisa cuando no hay ninguno (cada cambio sería otra obra)", () => {
    expect(identityFields(emptyDossier("2026-12-22")).empty).toBe(true);
  });
});
