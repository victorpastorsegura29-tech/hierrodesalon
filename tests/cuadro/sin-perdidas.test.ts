// Lo que no se puede perder en /cuadro: los cables al cambiar de origen, lo
// guardado al pasarse de tamaño, y los cuadros al leer algo que no se entiende.
// Los dos primeros bloques repiten los pasos con los que Codex encontró los
// fallos en la versión anterior (tablón de coordinación, 21-12-2026).

import { describe, expect, it } from "vitest";
import {
  addCuadro,
  autoName,
  cuadroName,
  CUADROS_STORAGE_KEY,
  currentCuadro,
  duplicateCuadro,
  findPlanCuadro,
  MAX_CUADROS,
  mergeStores,
  putDesign,
  readStore,
  removeCuadro,
  renameCuadro,
  selectCuadro,
  serializeStore,
  type CuadroStore,
} from "@/lib/cuadro/almacen";
import { autoWire } from "@/lib/cuadro/cablear";
import { runChecks } from "@/lib/cuadro/comprobar";
import { clampDesign, defaultDesign, isSavable, LIMITS, parseDesign, readDesign, setupOf, starterWires, switchSource, withPlan, type CuadroDesign } from "@/lib/cuadro/diseno";
import { editorReducer, initialEditor, type EditorAction, type EditorState } from "@/lib/cuadro/editor";
import { buildPanel } from "@/lib/cuadro/modelo";
import type { PlanSnapshot } from "@/lib/cuadro/origen";

const NOW = 1_800_000_000_000;
const DATE = new Date(NOW);
const run = (state: EditorState, ...actions: EditorAction[]) => actions.reduce(editorReducer, state);
const start = (design: CuadroDesign = defaultDesign()) => initialEditor(design, NOW);
const toSource = (to: CuadroDesign["source"]): EditorAction => ({ type: "design", change: (design) => switchSource(design, to), now: NOW });
const reload = (design: CuadroDesign) => parseDesign(JSON.stringify(design));

const plan = (createdAt: string, codes: string[]): PlanSnapshot => ({
  createdAt,
  unitName: "Piso 2.º B",
  dwelling: true,
  areaM2: 80,
  gradeName: "Básica",
  high: false,
  mainBreakerA: 25,
  rcdCount: 1,
  circuits: codes.map((code) => ({ code, name: `Circuito ${code}`, baseCode: "C2", lighting: false, breakerA: 16, sectionMm2: 2.5, conduitMm: 20 })),
});

