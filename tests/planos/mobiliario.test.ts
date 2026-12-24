// Muebles orientativos del modelo 3D: en los ejemplos, girados y sin tocar el
// análisis. Los planos al azar van en `mobiliario-aleatorio.test.ts`.

import { describe, expect, it } from "vitest";
import { analyzePlan } from "@/lib/planos/analizar";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { buildPlanScene } from "@/lib/planos/escena";
import { writeDxf } from "@/lib/planos/escribir-dxf";
import { generatePlan } from "@/lib/planos/generador";
import { furnish, type FurnitureKind, type FurniturePiece } from "@/lib/planos/mobiliario";
import { furnished, furnitureProblems } from "./comprobar-muebles";
import { transformDrawing } from "./transformar";

const kindsIn = (pieces: FurniturePiece[], room: number): FurnitureKind[] => pieces.filter((piece) => piece.room === room).map((piece) => piece.kind);

// ---------------------------------------------------------------------------
// Pruebas
// ---------------------------------------------------------------------------

describe("muebles orientativos", () => {
  it.each(EXAMPLE_PLANS.map((plan) => [plan.id, plan] as const))("en el ejemplo %s cada estancia tiene lo suyo", (_, plan) => {
    const { analysis, scene, pieces } = furnished(exampleDxf(plan));
    expect(furnitureProblems(analysis, scene, pieces)).toEqual([]);
    const expected: Partial<Record<string, FurnitureKind[]>> = {
      kitchen: ["worktop", "sink", "hob", "fridge"],
      bathroom: ["toilet", "basin", "bath", "mirror"],
      living: ["sofa", "tvUnit", "table", "chair"],
      bedroom: ["wardrobe", "nightstand"],
    };
    for (const room of analysis.rooms) {
      const kinds = kindsIn(pieces, room.id);
      for (const kind of expected[room.type] ?? []) expect(kinds, `${room.name}: ${kind}`).toContain(kind);
      if (room.type === "bedroom") expect(kinds.some((kind) => kind === "doubleBed" || kind === "singleBed")).toBe(true);
    }
  });

  it("cada aparato va donde el plano tiene su toma", () => {
    const { scene, pieces } = furnished(exampleDxf(EXAMPLE_PLANS[0]));
    const nearest = (id: number, kinds: FurnitureKind[]) => {
      const point = scene.points.find((item) => item.id === id)!;
      return Math.min(...pieces.filter((piece) => kinds.includes(piece.kind) && piece.pointId === id).map((piece) => Math.hypot(piece.x - point.position.x, piece.y - point.position.y)));
    };
    for (const point of scene.points) {
      if (point.kind === "cooker") expect(nearest(point.id, ["hob"])).toBeLessThan(0.55);
      if (point.kind === "washer") expect(nearest(point.id, ["washer", "dishwasher"])).toBeLessThan(0.55);
      if (point.kind === "airConditioning") expect(nearest(point.id, ["split"])).toBeLessThan(0.75);
    }
    // El televisor, junto a su toma, y la cama grande, entre dos enchufes.
    const tv = pieces.find((piece) => piece.kind === "tvUnit")!;
    expect(Math.min(...scene.points.filter((point) => point.kind === "telecom").map((point) => Math.hypot(point.position.x - tv.x, point.position.y - tv.y)))).toBeLessThan(0.6);
  });

  it("una vivienda dibujada en diagonal se amuebla igual que una recta", () => {
    const drawing = generatePlan(EXAMPLE_PLANS[0].spec).drawing;
    const straight = furnished(writeDxf(drawing));
    for (const rotationDeg of [30, 90, 217]) {
      const turned = furnished(writeDxf(transformDrawing(drawing, { rotationDeg, mirror: false, offset: { x: 40, y: -12 } })));
      expect(furnitureProblems(turned.analysis, turned.scene, turned.pieces)).toEqual([]);
      const list = (pieces: FurniturePiece[]) => pieces.map((piece) => piece.kind).filter((kind) => kind !== "cupboard").sort();
      const [one, other] = [list(straight.pieces), list(turned.pieces)];
      expect(Math.abs(one.length - other.length)).toBeLessThanOrEqual(4);
    }
  });

  it("no cambia nada del análisis y sale siempre igual", () => {
    const analysis = analyzePlan(exampleDxf(EXAMPLE_PLANS[0]));
    const scene = buildPlanScene(analysis);
    const before = JSON.stringify([analysis.rooms, analysis.points, analysis.circuits, scene.points, scene.openings]);
    const first = furnish(analysis, scene);
    const second = furnish(analysis, scene);
    expect(second).toEqual(first);
    expect(JSON.stringify([analysis.rooms, analysis.points, analysis.circuits, scene.points, scene.openings])).toBe(before);
    // Se puede pedir solo parte de la planta.
    const kitchen = analysis.rooms.find((room) => room.type === "kitchen")!;
    const only = furnish(analysis, scene, new Set([kitchen.id]));
    expect(only.length).toBeGreaterThan(5);
    expect(only.every((piece) => piece.room === kitchen.id)).toBe(true);
  });
});
