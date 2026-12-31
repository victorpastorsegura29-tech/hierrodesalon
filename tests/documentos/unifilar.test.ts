// El unifilar cuando el suministro no es el de una vivienda suelta: con línea
// general, con diferencial general y con (o sin) protector contra sobretensiones.

import { describe, expect, it } from "vitest";
import { calculateDossier } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { exampleDossier, newRcd } from "@/lib/documentos/expediente";
import type { DocFile, PageItem } from "@/lib/documentos/pagina";
import type { Dossier, RegionCode } from "@/lib/documentos/tipos";
import { drawUnifilar } from "@/lib/documentos/unifilar";

const DATE = "2026-12-14";
const REGIONS: RegionCode[] = ["valencia", "andalucia", "madrid", "cataluna", "baleares", "aragon", "asturias", "galicia", "canarias", "castilla-la-mancha", "euskadi", "navarra", "cantabria", "murcia", "la-rioja", "extremadura", "ceuta", "melilla", "general"];

function withLga(region: RegionCode = "general"): Dossier {
  const dossier = { ...exampleDossier("premises", DATE), region };
  dossier.link.cgp = { present: true, location: "Fachada", feed: "underground", mounting: "niche", scheme: "CGP-9", ratedA: 160, fuseA: 100 };
  Object.assign(dossier.link.lga, { present: true, lineType: "threePhase", powerW: 60000, powerFactor: 1, lengthM: 8, sectionMm2: 50, material: "copper", insulation: "XLPE", method: "B", cable: "RZ1-K (AS) 0,6/1 kV", system: "Tubo empotrado", conduitMm: 125 });
  dossier.link.di.protectionA = 63;
  return dossier;
}

const texts = (file: DocFile) => file.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : [])));
/** El recuadro del descargador: 7 × 10 pt. */
const arresters = (items: PageItem[]) => items.flatMap((item) => (item.kind === "rect" && item.w === 7 && item.h === 10 ? [item] : []));

describe("unifilar con línea general", () => {
  it("lleva la LGA y dos juegos de fusibles: los de la CGP y los de la derivación", () => {
    const all = texts(buildDocuments(withLga()).unifilar);
    expect(all).toContain("CGP · fusibles 100 A");
    expect(all).toContain("Línea general de alimentación");
    expect(all.some((text) => text.startsWith("4×50+T") && text.endsWith("8 m"))).toBe(true);
    expect(all).toContain("Fusibles de seguridad · 63 A");
  });

  it("sin LGA y con contador de un solo usuario, sigue habiendo un juego solo", () => {
    const dossier = exampleDossier("premises", DATE);
    dossier.link.meters.placement = "cpm";
    const all = texts(buildDocuments(dossier).unifilar);
    expect(all.filter((text) => /fusibles/i.test(text))).toHaveLength(1);
    expect(all).not.toContain("Línea general de alimentación");
  });
});

describe("protector contra sobretensiones", () => {
  it("si se ha escrito que no lo hay, ningún impreso lo da por puesto ni el unifilar lo dibuja", () => {
    for (const region of REGIONS) {
      const set = buildDocuments({ ...withLga(region), board: { ...withLga(region).board, surge: "No se instala" } });
      const wrong = [set.mtd, set.certificate, set.unifilar].flatMap(texts).filter((text) => /sobretensiones.*no se instala/i.test(text));
      expect(wrong, region).toEqual([]);
      expect([set.mtd, set.unifilar].flatMap((file) => file.pages.flatMap((page) => arresters(page.items))), region).toEqual([]);
    }
  });

  it("con diferencial general va entre el interruptor general y él", () => {
    const dossier = withLga();
    dossier.board.surge = "Tipo 2, In 20 kA";
    dossier.board.mainRcd = { present: true, ratedA: 40, sensitivityMa: 300 };
    dossier.board.rcds = [newRcd("a", 40)];
    dossier.circuits.forEach((circuit) => (circuit.rcdId = "a"));
    const items = drawUnifilar(dossier, calculateDossier(dossier), { x: 0, y: 0, width: 700, height: 500 }, { compact: false });
    const at = (start: string) => {
      const found = items.find((item) => item.kind === "text" && item.text.startsWith(start));
      return found?.kind === "text" ? found.y : NaN;
    };
    // El cable del descargador sale de la línea justo encima de su recuadro
    const [arrester] = arresters(items);
    expect(arrester.y - 5).toBeGreaterThan(at("IGA"));
    expect(arrester.y - 5).toBeLessThan(at("Diferencial general"));
  });
});
