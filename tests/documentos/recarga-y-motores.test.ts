// Circuitos con una regla propia: la recarga de vehículos eléctricos
// (ITC-BT-52) y los que alimentan un solo motor (ITC-BT-47). Y las
// comprobaciones que no se pueden dar por buenas sin datos.

import { describe, expect, it } from "vitest";
import { shownLineStatus } from "@/app/documentos/lineas";
import { calculateDossier, type Check } from "@/lib/documentos/calculo";
import { buildDocuments } from "@/lib/documentos/documentos";
import { dwellingCircuit, exampleDossier, newCircuit, parseDossier } from "@/lib/documentos/expediente";
import type { Circuit, Dossier } from "@/lib/documentos/tipos";

const DATE = "2026-12-14";

/** Vivienda de ejemplo con un circuito más, de 7.360 W, que cae más del 3 %. */
function withCircuit(change: Partial<Circuit>, name: "dwelling" | "premises" = "dwelling"): Dossier {
  const dossier = exampleDossier(name, DATE);
  dossier.circuits.push({
    ...newCircuit("singlePhase", "nuevo"),
    code: "C13",
    name: "Circuito nuevo",
    powerW: 7360,
    lengthM: 30,
    sectionMm2: 6,
    protectionA: 40,
    rcdId: dossier.board.rcds[0].id,
    ...change,
  });
  return dossier;
}

const line = (dossier: Dossier) => calculateDossier(dossier).circuits.at(-1)!.line;
const check = (checks: Check[], code: string) => checks.find((item) => item.code === code);

describe("recarga de vehículos eléctricos", () => {
  it("el C13 de una vivienda admite un 5 % de caída (ITC-BT-52, apdo. 5) y los demás, un 3 %", () => {
    const charging = line(withCircuit({ name: "Recarga del vehículo eléctrico" }));
    expect(charging.dropPercent).toBeGreaterThan(3);
    expect(charging.dropPercent).toBeLessThan(5);
    expect(charging.limitPercent).toBe(5);
    expect(check(charging.checks, "voltage-drop")).toMatchObject({ status: "cumple", reference: "ITC-BT-52, apdo. 5" });

    const other = line(withCircuit({ code: "C14", name: "Taller" }));
    expect(other.limitPercent).toBe(3);
    expect(check(other.checks, "voltage-drop")?.status).not.toBe("cumple");
  });

  it("lo que se elige en «Qué alimenta» manda sobre el nombre, y el límite llega a la hoja de cálculos", () => {
    expect(line(withCircuit({ name: "Recarga del coche", load: "other" })).limitPercent).toBe(3);
    expect(line(withCircuit({ code: "F9", name: "Plaza 12", load: "ev" }, "premises")).limitPercent).toBe(5);
    const { calculations } = buildDocuments(withCircuit({ name: "Recarga del vehículo eléctrico" }));
    const all = calculations.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : []))).join(" ");
    expect(all).toContain("ITC-BT-52, apdo. 5");
  });

  it("los circuitos de la tabla de la ITC-BT-25 no cambian de límite aunque se llamen así", () => {
    const dossier = exampleDossier("dwelling", DATE);
    dossier.circuits = [{ ...dwellingCircuit("C2", { id: "c2", rcdId: dossier.board.rcds[0].id }), name: "Tomas y carga del coche", lengthM: 10 }];
    expect(calculateDossier(dossier).circuits[0].line.limitPercent).toBe(3);
  });

  it("sin protector contra sobretensiones no cumple (ITC-BT-52, apdo. 6.4)", () => {
    const dossier = withCircuit({ name: "Recarga del vehículo eléctrico" });
    dossier.board.surge = "No se instala";
    expect(check(calculateDossier(dossier).checks, "surge-missing")).toMatchObject({ status: "no-cumple", reference: "ITC-BT-52, apdo. 6.4" });
    dossier.board.surge = "Tipo 2, permanentes y transitorias";
    expect(check(calculateDossier(dossier).checks, "surge-missing")).toBeUndefined();
  });

  it("también se reclama con acometida aérea (ITC-BT-23), y no se reclama donde la norma no lo pide", () => {
    const dossier = exampleDossier("premises", DATE);
    dossier.board.surge = "";
    dossier.ev.present = false;
    dossier.link.cgp = { ...dossier.link.cgp, present: true, feed: "underground" };
    expect(check(calculateDossier(dossier).checks, "surge-missing")).toBeUndefined();
    dossier.link.cgp.feed = "overhead";
    expect(check(calculateDossier(dossier).checks, "surge-missing")?.reference).toBe("ITC-BT-23, apdo. 3.2");
  });
});

