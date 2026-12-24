import { describe, expect, it } from "vitest";
import { addKit, autoWire } from "@/lib/cuadro/cablear";
import { runChecks } from "@/lib/cuadro/comprobar";
import { clampDesign, defaultDesign, isSavable, setupOf, type CuadroDesign } from "@/lib/cuadro/diseno";
import { layoutPanel } from "@/lib/cuadro/disposicion";
import { planGuide } from "@/lib/cuadro/guia";
import { buildPanel, type ExtraItem, type Panel } from "@/lib/cuadro/modelo";
import { setupFromDwelling, setupFromPremises, type RoomEntry } from "@/lib/cuadro/origen";
import { buildFeedTree } from "@/lib/cuadro/red";
import { isPowered, settle } from "@/lib/cuadro/simular";
import { TEMPLATES } from "@/lib/cuadro/plantillas";
import { layoutSingleLine } from "@/lib/cuadro/unifilar";

const NOW = 1_800_000_000_000;

function premisesChecks(breakerA: number, sectionMm2: number, mainBreakerA = 63) {
  const panel = buildPanel(setupFromPremises({ mainBreakerA, rcdRatingA: null, circuits: [{ id: "L1", use: "Tomas", breakerA, sectionMm2 }] }), []);
  const check = runChecks(panel, autoWire(panel, [])).find((item) => item.title.startsWith("L1 ·"));
  if (!check) throw new Error("Falta la comprobación de L1");
  return check;
}

