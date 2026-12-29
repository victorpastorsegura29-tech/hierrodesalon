import { describe, expect, it } from "vitest";
import { addKit, autoWire, rcdLoads } from "@/lib/cuadro/cablear";
import { runChecks } from "@/lib/cuadro/comprobar";
import { CUADRO_STORAGE_KEY, defaultDesign, parseDesign, setupOf } from "@/lib/cuadro/diseno";
import { focusWires, layoutPanel } from "@/lib/cuadro/disposicion";
import { materialLines, moduleCount } from "@/lib/cuadro/material";
import { buildPanel, type ExtraItem, type Panel } from "@/lib/cuadro/modelo";
import { dwellingMinimums, setupFromDwelling, setupFromPlan, setupFromPremises, snapshotFromExtract, type DwellingInput } from "@/lib/cuadro/origen";
import { buildFeedTree, type DeviceStates, type Wire } from "@/lib/cuadro/red";
import { isPowered, settle, timerLeft } from "@/lib/cuadro/simular";
import { layoutSingleLine } from "@/lib/cuadro/unifilar";
import { roomMinimum } from "@/lib/normativa/itc-bt-25";
import { analyzeBuilding } from "@/lib/planos/edificio";
import { EXAMPLE_PLANS, exampleDxf } from "@/lib/planos/ejemplos";
import { exportableUnits, extractUnit, planPanelProblem } from "@/lib/planos/extracto";

const NOW = 1_800_000_000_000;
const base = defaultDesign();
const errors = (panel: Panel, wires: readonly Wire[]) => runChecks(panel, wires).filter((check) => check.level === "err");
const warnings = (panel: Panel, wires: readonly Wire[]) => runChecks(panel, wires).filter((check) => check.level === "warn");
const dwelling = (change: Partial<DwellingInput> = {}) => setupFromDwelling({ ...base.dwelling, ...change });
const powered = (panel: Panel, wires: readonly Wire[], states: DeviceStates = {}, now = NOW) => {
  const { sim } = settle(panel, wires, states, now);
  return panel.leaves.filter((leaf) => isPowered(sim, leaf)).map((leaf) => leaf.name);
};

describe("tabla 2 de la ITC-BT-25", () => {
  it("da los puntos mínimos de cada estancia", () => {
    expect(roomMinimum("living", 22)).toEqual({ light: 2, general: 4, wet: 0 });
    expect(roomMinimum("bedroom", 10)).toEqual({ light: 1, general: 3, wet: 0 });
    expect(roomMinimum("corridor", 6)).toEqual({ light: 2, general: 2, wet: 0 });
    expect(roomMinimum("corridor", 5)).toEqual({ light: 1, general: 1, wet: 0 });
    expect(roomMinimum("kitchen", 10)).toEqual({ light: 1, general: 2, wet: 3 });
    expect(roomMinimum("bathroom", 5)).toEqual({ light: 1, general: 0, wet: 1 });
    expect(roomMinimum("garage", 12)).toEqual({ light: 2, general: 2, wet: 0 });
  });

  it("suma las estancias de la vivienda de ejemplo", () => {
    expect(dwellingMinimums(base.dwelling.rooms)).toEqual({ light: 11, general: 15, wet: 4 });
  });
});