describe("cambiar de origen no pierde cables", () => {
  it("Vivienda → Cablear todo → Local → Vivienda → recargar: siguen los 30 cables", () => {
    const wired = run(start(), { type: "autoWire", now: NOW });
    expect(wired.design.wires).toHaveLength(30);
    const back = run(wired, toSource("premises"), toSource("dwelling"));
    expect(back.design.wires).toEqual(wired.design.wires);
    expect(reload(back.design)?.wires).toEqual(wired.design.wires);
  });

  it("cada origen tiene sus cables, sus aparatos añadidos y sus palancas", () => {
    let state = run(start(), { type: "autoWire", now: NOW }, { type: "addKit", kind: "esc", now: NOW }, { type: "lever", id: "P-C2", now: NOW });
    const dwelling = state.design;
    expect(dwelling.extras.length).toBeGreaterThan(0);
    expect(dwelling.states["P-C2"]).toEqual({ on: false });

    state = run(state, toSource("premises"));
    expect(state.design.wires).toEqual(starterWires());
    expect(state.design.extras).toEqual([]);
    expect(state.design.states["P-C2"]).toBeUndefined();
    state = run(state, { type: "autoWire", now: NOW }, { type: "addExtra", kind: "rele", now: NOW });
    const premises = state.design;

    state = run(state, toSource("dwelling"));
    expect(state.design.wires).toEqual(dwelling.wires);
    expect(state.design.extras).toEqual(dwelling.extras);
    expect(state.design.states["P-C2"]).toEqual({ on: false });
    state = run(state, toSource("premises"));
    expect(state.design.wires).toEqual(premises.wires);
    expect(state.design.extras).toEqual(premises.extras);
    // Y se guarda y se vuelve a leer con los dos bancos
    const again = reload(state.design);
    expect(again?.wires).toEqual(premises.wires);
    expect(again?.parked.dwelling?.wires).toEqual(dwelling.wires);
  });

  it("los ids de lo añadido no chocan entre orígenes al volver", () => {
    let state = run(start(), { type: "addExtra", kind: "rele", now: NOW }, toSource("premises"), { type: "addExtra", kind: "tele", now: NOW }, toSource("dwelling"));
    state = run(state, { type: "addExtra", kind: "cont", now: NOW });
    expect(state.design.extras.map((item) => item.id)).toEqual(["X1", "X2"]);
  });

  it("«Deshacer» vuelve al origen anterior y sigue deshaciendo allí", () => {
    const first = run(start(), { type: "autoWire", now: NOW });
    const moved = run(first, toSource("premises"), { type: "autoWire", now: NOW });
    const undone = run(moved, { type: "undo", now: NOW }, { type: "undo", now: NOW });
    expect(undone.design.source).toBe("dwelling");
    expect(undone.design.wires).toEqual(first.design.wires);
    const before = run(undone, { type: "undo", now: NOW });
    expect(before.design.wires).toEqual(starterWires());
    const redone = run(before, { type: "redo", now: NOW }, { type: "redo", now: NOW }, { type: "redo", now: NOW });
    expect(redone.design.source).toBe("premises");
    expect(redone.design.wires).toEqual(moved.design.wires);
  });

  it("traer un plano a un cuadro con vivienda cableada deja la vivienda como estaba", () => {
    const wired = run(start(), { type: "autoWire", now: NOW });
    const withFirst = run(wired, { type: "design", change: (design) => withPlan(design, plan("2026-12-21T10:00:00.000Z", ["C1", "C2"])), now: NOW });
    expect(withFirst.design.source).toBe("plan");
    expect(withFirst.design.wires).toEqual(starterWires());
    expect(run(withFirst, toSource("dwelling")).design.wires).toEqual(wired.design.wires);
  });

  it("una medición nueva del plano conserva los cables que siguen teniendo sitio y los demás se pueden deshacer", () => {
    let state = run(start(), { type: "design", change: (design) => withPlan(design, plan("2026-12-21T10:00:00.000Z", ["C1", "C2", "C3"])), now: NOW }, { type: "autoWire", now: NOW });
    const full = state.design.wires.length;
    state = run(state, { type: "design", change: (design) => withPlan(design, plan("2026-12-21T11:00:00.000Z", ["C1", "C2"])), now: NOW });
    expect(state.design.wires.length).toBeLessThan(full);
    expect(state.design.wires.length).toBeGreaterThan(starterWires().length);
    expect(state.message?.text).toMatch(/Se han quitado \d+ cables que iban a bornas que ya no están\. «Deshacer» lo deja como estaba\./);
    state = run(state, { type: "undo", now: NOW });
    expect(state.design.wires).toHaveLength(full);
    expect(state.design.plan?.circuits).toHaveLength(3);
  });
});

describe("quitar un circuito de la instalación se puede deshacer con sus cables", () => {
  it("desmarcar la calefacción quita sus cables, avisa y «Deshacer» los devuelve", () => {
    const high = { ...defaultDesign(), dwelling: { ...defaultDesign().dwelling, heating: true } };
    const wired = run(start(high), { type: "autoWire", now: NOW });
    const without = run(wired, { type: "design", change: (design) => ({ ...design, dwelling: { ...design.dwelling, heating: false } }), now: NOW });
    expect(without.design.wires.length).toBeLessThan(wired.design.wires.length);
    expect(without.message?.text).toContain("«Deshacer» lo deja como estaba.");
    const undone = run(without, { type: "undo", now: NOW });
    expect(undone.design.dwelling.heating).toBe(true);
    expect(undone.design.wires).toEqual(wired.design.wires);
    expect(run(undone, { type: "redo", now: NOW }).design.wires).toEqual(without.design.wires);
  });

  it("un cambio que no quita cables no llena el historial", () => {
    const wired = run(start(), { type: "autoWire", now: NOW });
    const changed = run(wired, { type: "design", change: (design) => ({ ...design, dwelling: { ...design.dwelling, areaM2: 90 } }), now: NOW });
    expect(changed.undo).toHaveLength(wired.undo.length);
    expect(changed.message).toBeNull();
  });
});

