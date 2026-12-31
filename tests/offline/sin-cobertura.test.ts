import { describe, expect, it } from "vitest";
import { buildDocuments, templateFiles } from "@/lib/documentos/documentos";
import { exampleDossier } from "@/lib/documentos/expediente";
import type { Dossier } from "@/lib/documentos/tipos";
import { FORM_FINGERPRINT_LENGTH, formFingerprints } from "@/lib/offline/huellas-impresos";
import { offlineAssets, offlineForms } from "@/lib/offline/paginas";
import { buildServiceWorker } from "@/lib/offline/service-worker";

const REGIONS: Dossier["region"][] = ["valencia", "andalucia", "madrid", "cataluna", "baleares", "aragon", "asturias", "galicia", "canarias", "castilla-la-mancha", "euskadi", "navarra", "cantabria", "murcia", "la-rioja", "extremadura", "ceuta", "melilla", "general"];

/** Lo que el service worker lleva dentro como CONFIG. */
function configOf(code: string): { assets: string[]; forms: Record<string, string>; formBytes: number } {
  const match = code.match(/^const CONFIG = (.*);$/m);
  if (!match) throw new Error("sin CONFIG");
  return JSON.parse(match[1]);
}

describe("descarga para usar sin cobertura", () => {
  const fingerprints = formFingerprints();
  const code = buildServiceWorker("20261219000000", fingerprints);
  const config = configOf(code);

  it("el service worker es JavaScript válido", () => {
    // Solo se compila, no se ejecuta (usa self, caches...).
    expect(() => new Function(code)).not.toThrow();
  });

  it("al instalarse no descarga ningún impreso", () => {
    expect(offlineAssets().filter((path) => path.startsWith("/impresos/"))).toEqual([]);
    expect(config.assets.filter((path) => path.startsWith("/impresos/"))).toEqual([]);
  });

  it("lleva la huella de cada impreso y lo que pesan entre todos", () => {
    expect(Object.keys(config.forms).sort()).toEqual([...offlineForms()].sort());
    for (const fingerprint of Object.values(config.forms)) expect(fingerprint).toMatch(new RegExp(`^[0-9a-f]{${FORM_FINGERPRINT_LENGTH}}$`));
    expect(config.formBytes).toBe(fingerprints.totalBytes);
    // Unos 9 MB hoy: si pasa de 20 MB, hay que mirar qué se ha colado.
    expect(config.formBytes).toBeGreaterThan(1_000_000);
    expect(config.formBytes).toBeLessThan(20_000_000);
  });

  it("los impresos que usa cada comunidad están en la lista que conoce el service worker", () => {
    const known = new Set(offlineForms());
    for (const region of REGIONS) {
      for (const name of ["dwelling", "premises"] as const) {
        const files = templateFiles(buildDocuments({ ...exampleDossier(name, "2026-12-19"), region }));
        if (region === "general") expect(files).toEqual([]);
        else expect(files.length, region).toBeGreaterThan(0);
        for (const file of files) expect(known.has(file), `${region}: ${file}`).toBe(true);
      }
    }
  });
});