describe("circuitos de partida", () => {
  it("vivienda básica: C1 a C5 en un diferencial e IGA de 25 A", () => {
    const setup = dwelling();
    expect(setup.circuits.map((circuit) => circuit.name)).toEqual(["C1", "C2", "C3", "C4", "C5"]);
    expect(setup.circuits.map((circuit) => circuit.breakerA)).toEqual([10, 16, 25, 20, 16]);
    expect(setup.rcdCount).toBe(1);
    expect(setup.mainBreakerA).toBe(25);
    expect(setup.high).toBe(false);
  });

  it("vivienda elevada: conflictivos en el último diferencial, recarga con el suyo y C4 desdoblado como uno", () => {
    const setup = dwelling({ areaM2: 180, lightPoints: 34, heating: true, airConditioning: true, dryer: true, ev: true, splitC4: true });
    expect(setup.high).toBe(true);
    expect(setup.mainBreakerA).toBe(40);
    const names = setup.circuits.map((circuit) => circuit.name);
    expect(names).toEqual(["C1", "C6", "C2", "C7", "C3", "C4.1", "C4.2", "C4.3", "C5", "C8", "C9", "C10", "C13"]);
    const last = Math.max(...setup.circuits.flatMap((circuit) => (typeof circuit.rcd === "number" ? [circuit.rcd] : [])));
    for (const circuit of setup.circuits.filter((item) => item.conflictive)) expect(circuit.rcd).toBe(last);
    expect(setup.circuits.find((circuit) => circuit.ev)?.rcd).toBe("VE");
    const panel = buildPanel(setup, []);
    expect(panel.devices.find((device) => device.id === "IDVE")?.rcdClass).toBe("A");
    expect(errors(panel, autoWire(panel, []))).toEqual([]);
  });

  it("local escrito a mano: por turnos y sin errores al cablear", () => {
    const setup = setupFromPremises(base.premises);
    const panel = buildPanel(setup, []);
    expect(setup.kind).toBe("premises");
    expect(errors(panel, autoWire(panel, []))).toEqual([]);
  });

  it("desde el plano de ejemplo: los mismos circuitos que mide /planos", () => {
    const building = analyzeBuilding([{ name: "piso.dxf", source: exampleDxf(EXAMPLE_PLANS[0]) }]);
    const unit = exportableUnits(building)[0];
    const extract = extractUnit(building, unit.key, new Date(NOW));
    expect(extract).not.toBeNull();
    if (!extract) return;
    const snapshot = snapshotFromExtract(extract);
    const setup = setupFromPlan(snapshot);
    expect(setup.circuits.map((circuit) => circuit.name)).toEqual(extract.circuits.map((circuit) => circuit.code));
    expect(setup.circuits.map((circuit) => circuit.breakerA)).toEqual(extract.circuits.map((circuit) => circuit.breakerA));
    expect(setup.mainBreakerA).toBe(extract.dwelling?.mainBreakerA);
    const panel = buildPanel(setup, []);
    const wires = autoWire(panel, []);
    expect(errors(panel, wires)).toEqual([]);
    expect(powered(panel, wires)).toHaveLength(setup.circuits.length);
    // El cuadro es monofásico: con un suministro trifásico no se monta y se dice por qué
    expect(planPanelProblem(extract)).toBeNull();
    const line = { lengthM: 12, sectionMm2: 6, protectionMm2: 6, controlWireMm2: 1.5, conduitMm: 32, conduits: 1, powerW: 19389, dropPercent: 0.4 };
    expect(planPanelProblem({ ...extract, individualLine: { ...line, phases: 1 } })).toBeNull();
    expect(planPanelProblem({ ...extract, individualLine: { ...line, phases: 3 } })).toMatch(/suministro trifásico/);
  });

  it("los cambios a mano de calibre y diferencial se aplican", () => {
    const setup = setupFromDwelling({ ...base.dwelling, heating: true, airConditioning: true }, { C2: { breakerA: 25 }, C1: { rcd: 2 } });
    expect(setup.circuits.find((circuit) => circuit.id === "C2")?.breakerA).toBe(25);
    expect(setup.circuits.find((circuit) => circuit.id === "C1")?.rcd).toBe(2);
    const panel = buildPanel(setup, []);
    expect(errors(panel, autoWire(panel, [])).map((check) => check.title)).toEqual(["C2 · Tomas de uso general"]);
  });
});

describe("simulación", () => {
  const panel = buildPanel(dwelling(), []);
  const wires = autoWire(panel, []);

  it("cableado entero: todo con tensión y sin fallos", () => {
    expect(errors(panel, wires)).toEqual([]);
    expect(powered(panel, wires)).toEqual(["C1", "C2", "C3", "C4", "C5"]);
  });

  it("un corto fase-neutro en C1 hace saltar su PIA y nada más", () => {
    const shorted = [...wires, { a: "O-C1.L", b: "O-C1.N", color: "L" } as Wire];
    const { events, states } = settle(panel, shorted, {}, NOW);
    expect(events.map((event) => [event.device.id, event.cause])).toEqual([["P-C1", "LN"]]);
    expect(states["P-C1"]).toEqual({ on: false, trip: "LN" });
    expect(powered(panel, shorted, states)).toEqual(["C2", "C3", "C4", "C5"]);
  });

  it("una fase a tierra hace saltar el diferencial", () => {
    const { events } = settle(panel, [...wires, { a: "O-C2.L", b: "TB.C3", color: "L" }], {}, NOW);
    expect(events[0].device.id).toBe("ID1");
    expect(events[0].cause).toBe("LPE");
  });

  it("un neutro unido a tierra después del diferencial lo hace saltar", () => {
    const { events } = settle(panel, [...wires, { a: "O-C5.N", b: "O-C5.PE", color: "N" }], {}, NOW);
    expect(events.map((event) => [event.device.id, event.cause])).toEqual([["ID1", "NPE"]]);
  });

  it("un neutro que no pasa por el diferencial lo hace saltar por desequilibrio", () => {
    const changed = wires.map((wire) => (wire.a === "ID1.Nb" && wire.b === "P-C1.Nt" ? { ...wire, a: "IGA.Nb" } : wire));
    const { events } = settle(panel, changed, {}, NOW);
    expect(events[0].cause).toBe("DES");
    expect(events[0].device.id).toBe("ID1");
  });

  it("un corto en la llegada no lo despeja nada del cuadro", () => {
    const { sim } = settle(panel, [{ a: "S.L", b: "S.N", color: "L" }], {}, NOW);
    expect(sim.fatal?.fault).toBe("LN");
  });

  it("detecta fase y neutro cambiados y la tierra que falta", () => {
    const swapped = wires
      .filter((wire) => wire.b !== "O-C3.PE")
      .map((wire) => (wire.b === "O-C3.L" ? { ...wire, b: "O-C3.N" } : wire.b === "O-C3.N" ? { ...wire, b: "O-C3.L" } : wire));
    const found = errors(panel, swapped).find((check) => check.title.startsWith("C3"));
    expect(found?.text).toBe("Fase y neutro cambiados; sin conductor de protección");
  });
});