describe("un solo motor (ITC-BT-47, apdo. 3.1)", () => {
  // 4.000 W a 230 V y cos φ 0,85: 20,5 A. Con 2,5 mm² el cable aguanta 21 A, menos del 125 %
  const motor: Partial<Circuit> = { code: "F9", name: "Bomba de pozo", powerW: 4000, powerFactor: 0.85, sectionMm2: 2.5, protectionA: 20, lengthM: 10 };

  it("el cable tiene que aguantar el 125 % de la intensidad", () => {
    const short = line(withCircuit({ ...motor, load: "motor" }, "premises"));
    expect(short.designCurrentA).toBeLessThan(short.ampacityA!);
    expect(check(short.checks, "motor-cable")).toMatchObject({ status: "no-cumple", reference: "ITC-BT-47, apdo. 3.1" });
    expect(check(short.checks, "motor-cable")?.message).toContain("Con 4 mm² cumpliría");
    expect(check(line(withCircuit({ ...motor, load: "motor", sectionMm2: 4 }, "premises")).checks, "motor-cable")?.status).toBe("cumple");
  });

  it("si solo lo parece por el nombre, se avisa; si se dice que no lo es, no", () => {
    expect(check(line(withCircuit(motor, "premises")).checks, "motor-cable")?.status).toBe("limite");
    expect(check(line(withCircuit({ ...motor, load: "other" }, "premises")).checks, "motor-cable")).toBeUndefined();
    expect(check(line(withCircuit({ ...motor, name: "Bomba de calor" }, "premises")).checks, "motor-cable")).toBeUndefined();
  });
});

describe("lo que se enseña de una línea a medias", () => {
  it("sin longitud o sin intensidad admisible no hay punto verde", () => {
    const complete = line(withCircuit({ code: "F9", powerW: 1000, protectionA: 16 }, "premises"));
    expect(shownLineStatus(complete)).toBe("cumple");
    const noLength = line(withCircuit({ code: "F9", powerW: 1000, protectionA: 16, lengthM: null }, "premises"));
    expect(noLength.status).toBe("cumple");
    expect(shownLineStatus(noLength)).toBe("informativo");
    expect(shownLineStatus({ ...complete, ampacityA: null })).toBe("informativo");
    expect(shownLineStatus({ ...noLength, status: "no-cumple" })).toBe("no-cumple");
  });

  it("en la hoja de cálculos, «Al límite» es solo la caída casi al máximo: lo demás sale «Revisar»", () => {
    const dossier = exampleDossier("premises", DATE);
    // Un tubo menor que el de la tabla de la ITC-BT-21
    dossier.circuits = [{ ...dossier.circuits[0], sectionMm2: 6, conduitMm: 12 }];
    const { calculations, result } = buildDocuments(dossier);
    const tight = result.circuits[0].line.checks.filter((item) => item.status === "limite").map((item) => item.code);
    expect(tight.length).toBeGreaterThan(0);
    expect(tight).not.toContain("voltage-drop");
    const all = calculations.pages.flatMap((page) => page.items.flatMap((item) => (item.kind === "text" ? [item.text] : [])));
    expect(all).toContain("Revisar");
    expect(all).not.toContain("Al límite");
  });
});

describe("expedientes guardados antes", () => {
  it("uno sin «Qué alimenta» se abre igual y su C13 ya cuenta como recarga", () => {
    const old = withCircuit({ name: "Recarga del vehículo eléctrico" });
    expect(old.circuits.at(-1)).not.toHaveProperty("load");
    const opened = parseDossier(JSON.stringify(old))!;
    expect(opened).toEqual(old);
    expect(line(opened).limitPercent).toBe(5);
    expect(parseDossier(JSON.stringify(withCircuit({ load: "motor" })))!.circuits.at(-1)!.load).toBe("motor");
  });
});