describe("límites: lo que se guarda siempre se puede volver a leer", () => {
  const addCircuit: EditorAction = {
    type: "design",
    now: NOW,
    change: (design) => ({ ...design, premises: { ...design.premises, circuits: [...design.premises.circuits, { id: `L${design.premises.circuits.length + 1}`, use: "Tomas", breakerA: 16, sectionMm2: 2.5 }] } }),
  };

  it("un local no pasa de 40 circuitos: el 41 no entra, se avisa y se sigue pudiendo guardar", () => {
    let state = run(start(), toSource("premises"));
    for (let index = state.design.premises.circuits.length; index < LIMITS.premisesCircuits; index++) state = run(state, addCircuit);
    expect(state.design.premises.circuits).toHaveLength(40);
    expect(state.message).toBeNull();
    state = run(state, addCircuit, addCircuit, addCircuit);
    expect(state.design.premises.circuits).toHaveLength(40);
    expect(state.message?.text).toContain("40 circuitos como mucho");
    expect(isSavable(state.design)).toBe(true);
    expect(reload(state.design)?.premises.circuits).toHaveLength(40);
  });

  it("un local de 43 circuitos guardado por la versión anterior se recupera con los 40 primeros, no vuelve al ejemplo", () => {
    const old = { ...defaultDesign(), version: 1, source: "premises" } as Record<string, unknown>;
    delete old.parked;
    delete old.breakerModules;
    old.premises = { mainBreakerA: 40, rcdRatingA: null, circuits: Array.from({ length: 43 }, (_, index) => ({ id: `L${index + 1}`, use: "Tomas", breakerA: 16, sectionMm2: 2.5 })) };
    const read = readDesign(JSON.parse(JSON.stringify(old)));
    expect(read?.trimmed).toBe(true);
    expect(read?.design.source).toBe("premises");
    expect(read?.design.premises.circuits).toHaveLength(40);
    const store = readStore(null, JSON.stringify(old), DATE);
    expect(store.problem).toBe("recortado");
    expect(store.migrated).toBe(true);
    expect(currentCuadro(store.store).design.premises.circuits).toHaveLength(40);
  });

  it("no deja añadir más de 60 aparatos ni más de 600 cables", () => {
    let state = start();
    for (let index = 0; index < LIMITS.extras + 5; index++) state = run(state, { type: "addExtra", kind: "lamp", now: NOW });
    expect(state.design.extras).toHaveLength(LIMITS.extras);
    expect(state.message?.tone).toBe("err");
    expect(run(state, { type: "addKit", kind: "esc", now: NOW }).design.extras).toHaveLength(LIMITS.extras);
    expect(isSavable(state.design)).toBe(true);

    const many = Array.from({ length: LIMITS.wires + 20 }, () => ({ a: "S.L", b: "IGA.Lt", color: "L" as const }));
    expect(clampDesign({ ...defaultDesign(), wires: many }).design.wires).toHaveLength(LIMITS.wires);
    const full = { ...start(), design: { ...defaultDesign(), wires: many.slice(0, LIMITS.wires) } };
    const tried = run(full, { type: "terminal", id: "S.N", now: NOW }, { type: "terminal", id: "IGA.Nt", now: NOW });
    expect(tried.design.wires).toHaveLength(LIMITS.wires);
    expect(tried.message?.text).toContain("600 cables");
  });

  it("recorta lo que se teclea de más: superficie, puntos, estancias y diferenciales", () => {
    const wild: CuadroDesign = {
      ...defaultDesign(),
      dwelling: { ...defaultDesign().dwelling, areaM2: 5e9, lightPoints: 123456, rooms: Array.from({ length: 70 }, () => ({ kind: "bedroom" as const, size: 99999 })) },
      overrides: { dwelling: { C1: { rcd: 45 } }, plan: {}, premises: {} },
    };
    const { design, notes } = clampDesign(wild);
    expect(design.dwelling.areaM2).toBe(LIMITS.areaM2);
    expect(design.dwelling.lightPoints).toBe(LIMITS.points);
    expect(design.dwelling.rooms).toHaveLength(LIMITS.rooms);
    expect(design.dwelling.rooms[0].size).toBe(LIMITS.roomSize);
    expect(design.overrides.dwelling.C1.rcd).toBe(LIMITS.rcds);
    expect(notes.length).toBeGreaterThan(0);
    expect(isSavable(design)).toBe(true);
    // Lo que ya cabe no se toca
    const fine = defaultDesign();
    expect(clampDesign(fine).design).toBe(fine);
  });

  it("un plano con más de 80 circuitos trae los 80 primeros", () => {
    const big = plan("2026-12-21T10:00:00.000Z", Array.from({ length: 95 }, (_, index) => `C${index + 1}`));
    const state = run(start(), { type: "design", change: (design) => withPlan(design, big), now: NOW });
    expect(state.design.plan?.circuits).toHaveLength(LIMITS.planCircuits);
    expect(isSavable(state.design)).toBe(true);
  });
});