describe("ejemplos con telerruptor y automático de escalera", () => {
  const setup = dwelling();
  const start = buildPanel(setup, []);

  it("con el único diferencial lleno, el primer ejemplo trae el suyo y el segundo cuelga de ese", () => {
    const first = addKit(start, [], autoWire(start, []), "esc", 0);
    expect(first.ownRcd).toBe("X1");
    expect(first.hung).toBe(true);
    const second = addKit(first.panel, first.extras, first.wires, "tel", first.seq);
    expect(second.ownRcd).toBeNull();
    expect(second.hung).toBe(true);
    expect(rcdLoads(second.panel, second.extras)).toEqual({ ID1: 5, X1: 2 });
    expect(errors(second.panel, second.wires)).toEqual([]);
    expect(warnings(second.panel, second.wires)).toEqual([]);
    // Cablear todo da lo mismo
    expect(errors(second.panel, autoWire(second.panel, second.extras))).toEqual([]);
  });

  it("los pulsadores encienden las lámparas y el automático se apaga solo", () => {
    const first = addKit(start, [], autoWire(start, []), "esc", 0);
    const second = addKit(first.panel, first.extras, first.wires, "tel", first.seq);
    const { panel, wires } = second;
    const pushes = panel.field.filter((item) => item.kind === "push").map((item) => item.id);
    const lamps = () => panel.field.filter((item) => item.kind === "lamp").map((item) => item.name);
    expect(lamps()).toEqual(["E1", "E2", "E3"]);
    let states: DeviceStates = {};
    const press = (id: string, now: number) => {
      states = settle(panel, wires, { ...states, [id]: { pressed: true } }, now).states;
      states = settle(panel, wires, { ...states, [id]: { pressed: false } }, now).states;
    };
    press(pushes[0], NOW);
    expect(powered(panel, wires, states).filter((name) => name.startsWith("E"))).toEqual(["E1"]);
    const timer = panel.devices.find((device) => device.kind === "mint");
    expect(timer && timerLeft(states, timer.id, NOW)).toBe(20);
    press(pushes[2], NOW + 1000);
    expect(powered(panel, wires, states).filter((name) => name.startsWith("E"))).toEqual(["E1", "E2", "E3"]);
    press(pushes[3], NOW + 2000);
    expect(powered(panel, wires, states).filter((name) => name.startsWith("E"))).toEqual(["E1"]);
    expect(powered(panel, wires, states, NOW + 19_000).filter((name) => name.startsWith("E"))).toEqual(["E1"]);
    expect(powered(panel, wires, states, NOW + 21_000).filter((name) => name.startsWith("E"))).toEqual([]);
  });

  it("en una vivienda elevada no se cuelga del diferencial de la lavadora y el aire", () => {
    const high = buildPanel(dwelling({ heating: true, airConditioning: true, ev: true }), []);
    const tel = addKit(high, [], autoWire(high, []), "tel", 0);
    expect(tel.ownRcd).toBeNull();
    const esc = addKit(tel.panel, tel.extras, tel.wires, "esc", tel.seq);
    expect(esc.ownRcd).not.toBeNull();
    expect(errors(esc.panel, esc.wires)).toEqual([]);
  });

  it("seis circuitos en un diferencial es un fallo en viviendas", () => {
    const first = addKit(start, [], autoWire(start, []), "esc", 0);
    const moved = first.wires.map((wire) => (wire.b === "X2.Lt" ? { ...wire, a: "P-C5.Lt" } : wire.b === "X2.Nt" ? { ...wire, a: "P-C5.Nt" } : wire));
    const titles = runChecks(first.panel, moved).map((check) => `${check.level} ${check.title}: ${check.text}`);
    expect(titles).toContain("err ID1 (25 A, 30 mA): Protege 6 circuitos: como mucho 5 por diferencial.");
  });

  it("avisa de lo añadido sin cablear y de un telerruptor con la bobina siempre con tensión", () => {
    const extras: ExtraItem[] = [{ id: "X1", kind: "rele" }];
    const panel = buildPanel(setup, extras);
    expect(warnings(panel, autoWire(panel, extras)).map((check) => check.title)).toEqual(["KA1 sin cablear"]);
    const tele = buildPanel(setup, [{ id: "X1", kind: "tele" }]);
    const wires = [...autoWire(tele, []), { a: "P-C1.Lb", b: "X1.A1", color: "L" }, { a: "P-C1.Nb", b: "X1.A2", color: "N" }] as Wire[];
    expect(warnings(tele, wires).map((check) => check.text)).toContain(
      "La bobina tiene tensión sin pulsar: el telerruptor no cambiaría; al contacto 1 no le llega la fase; el contacto 2 no va a ningún sitio",
    );
  });
});