describe("el PIA protege el cable de su circuito (ITC-BT-22, apdo. 1.1, e ITC-BT-19, tabla 1)", () => {
  it("un PIA de 25 A con cable de 1,5 mm² es un fallo", () => {
    const check = premisesChecks(25, 1.5);
    expect(check.level).toBe("err");
    expect(check.text).toContain("no protege el cable");
    expect(check.text).toContain("15 A con PVC y 21 A con XLPE");
  });

  it("uno que solo vale con XLPE es un aviso", () => {
    const check = premisesChecks(16, 1.5);
    expect(check.level).toBe("warn");
    expect(check.text).toContain("solo vale con XLPE");
  });

  it("los calibres habituales están bien", () => {
    for (const [breakerA, sectionMm2] of [[10, 1.5], [16, 2.5], [20, 2.5], [25, 4], [25, 6], [32, 6], [40, 10]]) expect(premisesChecks(breakerA, sectionMm2).level, `${breakerA} A con ${sectionMm2} mm²`).toBe("ok");
  });

  it("avisa de un PIA mayor que el IGA", () => {
    const check = premisesChecks(40, 10, 32);
    expect(check.level).toBe("warn");
    expect(check.text).toContain("más que el IGA de 32 A");
  });

  it("en viviendas manda la tabla 1: no se repite el fallo del cable", () => {
    const base = defaultDesign().dwelling;
    const panel = buildPanel(setupFromDwelling({ ...base, mainBreakerA: 40 }, { C1: { breakerA: 25 } }), []);
    const check = runChecks(panel, autoWire(panel, [])).find((item) => item.title.startsWith("C1 ·"));
    expect(check?.level).toBe("err");
    expect(check?.text).toBe("PIA de 25 A: la tabla 1 pide 10 A");
  });

  it("la recarga de coche también se comprueba", () => {
    const base = defaultDesign().dwelling;
    const panel = buildPanel(setupFromDwelling({ ...base, ev: true }, { C13: { breakerA: 32 } }), []);
    const check = runChecks(panel, autoWire(panel, [])).find((item) => item.title.startsWith("C13 ·"));
    expect(check?.level).toBe("err");
    expect(check?.text).toContain("no protege el cable");
  });

  it("las plantillas salen sin fallos ni avisos al cablearlas", () => {
    for (const template of TEMPLATES) {
      const design = template.build();
      const panel = buildPanel(setupOf(design), design.extras);
      const bad = runChecks(panel, autoWire(panel, design.extras)).filter((check) => check.level !== "ok");
      expect(bad, template.name).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------
// Cuadros al azar (siempre los mismos: la semilla es fija)
// ---------------------------------------------------------------------------

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}

function randomDesign(next: () => number): CuadroDesign {
  const base = defaultDesign();
  const chance = (p: number) => next() < p;
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T,>(items: readonly T[]) => items[int(0, items.length - 1)];
  if (chance(0.4)) {
    const cable = { 6: 1.5, 10: 1.5, 16: 2.5, 20: 4, 25: 6 } as const;
    const circuits = Array.from({ length: int(1, 30) }, (_, index) => {
      const breakerA = pick([6, 10, 16, 20, 25] as const);
      return { id: `L${index + 1}`, use: pick(["Alumbrado", "Tomas", "", "Clima"]), breakerA, sectionMm2: cable[breakerA] };
    });
    return { ...base, source: "premises", premises: { mainBreakerA: pick([25, 32, 40, 50, 63]), rcdRatingA: null, circuits } };
  }
  const rooms: RoomEntry[] = Array.from({ length: int(0, 14) }, () => ({ kind: pick(["hall", "living", "bedroom", "bathroom", "corridor", "kitchen", "terrace", "garage"] as const), size: int(0, 60) }));
  return {
    ...base,
    dwelling: { ...base.dwelling, areaM2: int(10, 400), rooms, heating: chance(0.4), airConditioning: chance(0.4), dryer: chance(0.4), automation: chance(0.3), ev: chance(0.4), splitC4: chance(0.4) },
  };
}

function assertGoodPanel(panel: Panel, extras: readonly ExtraItem[], wires: ReturnType<typeof autoWire>, label: string) {
  expect(runChecks(panel, wires).filter((check) => check.level === "err"), label).toEqual([]);
  const { sim, events } = settle(panel, wires, {}, NOW);
  expect(events, label).toEqual([]);
  // Con telerruptor o automático de escalera las lámparas empiezan apagadas: se miran las salidas
  for (const leaf of panel.leaves) if (leaf.circuit) expect(isPowered(sim, leaf), `${label}: ${leaf.name}`).toBe(true);
  expect(layoutPanel(panel, extras, 480).route(wires).every((trace) => trace !== null), label).toBe(true);
  const tree = buildFeedTree(panel, wires);
  const drawing = layoutSingleLine(panel, tree, 700);
  for (const device of panel.devices) expect(drawing?.pos[device.id], `${label}: ${device.name} en el unifilar`).toBeDefined();
  for (const leaf of panel.leaves) expect(drawing?.pos[leaf.id], `${label}: ${leaf.name} en el unifilar`).toBeDefined();
}

describe("150 cuadros al azar", () => {
  it("«Cablear todo» los deja sin fallos, con tensión en todas las salidas, con ejemplos añadidos y guardables", { timeout: 60_000 }, () => {
    const next = random(20261223);
    for (let round = 0; round < 150; round++) {
      const { design } = clampDesign(randomDesign(next));
      expect(isSavable(design), `cuadro ${round}`).toBe(true);
      const setup = setupOf(design);
      const plain = buildPanel(setup, []);
      const wires = autoWire(plain, []);
      assertGoodPanel(plain, [], wires, `cuadro ${round}`);
      // La guía, desde cero, llega al mismo sitio
      const guided = planGuide(plain, [], []);
      expect(guided.blocked, `guía ${round}`).toBe(0);
      expect(runChecks(plain, guided.wires).filter((check) => check.level === "err"), `guía ${round}`).toEqual([]);
      // Con dos ejemplos colgados
      const first = addKit(plain, [], wires, "esc", 0);
      const second = addKit(first.panel, first.extras, first.wires, "tel", first.seq);
      expect(second.hung, `ejemplos ${round}`).toBe(true);
      assertGoodPanel(second.panel, second.extras, second.wires, `ejemplos ${round}`);
      assertGoodPanel(second.panel, second.extras, autoWire(second.panel, second.extras), `ejemplos recableados ${round}`);
    }
  });
});