describe("varios cuadros guardados", () => {
  it("la primera vez trae el cuadro de la versión anterior con sus cables", () => {
    const old = { ...defaultDesign(), version: 1, wires: autoWire(buildPanel(setupOf(defaultDesign()), []), []) } as Record<string, unknown>;
    delete old.parked;
    delete old.breakerModules;
    const read = readStore(null, JSON.stringify(old), DATE);
    expect(read.problem).toBeNull();
    expect(read.migrated).toBe(true);
    expect(read.store.items).toHaveLength(1);
    expect(currentCuadro(read.store).design.wires).toHaveLength(30);
    expect(currentCuadro(read.store).design.version).toBe(2);
  });

  it("guarda y vuelve a leer varios cuadros, con el abierto", () => {
    let store = readStore(null, null, DATE).store;
    store = putDesign(store, run(start(), { type: "autoWire", now: NOW }).design, DATE);
    const second = addCuadro(store, switchSource(defaultDesign(), "premises"), "Bar de la esquina", DATE);
    expect(second).not.toBeNull();
    if (!second) return;
    expect(second.current).toBe("c2");
    const text = serializeStore(second);
    expect(text).not.toBeNull();
    const again = readStore(text, null, DATE);
    expect(again.problem).toBeNull();
    expect(again.store.items.map(cuadroName)).toEqual(["Vivienda de 85 m²", "Bar de la esquina"]);
    expect(again.store.current).toBe("c2");
    expect(again.store.items[0].design.wires).toHaveLength(30);
    expect(CUADROS_STORAGE_KEY).toBe("instalacalc.cuadros.v2");
  });

  it("duplicar copia los cables; borrar abre el vecino; el último borrado deja el de ejemplo", () => {
    let store = readStore(null, null, DATE).store;
    store = putDesign(store, run(start(), { type: "autoWire", now: NOW }).design, DATE);
    const copy = duplicateCuadro(store, "c1", DATE);
    expect(copy?.items.map(cuadroName)).toEqual(["Vivienda de 85 m²", "Vivienda de 85 m² (copia)"]);
    expect(copy && currentCuadro(copy).design.wires).toHaveLength(30);
    if (!copy) return;
    const renamed = renameCuadro(copy, "c2", "  Reforma de Ana  ");
    expect(cuadroName(currentCuadro(renamed))).toBe("Reforma de Ana");
    const one = removeCuadro(renamed, "c2", DATE);
    expect(one.current).toBe("c1");
    const none = removeCuadro(one, "c1", DATE);
    expect(none.items).toHaveLength(1);
    expect(currentCuadro(none).design.wires).toEqual(starterWires());
    expect(selectCuadro(renamed, "c1").current).toBe("c1");
    expect(selectCuadro(renamed, "c9")).toBe(renamed);
  });

  it("no pasa de 30 cuadros", () => {
    let store = readStore(null, null, DATE).store;
    for (let index = 1; index < MAX_CUADROS; index++) store = addCuadro(store, defaultDesign(), "", DATE) ?? store;
    expect(store.items).toHaveLength(MAX_CUADROS);
    expect(addCuadro(store, defaultDesign(), "", DATE)).toBeNull();
    expect(duplicateCuadro(store, "c1", DATE)).toBeNull();
    expect(serializeStore(store)).not.toBeNull();
  });

  it("lo que no se entiende no se borra: se aparta una copia o se conserva tal cual", () => {
    const garbage = readStore("{esto no es json", null, DATE);
    expect(garbage.problem).toBe("ilegible");
    expect(garbage.backup).toBe("{esto no es json");
    expect(garbage.store.items).toHaveLength(1);

    const good = { id: "c1", name: "", updatedAt: DATE.toISOString(), design: defaultDesign() };
    const future = { id: "c2", name: "De otra versión", updatedAt: DATE.toISOString(), design: { version: 9, algo: true } };
    const mixed = readStore(JSON.stringify({ version: 2, current: "c2", items: [good, future], unreadable: [] }), null, DATE);
    expect(mixed.problem).toBe("parcial");
    expect(mixed.store.items).toHaveLength(1);
    expect(mixed.store.current).toBe("c1");
    expect(mixed.store.unreadable).toEqual([future]);
    // Al guardar, el que no se entiende sigue ahí
    const text = serializeStore(mixed.store);
    expect(text && JSON.parse(text).unreadable).toEqual([future]);
    // Y la segunda vez ya no se avisa
    expect(readStore(text, null, DATE).problem).toBeNull();
  });

  it("no escribe un cuadro que luego no se podría leer", () => {
    const store = readStore(null, null, DATE).store;
    const broken = putDesign(store, { ...defaultDesign(), wires: Array.from({ length: LIMITS.wires + 1 }, () => ({ a: "S.L", b: "IGA.Lt", color: "L" as const })) }, DATE);
    expect(serializeStore(broken)).toBeNull();
  });

  it("los nombres salen de la instalación y el cuadro de un plano se encuentra por su fecha", () => {
    expect(autoName(defaultDesign())).toBe("Vivienda de 85 m²");
    expect(autoName(switchSource(defaultDesign(), "premises"))).toBe("Local u oficina");
    const fromPlan = withPlan(defaultDesign(), plan("2026-12-21T10:00:00.000Z", ["C1"]));
    expect(autoName(fromPlan)).toBe("Piso 2.º B");
    const store = addCuadro(readStore(null, null, DATE).store, fromPlan, "", DATE);
    expect(store && findPlanCuadro(store, "2026-12-21T10:00:00.000Z")?.id).toBe("c2");
    expect(store && findPlanCuadro(store, "otra")).toBeNull();
  });

  it("no guarda un pulsador apretado", () => {
    const store = putDesign(readStore(null, null, DATE).store, { ...defaultDesign(), states: { X1: { pressed: true, on: true } } }, DATE);
    const text = serializeStore(store);
    expect(text && JSON.parse(text).items[0].design.states).toEqual({ X1: { on: true } });
  });
});