describe("los circuitos de mando también se comprueban (ITC-BT-17, apdo. 1.2)", () => {
  const kit = (kind: "tel" | "esc") => {
    const start = buildPanel(dwelling(), []);
    return addKit(start, [], autoWire(start, []), kind, 0);
  };
  const texts = (panel: Panel, wires: readonly Wire[]) => errors(panel, wires).map((check) => `${check.title}: ${check.text}`).join("\n");
  /** Cambia de sitio la fase que llega a los pulsadores. */
  const pushesFrom = (made: ReturnType<typeof kit>, to: string) => {
    const pushes = new Set(made.panel.field.filter((item) => item.kind === "push").flatMap((item) => [`${item.id}.a`, `${item.id}.b`]));
    const isFeed = (near: string, far: string) => pushes.has(near) && !pushes.has(far) && !/\.(A1|P)$/.test(far);
    let changed = 0;
    const wires = made.wires.map((wire) => {
      const push = isFeed(wire.a, wire.b) ? wire.a : isFeed(wire.b, wire.a) ? wire.b : null;
      if (push === null) return wire;
      changed++;
      return { ...wire, a: to, b: push };
    });
    expect(changed, "cables movidos").toBe(1);
    return wires;
  };

  it.each(["tel", "esc"] as const)("la fase de los pulsadores cogida antes del PIA, del diferencial o del IGA es un fallo (%s)", (kind) => {
    const made = kit(kind);
    expect(errors(made.panel, made.wires)).toEqual([]);
    const rcd = made.panel.devices.find((device) => device.kind === "id" && device.extra)!;
    expect(texts(made.panel, pushesFrom(made, `${rcd.id}.Lb`))).toMatch(/no pasa por ningún PIA/);
    expect(texts(made.panel, pushesFrom(made, `${rcd.id}.Lb`))).not.toMatch(/diferencial/);
    expect(texts(made.panel, pushesFrom(made, "IGA.Lb"))).toMatch(/no pasa por ningún PIA.*no pasa por ningún diferencial/);
    const fromSource = texts(made.panel, pushesFrom(made, "S.L"));
    expect(fromSource).toMatch(/Hay aparatos que se saltan el IGA: .*S1.*aunque el IGA esté abierto/);
  });

  it("el neutro de la bobina, por el mismo PIA y el mismo diferencial que su fase", () => {
    const made = kit("tel");
    const coil = `${made.panel.devices.find((device) => device.kind === "tele")!.id}.A2`;
    const breaker = made.panel.devices.find((device) => device.extra && device.kind === "pia")!;
    // Las lámparas siguen con su neutro; solo se cambia el de la bobina
    const wires = made.wires.map((wire) => (wire.a === coil ? { ...wire, a: `${breaker.id}.Nb` } : wire.b === coil ? { ...wire, a: "IGA.Nb" } : wire));
    const found = errors(made.panel, wires);
    expect(found).toHaveLength(1);
    expect(found[0].title).toMatch(/Telerruptor/);
    expect(found[0].text).toMatch(/^El neutro de la bobina no pasa por el mismo PIA que su fase.*no pasan por el mismo diferencial$/);
  });
});

