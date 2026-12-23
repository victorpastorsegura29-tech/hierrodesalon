// Muebles orientativos en planos al azar, fáciles y difíciles: ni uno mal puesto.

import { describe, expect, it } from "vitest";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan } from "@/lib/planos/generador";
import type { FurnitureKind } from "@/lib/planos/mobiliario";
import { randomPlanSpec } from "./aleatorio";
import { furnished, furnitureProblems } from "./comprobar-muebles";

/** Cuántos planos se miran. Para una pasada larga: MUEBLES_DESDE=0 MUEBLES_HASTA=600. */
const FROM = Number(process.env.MUEBLES_DESDE ?? 0);
const TO = Number(process.env.MUEBLES_HASTA ?? 60);

describe("muebles en planos al azar", () => {
  it("no hay un solo mueble mal puesto", { timeout: 300_000 }, () => {
    const wrong: string[] = [];
    const count: Partial<Record<FurnitureKind, number>> = {};
    let kitchens = 0;
    let bathrooms = 0;
    let bedrooms = 0;
    for (let i = FROM; i < TO; i++) {
      const seed = 5000 + i * 7;
      const { analysis, scene, pieces } = furnished(writeDxf(generatePlan(randomPlanSpec(seed, { hard: i % 2 === 1 })).drawing));
      for (const problem of new Set(furnitureProblems(analysis, scene, pieces))) wrong.push(`plano ${seed}: ${problem}`);
      for (const piece of pieces) count[piece.kind] = (count[piece.kind] ?? 0) + 1;
      for (const room of analysis.rooms) {
        if (room.type === "kitchen" && room.areaM2 >= 6) kitchens++;
        if (room.type === "bathroom" && room.areaM2 >= 3.5) bathrooms++;
        if (room.type === "bedroom" && room.areaM2 >= 7) bedrooms++;
      }
    }
    expect(wrong).toEqual([]);
    // Y no es porque no ponga nada.
    expect((count.hob ?? 0) / kitchens).toBeGreaterThan(0.85);
    expect((count.toilet ?? 0) / bathrooms).toBeGreaterThan(0.85);
    expect(((count.doubleBed ?? 0) + (count.singleBed ?? 0)) / bedrooms).toBeGreaterThan(0.85);
  });
});