describe("la web abierta en dos pestañas", () => {
  const wired = () => run(start(), { type: "autoWire", now: NOW }).design;
  const onDisk = (store: CuadroStore) => readStore(serializeStore(store), null, DATE).store;
  const base = (() => {
    const one = putDesign(readStore(null, null, DATE).store, wired(), DATE);
    return onDisk(addCuadro(one, switchSource(defaultDesign(), "premises"), "Bar", DATE)!);
  })();
  const names = (store: CuadroStore) => store.items.map((item) => `${item.id} ${cuadroName(item)}`);

  it("lo guardado y vuelto a leer es lo mismo: no hay nada que juntar", () => {
    const kit = run(start(), { type: "autoWire", now: NOW }, { type: "addKit", kind: "esc", now: NOW }, { type: "addKit", kind: "tel", now: NOW }, { type: "lever", id: "P-C2", now: NOW });
    const mine = putDesign(readStore(null, null, DATE).store, kit.design, DATE);
    expect(mergeStores(mine, mine, onDisk(mine)).store).toBe(mine);
    // Al abrirlo se simula otra vez: tampoco cuenta como un cambio
    const opened = putDesign(onDisk(mine), initialEditor(currentCuadro(onDisk(mine)).design, NOW).design, new Date(NOW + 5000));
    expect(mergeStores(onDisk(mine), opened, onDisk(mine)).store).toBe(opened);
  });

  it("un cuadro nuevo de la otra pestaña no se pierde al guardar aquí", () => {
    const other = addCuadro(base, defaultDesign(), "Unifamiliar con recarga", DATE)!;
    const mine = renameCuadro(selectCuadro(base, "c1"), "c1", "Reforma");
    const { store, copied } = mergeStores(base, mine, onDisk(other));
    expect(names(store)).toEqual(["c1 Reforma", "c2 Bar", "c3 Unifamiliar con recarga"]);
    expect(store.current).toBe("c1");
    expect(copied).toBe(false);
  });

  it("dos cuadros nuevos con el mismo número se quedan los dos", () => {
    const mine = addCuadro(base, wired(), "El de aquí", DATE)!;
    const other = addCuadro(base, defaultDesign(), "El de allí", DATE)!;
    const { store } = mergeStores(base, mine, onDisk(other));
    expect(names(store)).toEqual(["c1 Vivienda de 85 m²", "c2 Bar", "c3 El de allí", "c4 El de aquí"]);
    expect(currentCuadro(store).name).toBe("El de aquí");
  });

  it("lo cambiado en la otra pestaña entra si aquí no se ha tocado", () => {
    const other = onDisk(renameCuadro(putDesign(selectCuadro(base, "c1"), run(start(wired()), { type: "addKit", kind: "tel", now: NOW }).design, DATE), "c2", "Bar de Ana"));
    const { store, copied } = mergeStores(base, base, other);
    expect(names(store)).toEqual(["c1 Vivienda de 85 m²", "c2 Bar de Ana"]);
    expect(store.items[0].design.extras.length).toBeGreaterThan(0);
    expect(copied).toBe(false);
  });

  it("el mismo cuadro cambiado en las dos: se quedan los dos y se sigue en el de aquí", () => {
    const open = selectCuadro(base, "c1");
    const mine = putDesign(open, run(start(wired()), { type: "addKit", kind: "esc", now: NOW }).design, DATE);
    const other = putDesign(open, run(start(wired()), { type: "addKit", kind: "tel", now: NOW }).design, DATE);
    const first = mergeStores(base, mine, onDisk(other));
    expect(first.copied).toBe(true);
    expect(first.store.items.map((item) => item.id)).toEqual(["c1", "c3", "c2"]);
    expect(first.store.current).toBe("c3");
    expect(currentCuadro(first.store).design).toBe(currentCuadro(mine).design);
    // Ya guardado, no se vuelve a copiar
    expect(mergeStores(first.store, first.store, onDisk(first.store))).toEqual({ store: first.store, copied: false });
  });

  it("lo borrado no vuelve, y lo borrado allí pero cambiado aquí se conserva", () => {
    expect(names(mergeStores(base, removeCuadro(base, "c2", DATE), base).store)).toEqual(["c1 Vivienda de 85 m²"]);
    const gone = onDisk(removeCuadro(base, "c2", DATE));
    const { store } = mergeStores(base, base, gone);
    expect(names(store)).toEqual(["c1 Vivienda de 85 m²"]);
    expect(store.current).toBe("c1");
    expect(names(mergeStores(base, renameCuadro(base, "c2", "Bar nuevo"), gone).store)).toEqual(["c1 Vivienda de 85 m²", "c2 Bar nuevo"]);
  });
});

describe("el cuadro de ejemplo de cada origen se cablea sin fallos", () => {
  it.each(["dwelling", "premises"] as const)("%s", (source) => {
    const design = switchSource(defaultDesign(), source);
    const panel = buildPanel(setupOf(design), []);
    expect(runChecks(panel, autoWire(panel, [])).filter((check) => check.level === "err")).toEqual([]);
  });
});