describe("el IGA corta fase y neutro (ITC-BT-25, apdo. 2.1)", () => {
  const panel = buildPanel(dwelling(), []);
  const wires = autoWire(panel, []);
  const swap = (from: string, to: string) => {
    const out = wires.map((wire) => (wire.a === from && wire.b.startsWith("ID1.") ? { ...wire, a: to } : wire.b === from && wire.a.startsWith("ID1.") ? { ...wire, b: to } : wire));
    expect(out).not.toEqual(wires);
    return errors(panel, out).filter((check) => check.title === "Hay aparatos que se saltan el IGA").map((check) => check.text);
  };

  it("un neutro que se salta el IGA es un fallo, igual que una fase", () => {
    expect(swap("IGA.Nb", "S.N")).toEqual(["El neutro de ID1, C1, C2, C3, C4, C5 sigue unido a la llegada con el IGA abierto: el corte tiene que ser omnipolar."]);
    expect(swap("IGA.Lb", "S.L")[0]).toMatch(/^ID1, .* reciben fase aunque el IGA esté abierto\.$/);
  });
});

describe("dibujo, unifilar y material", () => {
  const first = addKit(buildPanel(dwelling(), []), [], [], "tel", 0);
  const panel = first.panel;
  const wires = autoWire(panel, first.extras);

  it("todas las bornas tienen sitio y todos los cables trazado", () => {
    const layout = layoutPanel(panel, first.extras, 900);
    for (const id of Object.keys(panel.terminals)) expect(layout.points[id], id).toBeDefined();
    expect(layout.route(wires).every((trace) => trace?.d.startsWith("M"))).toBe(true);
  });

  it("el recorrido de un circuito es una parte de los cables", () => {
    const c2 = focusWires(panel, wires, { type: "outlet", id: "C2" });
    expect(c2.size).toBeGreaterThan(5);
    expect(c2.size).toBeLessThan(wires.length / 2);
    // El de una lámpara del telerruptor incluye la bobina
    const lamp = panel.field.find((item) => item.kind === "lamp");
    const lampSet = lamp ? focusWires(panel, wires, { type: "lamp", id: lamp.id }) : new Set<number>();
    expect([...lampSet].some((index) => wires[index].b.endsWith(".A1"))).toBe(true);
  });

  it("el unifilar cuelga cada aparato del suyo", () => {
    const tree = buildFeedTree(panel, wires);
    expect(tree.parent.IGA).toBe("SRC");
    expect(tree.parent.ID1).toBe("IGA");
    expect(tree.parent["P-C3"]).toBe("ID1");
    expect(tree.orphans).toEqual([]);
    const single = layoutSingleLine(panel, tree);
    expect(single).not.toBeNull();
    for (const device of panel.devices) expect(single?.pos[device.id], device.id).toBeDefined();
  });

  it("la lista de material cuenta lo que hay en el cuadro", () => {
    expect(materialLines(panel)).toEqual([
      "1 × Interruptor general automático (IGA) 2P de 25 A",
      "2 × Interruptor diferencial 2P de 25 A, 30 mA",
      "2 × PIA 1P+N de 10 A",
      "2 × PIA 1P+N de 16 A",
      "1 × PIA 1P+N de 20 A",
      "1 × PIA 1P+N de 25 A",
      "1 × Telerruptor",
      "1 × Borna o pletina de tierra con 8 entradas",
      "1 × Placa del instalador: nombre o marca, fecha e intensidad del IGA (ITC-BT-26, apdo. 5)",
      "En obra: 2 pulsadores",
      "En obra: 2 puntos de luz con mando",
    ]);
    expect(moduleCount(panel)).toBe(2 + 2 + 2 + 5 + 1 + 1);
  });
});

describe("guardado", () => {
  it("lee lo que guarda y descarta lo que no entiende", () => {
    const design = defaultDesign();
    expect(parseDesign(JSON.stringify(design))).toEqual(design);
    expect(parseDesign("{}")).toBeNull();
    expect(parseDesign("no es json")).toBeNull();
    expect(parseDesign(null)).toBeNull();
    expect(CUADRO_STORAGE_KEY).toBe("instalacalc.cuadro.v1");
  });

  it("la vivienda de ejemplo da un cuadro que se cablea sin fallos", () => {
    const panel = buildPanel(setupOf(defaultDesign()), []);
    expect(errors(panel, autoWire(panel, []))).toEqual([]);
  });
});
